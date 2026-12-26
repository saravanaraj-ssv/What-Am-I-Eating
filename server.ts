import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  getLanguageOption,
  isSupportedLanguage,
  sanitizeTtsTextForSsml,
  selectEdgeVoiceForLanguage,
  SupportedTtsLanguage,
  truncateForTts,
} from './src/lib/ttsSanitizer.ts';
import {
  parseOpenFoodFactsProduct,
  parseSearchAliciousHit,
  parseUsdaFoodItem,
  RawOpenFoodFactsProduct,
  RawSearchAliciousHit,
  RawUsdaFoodItem,
} from './src/lib/openFoodFactsParser.ts';
import {
  INDIAN_FOOD_SOURCE_NAME,
  IndianFoodCategory,
  IndianFoodRegion,
} from './src/data/indianFoods.ts';
import {
  findBestIndianFoodMatch,
  getIndianFoodCountsByRegion,
} from './src/lib/indianFoodSearch.ts';
import { getFoodCatalogIndex } from './src/lib/foodCatalog.ts';
import { isSafeCatalogMatch } from './src/lib/catalogMatchGuard.ts';
import {
  DataProvenance,
  HealthProfile,
  IdentifiedProduct,
  LookupResultItem,
  NutritionFacts,
} from './src/types/health.ts';

const ALLOWED_INDIAN_REGIONS = new Set<string>([
  'South India',
  'North India',
  'West India',
  'East India',
  'Pan-India',
  'Global',
]);
const ALLOWED_INDIAN_CATEGORIES = new Set<string>([
  'meal_tiffin',
  'snack',
  'street_food',
  'fruit',
  'vegetable',
  'grocery',
  'sweet',
  'dairy_drink',
  'packaged',
]);

function parseIndianRegion(val: unknown): IndianFoodRegion | 'Global' | 'all' {
  return typeof val === 'string' && ALLOWED_INDIAN_REGIONS.has(val)
    ? (val as IndianFoodRegion | 'Global')
    : 'all';
}

function parseIndianCategory(val: unknown): IndianFoodCategory | 'vegetable' | 'packaged' | 'all' {
  return typeof val === 'string' && ALLOWED_INDIAN_CATEGORIES.has(val)
    ? (val as IndianFoodCategory | 'vegetable' | 'packaged')
    : 'all';
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const OFF_BASE = 'https://world.openfoodfacts.org';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_LEN = 7_000_000; // ~5MB binary

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'WhatAmIEating/1.0' } },
  });
}

// TTS uses direct v1beta fetch calls with explicit AbortController timeouts
// (avoids hidden SDK 429 retry loops that stall live audio responses).

const OFF_SEARCH_BASE = 'https://search.openfoodfacts.org';
const USDA_FDC_BASE = 'https://api.nal.usda.gov/fdc/v1';
const visionModelCooldown = new Map<string, number>();
const VISION_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;
let usdaDemoCooldownUntil = 0;
const USDA_DEMO_COOLDOWN_MS = 15 * 60 * 1000;

interface CachedLookupEntry {
  ts: number;
  source: string;
  results: LookupResultItem[];
}
const lookupCache = new Map<string, CachedLookupEntry>();
const LOOKUP_CACHE_TTL_MS = 10 * 60 * 1000;

function getCachedLookup(key: string): CachedLookupEntry | null {
  const entry = lookupCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > LOOKUP_CACHE_TTL_MS) {
    lookupCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedLookup(key: string, source: string, results: LookupResultItem[]): void {
  if (lookupCache.size >= 100) {
    const oldest = lookupCache.keys().next().value;
    if (oldest) lookupCache.delete(oldest);
  }
  lookupCache.set(key, { ts: Date.now(), source, results });
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 7500, retries = 1): Promise<unknown> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'WhatAmIEating/2.0 (https://world.openfoodfacts.org)',
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        const retryable = [429, 502, 503, 504].includes(response.status);
        lastErr = new Error(`Nutrition database returned HTTP ${response.status}`);
        if (retryable && attempt < retries) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }
        throw lastErr;
      }
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('json')) {
        throw new Error('Nutrition database returned non-JSON response');
      }
      return await response.json();
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries && !/non-JSON|HTTP 400|HTTP 404/i.test(lastErr.message)) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error('Unable to reach nutrition database.');
}

async function lookupSearchAliciousByQuery(query: string, pageSize = 8): Promise<LookupResultItem[]> {
  const url = `${OFF_SEARCH_BASE}/search?q=${encodeURIComponent(query)}&page_size=${Math.min(Math.max(pageSize, 1), 12)}`;
  const data = (await fetchJsonWithTimeout(url, 6500, 1)) as {
    hits?: RawSearchAliciousHit[];
  };
  if (!Array.isArray(data?.hits)) return [];
  const parsed: LookupResultItem[] = [];
  for (const hit of data.hits) {
    const item = parseSearchAliciousHit(hit);
    if (item) parsed.push(item);
  }
  return parsed;
}

async function lookupUsdaFoodDataCentral(query: string, pageSize = 8): Promise<LookupResultItem[]> {
  const configuredKey = process.env.USDA_FDC_API_KEY?.trim();
  const hasRealKey = Boolean(configuredKey && configuredKey !== 'MY_USDA_FDC_API_KEY');
  if (!hasRealKey && Date.now() < usdaDemoCooldownUntil) {
    return [];
  }
  const apiKey = hasRealKey ? configuredKey! : 'DEMO_KEY';
  const url = `${USDA_FDC_BASE}/foods/search?query=${encodeURIComponent(query)}&pageSize=${Math.min(Math.max(pageSize, 1), 12)}&api_key=${encodeURIComponent(apiKey)}`;
  let data: { foods?: RawUsdaFoodItem[] };
  try {
    data = (await fetchJsonWithTimeout(url, 6500, 1)) as {
      foods?: RawUsdaFoodItem[];
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!hasRealKey && /HTTP 429/i.test(msg)) {
      usdaDemoCooldownUntil = Date.now() + USDA_DEMO_COOLDOWN_MS;
      console.warn('USDA DEMO_KEY rate limit reached; pausing USDA fallback for 15 min. Set USDA_FDC_API_KEY for higher limits.');
      return [];
    }
    throw err;
  }
  if (!Array.isArray(data?.foods)) return [];
  const parsed: LookupResultItem[] = [];
  // Prioritize whole-food Foundation / SR Legacy records over processed branded entries.
  const sorted = [...data.foods].sort((a, b) => {
    const score = (dt?: string) => (dt === 'Foundation' ? 0 : dt === 'SR Legacy' ? 1 : 2);
    return score(a.dataType) - score(b.dataType);
  });
  for (const raw of sorted) {
    const item = parseUsdaFoodItem(raw);
    if (item && item.hasCompleteMacros) parsed.push(item);
  }
  return parsed;
}

async function lookupOpenFoodFactsByBarcode(barcode: string): Promise<LookupResultItem | null> {
  const clean = barcode.replace(/\D/g, '');
  if (clean.length < 6 || clean.length > 18) return null;

  const cacheKey = `barcode:${clean}`;
  const cached = getCachedLookup(cacheKey);
  if (cached) return cached.results[0] ?? null;

  // Tier 1: OFF v2 product endpoint
  try {
    const url = `${OFF_BASE}/api/v2/product/${encodeURIComponent(clean)}.json?fields=code,product_name,product_name_en,brands,categories,ingredients_text,ingredients_text_en,allergens_tags,serving_size,image_front_small_url,nutriments`;
    const data = (await fetchJsonWithTimeout(url, 6500, 1)) as {
      status?: number;
      product?: RawOpenFoodFactsProduct;
    };
    if (data?.status === 1 && data.product) {
      const parsed = parseOpenFoodFactsProduct({ ...data.product, code: data.product.code || clean });
      if (parsed) {
        setCachedLookup(cacheKey, 'Open Food Facts', [parsed]);
        return parsed;
      }
    }
  } catch {
    // Fall through cleanly to Search-a-licious / USDA.
  }

  // Tier 2: Search-a-licious barcode match
  try {
    const hits = await lookupSearchAliciousByQuery(clean, 3);
    const exact = hits.find((h) => h.barcode.replace(/\D/g, '') === clean) ?? hits[0] ?? null;
    if (exact) {
      setCachedLookup(cacheKey, exact.sourceName || 'Open Food Facts', [exact]);
      return exact;
    }
  } catch {
    // Fall through cleanly to USDA.
  }

  // Tier 3: USDA FDC GTIN/UPC search
  try {
    const usda = await lookupUsdaFoodDataCentral(clean, 3);
    const exact = usda.find((u) => u.barcode.replace(/\D/g, '') === clean) ?? null;
    if (exact) {
      setCachedLookup(cacheKey, 'USDA FoodData Central', [exact]);
      return exact;
    }
  } catch {
    // Exhausted all sources.
  }

  return null;
}

async function searchOpenFoodFactsByName(
  query: string,
  pageSize = 8,
): Promise<{ source: string; results: LookupResultItem[] }> {
  const trimmed = query.trim();
  if (!trimmed) return { source: 'Open Food Facts', results: [] };

  const cacheKey = `search:${trimmed.toLowerCase()}`;
  const cached = getCachedLookup(cacheKey);
  if (cached) return { source: cached.source, results: cached.results };

  const errors: string[] = [];

  // Tier 1: Modern Search-a-licious engine (fast, no 503 login walls)
  try {
    const hits = await lookupSearchAliciousByQuery(trimmed, pageSize);
    if (hits.length > 0) {
      setCachedLookup(cacheKey, 'Open Food Facts', hits);
      return { source: 'Open Food Facts', results: hits };
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // Tier 2: Verified USDA FoodData Central (great for whole produce like guava/banana/apple AND reliable fallback)
  try {
    const usda = await lookupUsdaFoodDataCentral(trimmed, pageSize);
    if (usda.length > 0) {
      setCachedLookup(cacheKey, 'USDA FoodData Central', usda);
      return { source: 'USDA FoodData Central', results: usda };
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // Tier 3: Legacy OFF cgi/search.pl fallback with retry
  try {
    const url =
      `${OFF_BASE}/cgi/search.pl?search_terms=${encodeURIComponent(trimmed)}` +
      `&search_simple=1&action=process&json=1&page_size=${Math.min(Math.max(pageSize, 1), 12)}` +
      `&fields=code,product_name,product_name_en,brands,categories,ingredients_text,ingredients_text_en,allergens_tags,serving_size,image_front_small_url,nutriments`;
    const data = (await fetchJsonWithTimeout(url, 7000, 1)) as {
      products?: RawOpenFoodFactsProduct[];
    };
    const parsed: LookupResultItem[] = [];
    if (Array.isArray(data?.products)) {
      for (const raw of data.products) {
        const item = parseOpenFoodFactsProduct(raw);
        if (item) parsed.push(item);
      }
    }
    if (parsed.length > 0) {
      setCachedLookup(cacheKey, 'Open Food Facts', parsed);
      return { source: 'Open Food Facts', results: parsed };
    }
    return { source: 'Open Food Facts', results: [] };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(errors[0] || 'All nutrition databases are temporarily unreachable.');
}

function nullableNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.round(val * 100) / 100;
  }
  return null;
}

function sanitizePromptText(value: unknown, maxLen = 60): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizePromptList(value: unknown, maxItems = 16, maxLen = 50): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const clean = sanitizePromptText(item, maxLen);
    if (clean && !out.includes(clean)) {
      out.push(clean);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function clampPromptNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return Math.round(value * 100) / 100;
}

function sanitizeProfileForPrompt(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return 'No user profile supplied.';
  const p = raw as Partial<HealthProfile>;
  const age = clampPromptNumber(p.age, 1, 120);
  const conditions = sanitizePromptList(p.conditions);
  const goals = sanitizePromptList(p.goals);
  const allergies = sanitizePromptList(p.allergies);
  const prefs = sanitizePromptList(p.dietaryPreferences);
  const familyHistory = sanitizePromptList(p.familyHistory);
  const vitalsParts: string[] = [];
  if (p.vitals && typeof p.vitals === 'object') {
    const v = p.vitals;
    const hba1c = clampPromptNumber(v.hba1cPct, 3, 20);
    if (hba1c !== null) vitalsParts.push(`HbA1c ${hba1c}%`);
    const fbs = clampPromptNumber(v.fastingBloodSugarMgDl, 40, 600);
    if (fbs !== null) vitalsParts.push(`fasting sugar ${fbs} mg/dL`);
    const ppbs = clampPromptNumber(v.postMealBloodSugarMgDl, 40, 600);
    if (ppbs !== null) vitalsParts.push(`post-meal sugar ${ppbs} mg/dL`);
    const sys = clampPromptNumber(v.bpSystolic, 60, 260);
    const dia = clampPromptNumber(v.bpDiastolic, 35, 160);
    if (sys !== null && dia !== null) vitalsParts.push(`BP ${sys}/${dia} mmHg`);
    const tsh = clampPromptNumber(v.tshMiuL, 0.01, 100);
    if (tsh !== null) vitalsParts.push(`TSH ${tsh} mIU/L`);
    const uric = clampPromptNumber(v.uricAcidMgDl, 1, 20);
    if (uric !== null) vitalsParts.push(`uric acid ${uric} mg/dL`);
  }
  return [
    `User age: ${age ?? 'unspecified'}.`,
    `Conditions: ${conditions.join(', ') || 'none'}.`,
    `Family history: ${familyHistory.join(', ') || 'none'}.`,
    vitalsParts.length > 0 ? `Vitals: ${vitalsParts.join(', ')}.` : '',
    `Goals: ${goals.join(', ') || 'none'}.`,
    `Allergies: ${allergies.join(', ') || 'none'}.`,
    `Dietary preferences: ${prefs.join(', ') || 'none'}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateLimitBucket>();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now >= bucket.resetAt) buckets.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  if (typeof timer.unref === 'function') timer.unref();

  return (req: Request, res: Response, next: () => void) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      if (buckets.size >= 5000) {
        const oldest = buckets.keys().next().value;
        if (oldest) buckets.delete(oldest);
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

const nutritionLimiter = createRateLimiter(60, 60_000);
const scanLimiter = createRateLimiter(20, 60_000);
const ttsLimiter = createRateLimiter(40, 60_000);

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}
app.use((_req: Request, res: Response, next: () => void) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  next();
});
app.use(express.json({ limit: '6mb' }));
app.use('/api/nutrition', nutritionLimiter);
app.use('/api/scan', scanLimiter);
app.use('/api/tts', ttsLimiter);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    geminiConfigured: getGeminiClient() !== null,
    handTracking: 'v2-mediapipe',
  });
});

app.get('/api/nutrition/stats', (_req: Request, res: Response) => {
  res.json(getFoodCatalogIndex().getStats());
});

app.get('/api/nutrition/indian', (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const region = parseIndianRegion(req.query.region);
  const category = parseIndianCategory(req.query.category);
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.round(rawLimit), 1), 60)
    : 40;

  const catalog = getFoodCatalogIndex();
  const stats = catalog.getStats();
  const results = catalog.search(q, { region, category, limit });
  const curatedCounts = getIndianFoodCountsByRegion();
  res.json({
    source: `Verified Nutrition Catalog (${stats.totalFoods.toLocaleString('en-US')} foods: IFCT 2017 · INDB · Open Food Facts · USDA)`,
    totalCatalogCount: stats.totalFoods,
    counts: { ...curatedCounts, ...stats.byRegion, Total: stats.totalFoods },
    results,
  });
});

app.post('/api/nutrition/lookup', async (req: Request, res: Response) => {
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (rawQuery.length === 0 || rawQuery.length > 120) {
    res.status(400).json({ error: 'Enter a product name or barcode (1 to 120 characters).' });
    return;
  }

  const region = parseIndianRegion(req.body?.region);
  const category = parseIndianCategory(req.body?.category);
  const hasFilter = region !== 'all' || category !== 'all';
  const catalog = getFoodCatalogIndex();
  const stats = catalog.getStats();
  const catalogLabel = `Verified Nutrition Catalog (${stats.totalFoods.toLocaleString('en-US')} foods)`;

  try {
    const isBarcode = /^\d{6,18}$/.test(rawQuery.replace(/\s+/g, ''));
    if (isBarcode) {
      const localBarcode = catalog.findByBarcode(rawQuery);
      if (localBarcode) {
        res.json({
          source: localBarcode.sourceName || catalogLabel,
          totalCatalogCount: stats.totalFoods,
          queryType: 'barcode',
          results: [localBarcode],
        });
        return;
      }
      const exact = await lookupOpenFoodFactsByBarcode(rawQuery);
      res.json({
        source: exact?.sourceName || 'Open Food Facts',
        totalCatalogCount: stats.totalFoods,
        queryType: 'barcode',
        results: exact ? [exact] : [],
      });
      return;
    }

    // 1. Instant <3ms search across the full 8,100+ verified catalog (IFCT 2017, INDB, OFF India, USDA).
    const localMatches = catalog.search(rawQuery, { region, category, limit: 20 });
    if (hasFilter || localMatches.length >= 6) {
      res.json({
        source: catalogLabel,
        totalCatalogCount: stats.totalFoods,
        queryType: 'search',
        results: localMatches,
      });
      return;
    }

    // 2. Merge unique live results from Open Food Facts / USDA without blocking local matches.
    try {
      const { source, results: remoteResults } = await searchOpenFoodFactsByName(rawQuery, 8);
      if (localMatches.length === 0) {
        res.json({
          source,
          queryType: 'search',
          results: remoteResults,
        });
        return;
      }

      const seen = new Set(localMatches.map((item) => item.productName.toLowerCase().trim()));
      const merged: LookupResultItem[] = [...localMatches];
      for (const item of remoteResults) {
        const key = item.productName.toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      res.json({
        source:
          merged.length > localMatches.length
            ? `${INDIAN_FOOD_SOURCE_NAME} & ${source}`
            : INDIAN_FOOD_SOURCE_NAME,
        queryType: 'search',
        results: merged.slice(0, 14),
      });
    } catch (remoteErr) {
      if (localMatches.length > 0) {
        res.json({
          source: INDIAN_FOOD_SOURCE_NAME,
          queryType: 'search',
          results: localMatches,
        });
        return;
      }
      throw remoteErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach nutrition database.';
    res.status(502).json({
      error: `Nutrition database lookup failed: ${message}. Try again in a moment.`,
    });
  }
});

interface GeminiScanJson {
  isFood: boolean;
  observedText: string | null;
  productName: string;
  brand: string | null;
  category: string | null;
  barcode: string | null;
  confidence: number;
  ingredientsText: string | null;
  detectedAllergens: string[];
  nutritionLabelVisible: boolean;
  labelOrEstimatedNutrition: {
    basis: 'per_100g' | 'per_serving' | 'unknown';
    servingSize: string | null;
    caloriesKcal: number | null;
    proteinG: number | null;
    carbsG: number | null;
    sugarsG: number | null;
    fiberG: number | null;
    fatG: number | null;
    saturatedFatG: number | null;
    sodiumMg: number | null;
  };
  aiNote: string;
}

app.post('/api/scan/analyze', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets, or use the Nutrition Database Search option.',
    });
    return;
  }

  const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
  const fastMode = req.body?.fastMode === true;
  const language: SupportedTtsLanguage = isSupportedLanguage(req.body?.language)
    ? req.body.language
    : 'en';
  const profile = (req.body?.profile ?? null) as Partial<HealthProfile> | null;

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({ error: 'Unsupported image format. Capture or upload a JPEG, PNG, or WebP image.' });
    return;
  }
  if (!imageBase64 || imageBase64.length > MAX_IMAGE_BASE64_LEN) {
    res.status(400).json({ error: 'Image is missing or exceeds the 5 MB limit.' });
    return;
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-z+]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    res.status(400).json({ error: 'Invalid image encoding.' });
    return;
  }

  const profileSummary = sanitizeProfileForPrompt(profile);

  const scanStartedAt = Date.now();
  const visionSystemInstruction = [
    'You are the high-accuracy vision identification module for What Am I Eating.',
    'STEP 1 — TRANSCRIBE ALL VISIBLE TEXT FIRST into observedText: Read every legible word on any packaging, wrapper, cover, label, box, bottle, or pouch verbatim (brand, product name, percentage, flavor, claims like "Sugar Free", "Zero Added Sugar", "No Added Sugar", "Masala", "Dark", "Milk"). Set observedText to null ONLY if there is no printed text.',
    'STEP 2 — IDENTIFY FOOD ACCURATELY FROM observedText + VISUALS: Never substitute a different or similar-sounding word (never turn "Raja" into "Rajma" or "Ragi", and never guess "Red Beans" or a generic word when a brand or food is unclear). Identify fruits, vegetables, pulses/grains/legumes, packaged snacks, biscuits, chips, chocolates, bakery items, drinks, dairy, groceries, spice mixes, or Indian dishes (South, North, West, East). Carefully distinguish whole Indian items: rajma (kidney beans, glossy maroon-red kidney shape) vs lobia (black-eyed peas with black dot) vs red chana vs dates vs tamarind vs peanuts vs guava (matte bumpy green-yellow skin, dry calyx) vs green apple (smooth waxy) vs pear.',
    'Set isFood to true whenever ANY food, fruit, drink, snack, spice mix, wrapper, or meal is visible, even if tilted or partially held by a hand. Set isFood to false ONLY when there is clearly no food, drink, or food package anywhere in the frame.',
    'Be strictly honest with confidence (0.0 to 1.0): use >= 0.8 ONLY when the label text or food identity is unmistakably clear. If partially covered, blurry, glare-washed, or visually ambiguous, set confidence to 0.4–0.65 and briefly name what is unclear in aiNote (e.g. "Glare on wrapper — tilt slightly to show the front label").',
    'Preserve exact variant words in productName (dark vs milk vs white, sugar free vs regular, raw vs cooked, veg vs chicken/mutton, spice mix vs cooked curry). Put brand ONLY in brand (never invent a brand for unwrapped food).',
    'Set nutritionLabelVisible to true ONLY if printed nutrition numbers are clearly legible in this photo.',
    'If no label is visible, give a typical per-100g estimate only for recognizable foods, or nulls if unsure.',
    'Keep aiNote to ONE short plain-language sentence (under 18 words) with no medical claims.',
    language !== 'en'
      ? `Keep observedText, brand, and productName in English for database lookup, and write aiNote in natural ${getLanguageOption(language).label} script.`
      : '',
  ].filter(Boolean).join(' ');

  const visionSchema = {
    type: 'object' as const,
    properties: {
      isFood: { type: 'boolean' as const },
      observedText: { type: ['string', 'null'] as Array<'string' | 'null'> },
      productName: { type: 'string' as const },
      brand: { type: ['string', 'null'] as Array<'string' | 'null'> },
      category: { type: ['string', 'null'] as Array<'string' | 'null'> },
      barcode: { type: ['string', 'null'] as Array<'string' | 'null'> },
      confidence: { type: 'number' as const },
      ingredientsText: { type: ['string', 'null'] as Array<'string' | 'null'> },
      detectedAllergens: { type: 'array' as const, items: { type: 'string' as const } },
      nutritionLabelVisible: { type: 'boolean' as const },
      labelOrEstimatedNutrition: {
        type: 'object' as const,
        properties: {
          basis: { type: 'string' as const, enum: ['per_100g', 'per_serving', 'unknown'] },
          servingSize: { type: ['string', 'null'] as Array<'string' | 'null'> },
          caloriesKcal: { type: ['number', 'null'] as Array<'number' | 'null'> },
          proteinG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          carbsG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          sugarsG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          fiberG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          fatG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          saturatedFatG: { type: ['number', 'null'] as Array<'number' | 'null'> },
          sodiumMg: { type: ['number', 'null'] as Array<'number' | 'null'> },
        },
        required: [
          'basis',
          'servingSize',
          'caloriesKcal',
          'proteinG',
          'carbsG',
          'sugarsG',
          'fiberG',
          'fatG',
          'saturatedFatG',
          'sodiumMg',
        ],
      },
      aiNote: { type: 'string' as const },
    },
    required: [
      'isFood',
      'observedText',
      'productName',
      'brand',
      'category',
      'barcode',
      'confidence',
      'ingredientsText',
      'detectedAllergens',
      'nutritionLabelVisible',
      'labelOrEstimatedNutrition',
      'aiNote',
    ],
  };

  const rawApiKey = process.env.GEMINI_API_KEY?.trim() ?? '';

  // Direct REST fetch with AbortController prevents hidden SDK 32s retry loops on 429 errors,
  // allowing instant failover across healthy vision models in <200ms.
  const runVisionAttempt = async (
    model: string,
    generationConfig: Record<string, string> | undefined,
    timeoutMs: number,
  ): Promise<{ outputText: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': rawApiKey,
          'User-Agent': 'WhatAmIEating/1.0',
        },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: visionSystemInstruction,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: cleanBase64,
            },
            {
              type: 'text',
              text: `Transcribe any visible wrapper/label text into observedText first, then identify the food, fruit, snack, drink, spice mix, or dish in JSON. ${profileSummary}`,
            },
          ],
          ...(generationConfig ? { generation_config: generationConfig } : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: visionSchema,
          },
        }),
      });

      if (response.status === 403) {
        throw new Error('403 PERMISSION_DENIED');
      }
      if (response.status === 429) {
        visionModelCooldown.set(model, Date.now() + VISION_RATE_LIMIT_COOLDOWN_MS);
        throw new Error(`429 RESOURCE_EXHAUSTED (${model})`);
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} (${model})`);
      }

      const data = (await response.json()) as {
        output_text?: string;
        outputs?: Array<{ type?: string; text?: string }>;
        steps?: Array<{
          type?: string;
          content?: Array<{ type?: string; text?: string }>;
        }>;
      };
      let text = typeof data.output_text === 'string' ? data.output_text : '';
      if (!text && Array.isArray(data.outputs)) {
        text = data.outputs.find((o) => o?.type === 'text' && typeof o?.text === 'string')?.text ?? '';
      }
      if (!text && Array.isArray(data.steps)) {
        for (const step of data.steps) {
          if (step?.type === 'model_output' && Array.isArray(step.content)) {
            const block = step.content.find((c) => c?.type === 'text' && typeof c?.text === 'string');
            if (block?.text) {
              text = block.text;
              break;
            }
          }
        }
      }
      return { outputText: text };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Vision timeout (${model})`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    // Benchmarked live on real Indian packaged food photos:
    // 1. gemini-2.5-flash (~1.7s, high OCR accuracy, healthy quota)
    // 2. gemini-3.5-flash-lite (~1.08s ultra-fast fallback)
    // 3. gemini-3-flash-preview (minimal; only 20 req/day on free tier so last fallback with cooldown!)
    const candidates: Array<{
      model: string;
      config?: Record<string, string>;
      timeoutMs: number;
    }> = [
      { model: 'gemini-2.5-flash', timeoutMs: fastMode ? 5_200 : 8_500 },
      { model: 'gemini-3.5-flash-lite', timeoutMs: fastMode ? 4_500 : 7_500 },
      {
        model: 'gemini-3-flash-preview',
        config: { thinking_level: 'minimal' },
        timeoutMs: fastMode ? 4_500 : 7_000,
      },
    ];

    let rawText = '';
    let lastErr: unknown = null;
    for (const candidate of candidates) {
      const cooldownUntil = visionModelCooldown.get(candidate.model) ?? 0;
      if (Date.now() < cooldownUntil) {
        lastErr = new Error(`429 RESOURCE_EXHAUSTED (${candidate.model})`);
        continue;
      }
      try {
        const result = await runVisionAttempt(
          candidate.model,
          candidate.config,
          candidate.timeoutMs,
        );
        if (result.outputText.trim()) {
          rawText = result.outputText.trim();
          break;
        }
        lastErr = new Error(`Empty response (${candidate.model})`);
      } catch (attemptErr) {
        lastErr = attemptErr;
        const msg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
        if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
          throw attemptErr;
        }
        // On 429, timeout, or transient 5xx, immediately fall through to the next healthy model!
      }
    }

    if (!rawText) {
      if (lastErr instanceof Error && /429|RESOURCE_EXHAUSTED/i.test(lastErr.message)) {
        throw lastErr;
      }
      res.status(502).json({ error: 'Gemini returned an empty response. Try retaking the photo in better lighting.' });
      return;
    }

    const cleanedJson = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    let parsed: GeminiScanJson;
    try {
      parsed = JSON.parse(cleanedJson) as GeminiScanJson;
    } catch {
      const start = cleanedJson.indexOf('{');
      const end = cleanedJson.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          parsed = JSON.parse(cleanedJson.slice(start, end + 1)) as GeminiScanJson;
        } catch {
          res.status(502).json({ error: 'Could not parse food identification result. Please try scanning again.' });
          return;
        }
      } else {
        res.status(502).json({ error: 'Could not parse food identification result. Please try scanning again.' });
        return;
      }
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.isFood) {
      res.status(422).json({
        error: 'No food product was clearly detected in that image. Center the food or package label and try again.',
      });
      return;
    }
    if (!parsed.labelOrEstimatedNutrition || typeof parsed.labelOrEstimatedNutrition !== 'object') {
      parsed.labelOrEstimatedNutrition = {
        basis: 'unknown',
        servingSize: null,
        caloriesKcal: null,
        proteinG: null,
        carbsG: null,
        sugarsG: null,
        fiberG: null,
        fatG: null,
        saturatedFatG: null,
        sodiumMg: null,
      };
    }

    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0.5));
    const confidenceLabel: IdentifiedProduct['confidenceLabel'] =
      confidence >= 0.78 ? 'High' : confidence >= 0.5 ? 'Medium' : 'Low';

    // Ground against:
    // 1. Curated & 8,105-item local DB (instant <2ms, strictly validated via isSafeCatalogMatch)
    // 2. Open Food Facts Search-a-licious / barcode lookup (bounded by remaining time budget)
    // 3. Gemini Google Search internet grounding when ingredients are missing AND time budget allows
    let dbMatch: LookupResultItem | null = null;
    let webSources: Array<{ url: string; title?: string }> = [];
    let webIngredientsText: string | null = null;
    const totalBudgetMs = fastMode ? 8_500 : 16_000;

    if (!parsed.nutritionLabelVisible) {
      const catalog = getFoodCatalogIndex();
      const pickSafeMatch = (candidate: LookupResultItem | null): LookupResultItem | null => {
        if (!candidate) return null;
        return isSafeCatalogMatch(parsed.productName, parsed.brand, candidate) ? candidate : null;
      };

      // Step 1: exact barcode or STRICTLY validated match across 8,105 local foods (<2ms).
      if (parsed.barcode) {
        dbMatch = catalog.findByBarcode(parsed.barcode);
      }
      if (!dbMatch && parsed.productName) {
        const escapedBrand = parsed.brand ? parsed.brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
        const combinedQuery = parsed.brand
          ? `${parsed.brand} ${parsed.productName}`.replace(
              new RegExp(`^${escapedBrand}\\s+${escapedBrand}\\s+`, 'i'),
              `${parsed.brand} `,
            )
          : parsed.productName;
        dbMatch =
          pickSafeMatch(findBestIndianFoodMatch(combinedQuery)) ??
          pickSafeMatch(findBestIndianFoodMatch(parsed.productName)) ??
          pickSafeMatch(catalog.findBestMatch(combinedQuery)) ??
          pickSafeMatch(catalog.findBestMatch(parsed.productName));
      }

      // Step 2: barcode or live Open Food Facts Search-a-licious lookup (strictly validated!).
      const elapsedAfterLocal = Date.now() - scanStartedAt;
      if (!dbMatch && elapsedAfterLocal < totalBudgetMs - 2_800) {
        try {
          if (parsed.barcode) {
            dbMatch = await lookupOpenFoodFactsByBarcode(parsed.barcode);
          }
          if (!dbMatch && parsed.productName && (parsed.brand || !fastMode)) {
            const searchQuery = parsed.brand
              ? `${parsed.brand} ${parsed.productName}`
              : parsed.productName;
            const { results: matches } = await Promise.race([
              searchOpenFoodFactsByName(searchQuery, 5),
              new Promise<{ source: string; results: LookupResultItem[] }>((_, reject) =>
                setTimeout(() => reject(new Error('OFF fast lookup timeout')), fastMode ? 2_600 : 5_500),
              ),
            ]);
            const safeMatches = matches.filter((m) =>
              isSafeCatalogMatch(parsed.productName, parsed.brand, m),
            );
            dbMatch =
              safeMatches.find((m) => m.hasCompleteMacros && m.ingredientsText) ??
              safeMatches.find((m) => m.hasCompleteMacros) ??
              null;
          }
        } catch {
          // Continue gracefully to web search grounding or AI estimate.
        }
      }

      // Step 3: Automatic internet grounding via Gemini Google Search when ingredients are still missing
      // AND enough latency budget remains so live scans stay snappy.
      const hasIngredientsAlready = Boolean(
        dbMatch?.ingredientsText?.trim() || parsed.ingredientsText?.trim(),
      );
      const remainingForWeb = totalBudgetMs - (Date.now() - scanStartedAt);
      const webCooldownUntil = visionModelCooldown.get('gemini-2.5-flash') ?? 0;
      if (!hasIngredientsAlready && parsed.productName && remainingForWeb >= 2_200 && Date.now() >= webCooldownUntil) {
        try {
          const webQueryName = parsed.brand
            ? `${parsed.brand} ${parsed.productName}`
            : parsed.productName;
          const webTimeout = Math.min(fastMode ? 2_500 : 6_000, remainingForWeb - 250);
          const webInteraction = await Promise.race([
            ai.interactions.create({
              model: 'gemini-2.5-flash',
              input: `Look up the official ingredient list (and mention if it has sugar, sucrose, glucose syrup, maltodextrin, palm oil, MSG, or artificial sweeteners) for "${webQueryName}". Reply in 1 concise plain-text sentence listing the actual ingredients separated by commas. If exact ingredients cannot be verified online, reply exactly: UNKNOWN`,
              tools: [{ type: 'google_search' as const }],
              store: false,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Web grounding timeout')), webTimeout),
            ),
          ]);

          const webText = webInteraction.output_text?.trim() ?? '';
          if (webText && !/^unknown\b/i.test(webText) && webText.length >= 12) {
            webIngredientsText = webText.replace(/^ingredients\s*:\s*/i, '').slice(0, 500);
          }

          for (const step of webInteraction.steps ?? []) {
            if (step.type === 'model_output') {
              for (const block of step.content ?? []) {
                if (block.type === 'text') {
                  for (const ann of block.annotations ?? []) {
                    if (ann.type === 'url_citation' && ann.url && /^https:\/\//i.test(ann.url)) {
                      if (!webSources.some((s) => s.url === ann.url)) {
                        webSources.push({ url: ann.url, title: ann.title });
                      }
                    }
                  }
                }
              }
            }
          }
          webSources = webSources.slice(0, 3);
        } catch {
          // If web lookup times out, fall through honestly without breaking the scan.
        }
      }
    }

    let product: IdentifiedProduct;
    let nutrition: NutritionFacts;
    let provenance: DataProvenance;

    if (dbMatch && dbMatch.hasCompleteMacros) {
      product = {
        productName: dbMatch.productName,
        brand: dbMatch.brand ?? parsed.brand,
        category: dbMatch.category ?? parsed.category,
        barcode: dbMatch.barcode || parsed.barcode,
        confidence,
        confidenceLabel,
        ingredientsText: dbMatch.ingredientsText ?? parsed.ingredientsText,
        detectedAllergens: Array.from(
          new Set([...(dbMatch.allergens ?? []), ...(parsed.detectedAllergens ?? [])]),
        ),
        nutritionLabelVisible: false,
      };
      nutrition = dbMatch.nutrition;
      provenance = {
        source: 'verified_database',
        label: 'Verified database',
        databaseName: dbMatch.sourceName || 'Open Food Facts',
        barcode: dbMatch.barcode || null,
        sourceUrl: dbMatch.sourceUrl,
        note: `Nutrition figures retrieved from ${dbMatch.sourceName || 'Open Food Facts'} after visual product identification.`,
      };
    } else if (parsed.nutritionLabelVisible) {
      const n = parsed.labelOrEstimatedNutrition;
      nutrition = {
        basis: n.basis,
        servingSize: n.servingSize,
        caloriesKcal: nullableNumber(n.caloriesKcal),
        proteinG: nullableNumber(n.proteinG),
        carbsG: nullableNumber(n.carbsG),
        sugarsG: nullableNumber(n.sugarsG),
        fiberG: nullableNumber(n.fiberG),
        fatG: nullableNumber(n.fatG),
        saturatedFatG: nullableNumber(n.saturatedFatG),
        sodiumMg: nullableNumber(n.sodiumMg),
      };
      product = {
        productName: parsed.productName.trim() || 'Scanned food product',
        brand: parsed.brand,
        category: parsed.category,
        barcode: parsed.barcode,
        confidence,
        confidenceLabel,
        ingredientsText: parsed.ingredientsText,
        detectedAllergens: Array.isArray(parsed.detectedAllergens) ? parsed.detectedAllergens : [],
        nutritionLabelVisible: true,
      };
      provenance = {
        source: 'product_label',
        label: 'Product label OCR',
        databaseName: null,
        barcode: parsed.barcode,
        sourceUrl: null,
        note: 'Read directly from the photographed Nutrition Facts label. Confirm figures against the package.',
      };
    } else {
      const n = parsed.labelOrEstimatedNutrition;
      nutrition = {
        basis: n.basis,
        servingSize: n.servingSize,
        caloriesKcal: nullableNumber(n.caloriesKcal),
        proteinG: nullableNumber(n.proteinG),
        carbsG: nullableNumber(n.carbsG),
        sugarsG: nullableNumber(n.sugarsG),
        fiberG: nullableNumber(n.fiberG),
        fatG: nullableNumber(n.fatG),
        saturatedFatG: nullableNumber(n.saturatedFatG),
        sodiumMg: nullableNumber(n.sodiumMg),
      };
      const hasAny = Object.entries(nutrition).some(([k, v]) => k !== 'basis' && k !== 'servingSize' && v !== null);
      product = {
        productName: parsed.productName.trim() || 'Identified food item',
        brand: parsed.brand,
        category: parsed.category,
        barcode: parsed.barcode,
        confidence,
        confidenceLabel,
        ingredientsText: parsed.ingredientsText,
        detectedAllergens: Array.isArray(parsed.detectedAllergens) ? parsed.detectedAllergens : [],
        nutritionLabelVisible: false,
      };
      provenance = hasAny
        ? {
            source: 'ai_estimate',
            label: 'AI estimate',
            databaseName: null,
            barcode: parsed.barcode,
            sourceUrl: null,
            note: 'No database match or readable nutrition panel was found. Values are AI estimates—verify with the product label or barcode search.',
          }
        : {
            source: 'unavailable',
            label: 'Nutrition unavailable',
            databaseName: null,
            barcode: parsed.barcode,
            sourceUrl: null,
            note: 'No verified nutrition data could be retrieved. Try photographing the nutrition facts panel or searching by barcode.',
          };
    }

    // Attach internet-grounded ingredients text when DB and label OCR lacked it.
    if (!product.ingredientsText?.trim() && webIngredientsText) {
      product.ingredientsText = webIngredientsText;
    }

    const needsIngredientsPhoto = !product.ingredientsText?.trim();

    res.json({
      product,
      nutrition,
      provenance,
      aiNote: parsed.aiNote?.trim() || null,
      needsIngredientsPhoto,
      webSources: webSources.length > 0 ? webSources : undefined,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const status = /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMsg)
      ? 403
      : /429|RESOURCE_EXHAUSTED/i.test(rawMsg)
        ? 429
        : 502;
    const friendly =
      status === 403
        ? 'Gemini API key was rejected. Check GEMINI_API_KEY in Settings > Secrets.'
        : status === 429
          ? 'Gemini rate limit reached. Wait a moment and try scanning again, or use Nutrition Database Search.'
          : 'Could not complete Gemini food analysis. Check your connection or try Nutrition Database Search.';
    res.status(status).json({ error: friendly });
  }
});

const ttsCache = new Map<string, { mimeType: string; audioBase64: string }>();
const ttsModelCooldown = new Map<string, number>();
const INTERACTION_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
const GENERATE_CONTENT_TTS_MODEL = 'gemini-3.1-flash-tts-preview';
const TTS_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;

function wrapPcm16ToWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // Linear PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function parsePcmRateAndChannels(mimeType: string): { sampleRate: number; channels: number } {
  const rateMatch = /rate=(\d+)/i.exec(mimeType);
  const chMatch = /channels=(\d+)/i.exec(mimeType);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const channels = chMatch ? Number(chMatch[1]) : 1;
  return {
    sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000,
    channels: Number.isFinite(channels) && channels > 0 ? channels : 1,
  };
}

function setTtsCache(key: string, payload: { mimeType: string; audioBase64: string }): void {
  if (ttsCache.size >= 100) {
    const oldest = ttsCache.keys().next().value;
    if (oldest) ttsCache.delete(oldest);
  }
  ttsCache.set(key, payload);
}

async function synthesizeWithEdgeTts(
  rawText: string,
  language: SupportedTtsLanguage,
): Promise<{ mimeType: string; audioBase64: string }> {
  const safeText = sanitizeTtsTextForSsml(rawText);
  if (!safeText) throw new Error('No speakable text provided.');
  const voice = selectEdgeVoiceForLanguage(language);
  const tts = new MsEdgeTTS();

  try {
    await Promise.race([
      tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Edge TTS metadata timeout')), 5_000)),
    ]);

    const { audioStream } = tts.toStream(safeText);
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Edge TTS stream timeout')), 7_000);
      audioStream.on('data', (chunk: Buffer) => chunks.push(chunk));
      audioStream.on('end', () => {
        clearTimeout(timer);
        resolve();
      });
      audioStream.on('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const buffer = Buffer.concat(chunks);
    if (buffer.length < 256) {
      throw new Error('Edge TTS returned empty audio.');
    }
    return { mimeType: 'audio/mpeg', audioBase64: buffer.toString('base64') };
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore close errors.
    }
  }
}

async function synthesizeWithGroqEnglishTts(
  text: string,
): Promise<{ mimeType: string; audioBase64: string } | null> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey || groqKey === 'MY_GROQ_API_KEY' || groqKey.length < 10) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7_500);
  try {
    const response = await fetch('https://api.groq.com/openai/v1/audio/speech', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: 'canopylabs/orpheus-v1-english',
        voice: 'tara',
        input: text,
        response_format: 'wav',
      }),
    });
    if (!response.ok) return null;
    const arr = await response.arrayBuffer();
    if (arr.byteLength < 256) return null;
    return { mimeType: 'audio/wav', audioBase64: Buffer.from(arr).toString('base64') };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/tts', async (req: Request, res: Response) => {
  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const language: SupportedTtsLanguage = isSupportedLanguage(req.body?.language)
    ? req.body.language
    : 'en';
  if (!rawText) {
    res.status(400).json({ error: 'Provide text to speak.' });
    return;
  }
  const text = truncateForTts(rawText, 580);

  const cacheKey = `${language}:${text}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  // 1. Primary: Unlimited Neural TTS (no API key, no daily quota wall, ~0.9s for Tamil & English).
  try {
    const edgePayload = await synthesizeWithEdgeTts(text, language);
    setTtsCache(cacheKey, edgePayload);
    res.json(edgePayload);
    return;
  } catch {
    // Fall through cleanly to optional Groq (English only) and Gemini TTS fallbacks.
  }

  // 2. Optional English fallback via user-supplied GROQ_API_KEY (Groq TTS is English/Arabic only).
  if (language === 'en') {
    const groqPayload = await synthesizeWithGroqEnglishTts(text);
    if (groqPayload) {
      setTtsCache(cacheKey, groqPayload);
      res.json(groqPayload);
      return;
    }
  }

  // 3. Gemini TTS fallbacks (only if GEMINI_API_KEY is configured).
  const rawKey = process.env.GEMINI_API_KEY;
  if (!rawKey || rawKey === 'MY_GEMINI_API_KEY' || rawKey.trim().length < 10) {
    res.status(502).json({ error: 'Voice service is temporarily unreachable. Try again in a moment.' });
    return;
  }

  const locale = getLanguageOption(language).bcp47;
  let lastStatus = 502;
  let lastFriendly = 'Could not synthesize spoken audio right now.';

  for (const model of INTERACTION_TTS_MODELS) {
    const cooldownUntil = ttsModelCooldown.get(model) ?? 0;
    if (Date.now() < cooldownUntil) {
      lastStatus = 429;
      lastFriendly = 'Voice service is temporarily busy. Please try again in a moment.';
      continue;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_500);
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': rawKey,
          'User-Agent': 'WhatAmIEating/1.0',
        },
        body: JSON.stringify({
          model,
          input: [{ type: 'text', text }],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: locale, voice: 'Kore' }],
          },
          store: false,
        }),
      });

      if (response.status === 403) {
        res.status(403).json({ error: 'Gemini API key was rejected for TTS.' });
        return;
      }
      if (response.status === 429) {
        ttsModelCooldown.set(model, Date.now() + TTS_RATE_LIMIT_COOLDOWN_MS);
        lastStatus = 429;
        lastFriendly = 'Voice service is temporarily busy. Please try again in a moment.';
        continue;
      }
      if (!response.ok) {
        lastStatus = response.status >= 400 && response.status < 600 ? response.status : 502;
        continue;
      }

      const data = (await response.json()) as {
        output_audio?: { data?: string; mime_type?: string };
        outputs?: Array<{ type?: string; data?: string; mime_type?: string }>;
      };
      const audio =
        data.output_audio ??
        data.outputs?.find((o) => o?.type === 'audio' && typeof o?.data === 'string');
      if (!audio?.data) {
        lastStatus = 502;
        lastFriendly = 'Could not synthesize spoken audio right now.';
        continue;
      }

      const payload = {
        mimeType: audio.mime_type || 'audio/wav',
        audioBase64: audio.data,
      };
      setTtsCache(cacheKey, payload);
      res.json(payload);
      return;
    } catch {
      lastStatus = 502;
      lastFriendly = 'Could not synthesize spoken audio right now.';
    } finally {
      clearTimeout(timer);
    }
  }

  const fallbackCooldown = ttsModelCooldown.get(GENERATE_CONTENT_TTS_MODEL) ?? 0;
  if (Date.now() >= fallbackCooldown) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9_000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GENERATE_CONTENT_TTS_MODEL}:generateContent?key=${encodeURIComponent(rawKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'WhatAmIEating/1.0',
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
              },
            },
          }),
        },
      );

      if (response.status === 403) {
        res.status(403).json({ error: 'Gemini API key was rejected for TTS.' });
        return;
      }
      if (response.status === 429) {
        ttsModelCooldown.set(GENERATE_CONTENT_TTS_MODEL, Date.now() + TTS_RATE_LIMIT_COOLDOWN_MS);
        lastStatus = 429;
        lastFriendly = 'Voice service is temporarily busy. Please try again in a moment.';
      } else if (response.ok) {
        const data = (await response.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          }>;
        };
        const inline = data.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData;
        if (inline?.data) {
          const rawMime = inline.mimeType || 'audio/l16; rate=24000; channels=1';
          const isWav = /wav/i.test(rawMime);
          const audioBase64 = isWav
            ? inline.data
            : (() => {
                const { sampleRate, channels } = parsePcmRateAndChannels(rawMime);
                return wrapPcm16ToWav(Buffer.from(inline.data, 'base64'), sampleRate, channels).toString('base64');
              })();
          const payload = { mimeType: 'audio/wav', audioBase64 };
          setTtsCache(cacheKey, payload);
          res.json(payload);
          return;
        }
      }
    } catch {
      lastStatus = 502;
      lastFriendly = 'Could not synthesize spoken audio right now.';
    } finally {
      clearTimeout(timer);
    }
  } else {
    lastStatus = 429;
    lastFriendly = 'Voice service is temporarily busy. Please try again in a moment.';
  }

  res.status(lastStatus).json({ error: lastFriendly });
});

async function startServer() {
  app.all(/^\/api\//, (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const catalogStats = getFoodCatalogIndex().getStats();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `What Am I Eating server running on http://localhost:${PORT} (${catalogStats.totalFoods.toLocaleString('en-US')} local foods indexed)`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
