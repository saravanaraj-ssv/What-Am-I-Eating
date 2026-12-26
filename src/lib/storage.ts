import {
  AppLanguage,
  FoodEvaluationRecord,
  HealthProfile,
  HealthVitals,
  LookupResultItem,
  VoiceTone,
} from '../types/health';

import { clearAllDailyLogs } from './dailyLog';
import { isSupportedLanguage } from './ttsSanitizer';

const PROFILE_KEY = 'hg_health_profile_v1';
const PROFILES_LIST_KEY = 'hg_profiles_list_v1';
const ACTIVE_PROFILE_ID_KEY = 'hg_active_profile_id_v1';
const HISTORY_KEY = 'hg_scan_history_v1';
const MUTE_KEY = 'hg_audio_muted_v1';
const LANGUAGE_KEY = 'hg_language_v1';
const VOICE_TONE_KEY = 'hg_voice_tone_v1';
const BASKET_KEY = 'hg_compare_basket_v1';
const MAX_HISTORY_ITEMS = 40;
const MAX_BASKET_ITEMS = 12;

function sanitizeStringArray(val: unknown, maxItems = 30, maxLen = 80): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeOptionalNumber(val: unknown, min: number, max: number): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return Math.round(val * 100) / 100;
}

function sanitizeVitals(raw: unknown): HealthVitals | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  const vitals: HealthVitals = {
    hba1cPct: sanitizeOptionalNumber(v.hba1cPct, 3, 20),
    fastingBloodSugarMgDl: sanitizeOptionalNumber(v.fastingBloodSugarMgDl, 40, 600),
    postMealBloodSugarMgDl: sanitizeOptionalNumber(v.postMealBloodSugarMgDl, 40, 600),
    bpSystolic: sanitizeOptionalNumber(v.bpSystolic, 60, 260),
    bpDiastolic: sanitizeOptionalNumber(v.bpDiastolic, 35, 160),
    totalCholesterolMgDl: sanitizeOptionalNumber(v.totalCholesterolMgDl, 50, 600),
    ldlCholesterolMgDl: sanitizeOptionalNumber(v.ldlCholesterolMgDl, 20, 400),
    tshMiuL: sanitizeOptionalNumber(v.tshMiuL, 0.01, 100),
    uricAcidMgDl: sanitizeOptionalNumber(v.uricAcidMgDl, 1, 20),
    weightKg: sanitizeOptionalNumber(v.weightKg, 15, 300),
    heightCm: sanitizeOptionalNumber(v.heightCm, 50, 250),
    measuredAt:
      typeof v.measuredAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.measuredAt)
        ? v.measuredAt
        : null,
  };
  return vitals;
}

export function loadProfile(): HealthProfile | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HealthProfile>;
    if (!parsed || typeof parsed.name !== 'string' || typeof parsed.age !== 'number') {
      return null;
    }
    if (!Number.isFinite(parsed.age) || parsed.age < 1 || parsed.age > 120) {
      return null;
    }
    return {
      id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim().slice(0, 60) : 'primary',
      name: parsed.name.trim().slice(0, 60) || 'Guest',
      age: Math.round(parsed.age),
      conditions: sanitizeStringArray(parsed.conditions),
      goals: sanitizeStringArray(parsed.goals),
      allergies: sanitizeStringArray(parsed.allergies),
      dietaryPreferences: sanitizeStringArray(parsed.dietaryPreferences),
      familyHistory: sanitizeStringArray(parsed.familyHistory),
      vitals: sanitizeVitals(parsed.vitals),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function sanitizeProfileObj(raw: unknown): HealthProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<HealthProfile>;
  if (typeof parsed.name !== 'string' || typeof parsed.age !== 'number') return null;
  if (!Number.isFinite(parsed.age) || parsed.age < 1 || parsed.age > 120) return null;
  return {
    id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim().slice(0, 60) : 'primary',
    name: parsed.name.trim().slice(0, 60) || 'Guest',
    age: Math.round(parsed.age),
    conditions: sanitizeStringArray(parsed.conditions),
    goals: sanitizeStringArray(parsed.goals),
    allergies: sanitizeStringArray(parsed.allergies),
    dietaryPreferences: sanitizeStringArray(parsed.dietaryPreferences),
    familyHistory: sanitizeStringArray(parsed.familyHistory),
    vitals: sanitizeVitals(parsed.vitals),
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
  };
}

export function loadProfiles(): HealthProfile[] {
  try {
    const raw = window.localStorage.getItem(PROFILES_LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const list = parsed
          .map(sanitizeProfileObj)
          .filter((p): p is HealthProfile => p !== null)
          .slice(0, 8);
        if (list.length > 0) return list;
      }
    }
  } catch {
    // Fall back to legacy single profile key.
  }
  const single = loadProfile();
  return single ? [{ ...single, id: single.id || 'primary' }] : [];
}

export function saveProfiles(profiles: HealthProfile[]): void {
  try {
    window.localStorage.setItem(PROFILES_LIST_KEY, JSON.stringify(profiles.slice(0, 8)));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function loadActiveProfileId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_PROFILE_ID_KEY);
  } catch {
    return null;
  }
}

export function saveActiveProfileId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_PROFILE_ID_KEY, id);
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function saveProfile(profile: HealthProfile): void {
  const normalized: HealthProfile = {
    ...profile,
    id: profile.id?.trim() || 'primary',
  };
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
    const existing = loadProfiles();
    const idx = existing.findIndex((p) => (p.id || 'primary') === normalized.id);
    const updated =
      idx >= 0
        ? existing.map((p, i) => (i === idx ? normalized : p))
        : [...existing, normalized].slice(0, 8);
    saveProfiles(updated);
    saveActiveProfileId(normalized.id!);
  } catch {
    // Storage quota or privacy mode fallback: keep app state active in memory.
  }
}

export function deleteProfileById(id: string): HealthProfile[] {
  const next = loadProfiles().filter((p) => (p.id || 'primary') !== id);
  saveProfiles(next);
  if (next.length > 0) {
    try {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(next[0]));
      saveActiveProfileId(next[0].id || 'primary');
    } catch {
      // Ignore.
    }
  } else {
    try {
      window.localStorage.removeItem(PROFILE_KEY);
      window.localStorage.removeItem(ACTIVE_PROFILE_ID_KEY);
    } catch {
      // Ignore.
    }
  }
  return next;
}

export function clearAllLocalData(): void {
  try {
    window.localStorage.removeItem(PROFILE_KEY);
    window.localStorage.removeItem(PROFILES_LIST_KEY);
    window.localStorage.removeItem(ACTIVE_PROFILE_ID_KEY);
    window.localStorage.removeItem(HISTORY_KEY);
    window.localStorage.removeItem(BASKET_KEY);
    clearAllDailyLogs();
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function loadHistory(): FoodEvaluationRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FoodEvaluationRecord =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            item.product &&
            typeof item.product.productName === 'string' &&
            item.nutrition &&
            typeof item.nutrition === 'object' &&
            Array.isArray(item.findings),
        ),
    );
  } catch {
    return [];
  }
}

export function saveHistory(items: FoodEvaluationRecord[]): void {
  try {
    // Drop large inline camera previews beyond the 6 most recent items to protect localStorage quota.
    const trimmed = items.slice(0, MAX_HISTORY_ITEMS).map((item, index) => ({
      ...item,
      imagePreviewDataUrl: index < 6 ? item.imagePreviewDataUrl : null,
    }));
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Retry without images if storage is tight.
    try {
      const lite = items.slice(0, MAX_HISTORY_ITEMS).map((item) => ({
        ...item,
        imagePreviewDataUrl: null,
      }));
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(lite));
    } catch {
      // Ignore storage errors gracefully.
    }
  }
}

export function loadAudioMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAudioMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function loadLanguage(): AppLanguage {
  try {
    const val = window.localStorage.getItem(LANGUAGE_KEY);
    return isSupportedLanguage(val) ? val : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(language: AppLanguage): void {
  try {
    window.localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function loadVoiceTone(): VoiceTone {
  try {
    return window.localStorage.getItem(VOICE_TONE_KEY) === 'funny' ? 'funny' : 'professional';
  } catch {
    return 'professional';
  }
}

export function saveVoiceTone(tone: VoiceTone): void {
  try {
    window.localStorage.setItem(VOICE_TONE_KEY, tone);
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function loadBasket(): LookupResultItem[] {
  try {
    const raw = window.localStorage.getItem(BASKET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LookupResultItem =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.productName === 'string' &&
              item.nutrition &&
              typeof item.nutrition === 'object',
          ),
      )
      .slice(0, MAX_BASKET_ITEMS);
  } catch {
    return [];
  }
}

export function saveBasket(items: LookupResultItem[]): void {
  try {
    window.localStorage.setItem(BASKET_KEY, JSON.stringify(items.slice(0, MAX_BASKET_ITEMS)));
  } catch {
    // Ignore storage errors gracefully.
  }
}
