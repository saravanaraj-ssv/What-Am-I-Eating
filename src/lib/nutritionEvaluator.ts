import {
  AppLanguage,
  DataProvenance,
  FoodEvaluationRecord,
  GuidanceFinding,
  GuidanceLevel,
  HealthProfile,
  IdentifiedProduct,
  NutritionFacts,
  VoiceTone,
} from '../types/health';
import { evaluateGeneticTriggers } from '../data/geneticGuidance';
import { GUIDANCE_DISCLAIMER } from './constants';
import {
  buildHiddenTriggerSpokenNote,
  detectHiddenTriggers,
  HiddenTriggerWarning,
} from './hiddenTriggers';
import { deriveSensitivityFromVitals } from './vitalsGuidance';

const ALLERGEN_KEYWORDS: Record<string, string[]> = {
  peanuts: ['peanut', 'arachis', 'groundnut'],
  'tree nuts': [
    'almond',
    'walnut',
    'cashew',
    'pecan',
    'hazelnut',
    'pistachio',
    'macadamia',
    'brazil nut',
    'tree nut',
  ],
  'milk / dairy': ['milk', 'dairy', 'lactose', 'whey', 'casein', 'cheese', 'butter', 'cream', 'yogurt', 'curd', 'dahi', 'ghee', 'paneer', 'khoya', 'mawa', 'buttermilk', 'lassi', 'kulfi'],
  eggs: ['egg', 'albumin', 'ovalbumin', 'mayonnaise'],
  'wheat / gluten': ['wheat', 'gluten', 'barley', 'rye', 'spelt', 'semolina', 'malt', 'maida', 'atta', 'suji', 'sooji', 'rava', 'vermicelli', 'seviyan'],
  soy: ['soy', 'soya', 'soybean', 'edamame', 'tofu', 'lecithin'],
  fish: ['fish', 'salmon', 'tuna', 'cod', 'anchovy', 'sardine', 'pollock'],
  shellfish: ['shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'clam', 'mussel', 'oyster', 'scallop'],
  sesame: ['sesame', 'tahini', 'benne'],
};

const DIET_CONFLICT_KEYWORDS: Record<string, string[]> = {
  vegan: ['milk', 'dairy', 'whey', 'cheese', 'butter', 'cream', 'curd', 'dahi', 'ghee', 'paneer', 'khoya', 'mawa', 'buttermilk', 'lassi', 'egg', 'honey', 'gelatin', 'beef', 'pork', 'mutton', 'goat', 'chicken', 'turkey', 'duck', 'fish', 'salmon', 'tuna', 'shrimp', 'prawn', 'crab', 'lobster', 'squid', 'lard'],
  vegetarian: ['beef', 'pork', 'mutton', 'goat', 'chicken', 'turkey', 'duck', 'lamb', 'veal', 'bacon', 'ham', 'keema', 'gelatin', 'fish', 'salmon', 'tuna', 'anchovy', 'shrimp', 'prawn', 'crab', 'lobster', 'squid', 'calamari', 'octopus', 'lard'],
  pescatarian: ['beef', 'pork', 'mutton', 'goat', 'chicken', 'turkey', 'duck', 'lamb', 'veal', 'bacon', 'ham', 'keema', 'gelatin', 'lard'],
  'gluten-free': ['wheat', 'gluten', 'barley', 'rye', 'spelt', 'semolina', 'malt', 'maida', 'atta', 'suji', 'sooji', 'rava', 'vermicelli', 'seviyan', 'roti', 'chapati', 'naan', 'parotta', 'dalia'],
  'dairy-free': ['milk', 'dairy', 'lactose', 'whey', 'casein', 'cheese', 'butter', 'cream', 'yogurt', 'curd', 'dahi', 'ghee', 'paneer', 'khoya', 'mawa', 'buttermilk', 'lassi'],
  'halal-conscious': ['pork', 'bacon', 'ham', 'lard', 'gelatin', 'alcohol', 'wine', 'beer', 'rum'],
};

export function getConfidenceLabel(confidence: number): 'High' | 'Medium' | 'Low' {
  if (confidence >= 0.78) return 'High';
  if (confidence >= 0.5) return 'Medium';
  return 'Low';
}

export function getVerdictLabel(verdict: GuidanceLevel): string {
  switch (verdict) {
    case 'suitable':
      return 'Generally aligned';
    case 'caution':
      return 'Review carefully';
    case 'avoid':
      return 'Allergen or diet alert';
    case 'limited_data':
      return 'More label info needed';
  }
}

export function getSourceDisplayLabel(source: DataProvenance['source']): string {
  switch (source) {
    case 'verified_database':
      return 'Verified database';
    case 'product_label':
      return 'Product label OCR';
    case 'ai_estimate':
      return 'AI estimate';
    case 'unavailable':
      return 'Nutrition unavailable';
  }
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').toLowerCase();
}

function hasKeyword(haystack: string, keywords: string[]): string | null {
  for (const kw of keywords) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}s?\\b`, 'i');
    if (regex.test(haystack)) {
      return kw;
    }
  }
  return null;
}

export function hasAnyNutritionValue(nutrition: NutritionFacts): boolean {
  return (
    nutrition.caloriesKcal !== null ||
    nutrition.proteinG !== null ||
    nutrition.carbsG !== null ||
    nutrition.sugarsG !== null ||
    nutrition.fiberG !== null ||
    nutrition.fatG !== null ||
    nutrition.saturatedFatG !== null ||
    nutrition.sodiumMg !== null
  );
}

const HEAVY_MEAT_PATTERN =
  /\b(beef|mutton|lamb|goat|pork|bacon|ham|sausage|salami|pepperoni|kebab|kebabs|shawarma|steak|rib|ribs|brisket|chicken\s+biryani|mutton\s+biryani|tandoori\s+chicken|butter\s+chicken|fried\s+chicken|chicken\s+65|chicken\s+fry|meat|liver|keema|paya|nihari|red\s+meat)\b/i;

export function detectHeavyMeatOrNonVeg(
  productName: string,
  ingredientsText?: string | null,
): boolean {
  const haystack = `${productName} ${ingredientsText ?? ''}`;
  return HEAVY_MEAT_PATTERN.test(haystack);
}

/**
 * Evaluates retrieved product facts against a user's health profile using transparent,
 * non-medical nutritional comparison heuristics (per 100g or per serving).
 */
export function evaluateFoodAgainstProfile(params: {
  id: string;
  createdAt: string;
  inputMode: 'camera' | 'upload' | 'lookup' | 'auto_grasp';
  imagePreviewDataUrl?: string | null;
  product: IdentifiedProduct;
  nutrition: NutritionFacts;
  provenance: DataProvenance;
  profile: HealthProfile;
  aiNote?: string | null;
  language?: AppLanguage;
  voiceTone?: VoiceTone;
  needsIngredientsPhoto?: boolean;
  webSources?: Array<{ url: string; title?: string }>;
}): FoodEvaluationRecord {
  const {
    id,
    createdAt,
    inputMode,
    imagePreviewDataUrl,
    product,
    nutrition,
    provenance,
    profile,
    aiNote,
    language = 'en',
    voiceTone = 'professional',
    needsIngredientsPhoto,
    webSources,
  } = params;
  const findings: GuidanceFinding[] = [];

  const searchableIngredients = [
    product.productName,
    product.ingredientsText ?? '',
    ...product.detectedAllergens,
  ]
    .join(' ')
    .toLowerCase();

  // 1. Allergen checks
  for (const allergy of profile.allergies) {
    const key = allergy.toLowerCase();
    const keywords = ALLERGEN_KEYWORDS[key] ?? [key];
    const matched = hasKeyword(searchableIngredients, keywords);
    if (matched) {
      findings.push({
        id: `allergen-${key}`,
        category: 'allergen',
        severity: 'avoid',
        title: `Possible ${allergy} match`,
        detail: `Found "${matched}" in the product text or allergen tags. Always verify the physical ingredient panel and "may contain" notice.`,
      });
    }
  }

  // 2. Dietary preference checks
  for (const pref of profile.dietaryPreferences) {
    const key = pref.toLowerCase();
    const conflictWords = DIET_CONFLICT_KEYWORDS[key];
    if (conflictWords && searchableIngredients.trim().length > 0) {
      const matched = hasKeyword(searchableIngredients, conflictWords);
      if (matched) {
        findings.push({
          id: `diet-${key}`,
          category: 'diet',
          severity: 'avoid',
          title: `May not fit ${pref} preference`,
          detail: `Detected "${matched}" in the listed ingredients or product name. Double-check the package label to confirm.`,
        });
      }
    }
  }

  // Adjust thresholds slightly when values are per 100g vs per serving
  const isPer100g = nutrition.basis === 'per_100g';
  const highSodiumMg = isPer100g ? 500 : 400;
  const highSugarG = isPer100g ? 15 : 12;
  const highSatFatG = isPer100g ? 5 : 4;
  const highProteinG = isPer100g ? 12 : 10;
  const goodFiberG = isPer100g ? 5 : 4;

  const lowerConditions = profile.conditions.map((c) => normalizeText(c));
  const lowerGoals = profile.goals.map((g) => normalizeText(g));
  const lowerPrefs = profile.dietaryPreferences.map((p) => normalizeText(p));

  const vitalsFlags = deriveSensitivityFromVitals(profile.vitals);

  const caresAboutSodium =
    lowerConditions.some((c) => c.includes('blood pressure') || c.includes('kidney') || c.includes('heart')) ||
    lowerGoals.some((g) => g.includes('sodium')) ||
    lowerPrefs.some((p) => p.includes('low sodium')) ||
    vitalsFlags.elevatedBp;

  const caresAboutSugar =
    lowerConditions.some((c) => c.includes('diabetes')) ||
    lowerGoals.some((g) => g.includes('sugar')) ||
    lowerPrefs.some((p) => p.includes('low sugar')) ||
    vitalsFlags.elevatedSugar;

  const caresAboutSatFat =
    lowerConditions.some((c) => c.includes('cholesterol') || c.includes('heart')) ||
    vitalsFlags.elevatedCholesterol;

  const wantsProtein = lowerGoals.some((g) => g.includes('protein'));
  const wantsFiber = lowerGoals.some((g) => g.includes('fiber')) || lowerConditions.some((c) => c.includes('digestive'));
  const basisLabel = nutrition.basis === 'per_100g' ? 'per 100g' : nutrition.basis === 'per_serving' ? 'per serving' : 'as reported';

  // 3. Nutrient comparisons
  if (nutrition.sodiumMg !== null) {
    if (nutrition.sodiumMg >= highSodiumMg) {
      findings.push({
        id: 'sodium-high',
        category: caresAboutSodium ? 'condition' : 'goal',
        severity: 'caution',
        title: `Higher sodium (${Math.round(nutrition.sodiumMg)} mg ${basisLabel})`,
        detail: caresAboutSodium
          ? 'This is relatively high for someone prioritizing blood pressure, kidney, heart, or lower-sodium guidance. Consider checking portion size or lower-sodium alternatives.'
          : 'This falls in a higher sodium range. Balancing it with fresh, lower-sodium foods can help keep daily intake moderate.',
      });
    } else if (caresAboutSodium && nutrition.sodiumMg <= 140) {
      findings.push({
        id: 'sodium-low',
        category: 'goal',
        severity: 'ok',
        title: `Lower sodium (${Math.round(nutrition.sodiumMg)} mg ${basisLabel})`,
        detail: 'Fits well with lower-sodium everyday dietary guidance.',
      });
    }
  }

  if (nutrition.sugarsG !== null) {
    if (nutrition.sugarsG >= highSugarG) {
      findings.push({
        id: 'sugar-high',
        category: caresAboutSugar ? 'condition' : 'goal',
        severity: 'caution',
        title: `Higher sugar (${nutrition.sugarsG.toFixed(1)} g ${basisLabel})`,
        detail: caresAboutSugar
          ? 'Noteworthy given your sugar or diabetes-related guidance. Check the label to see how much comes from added sugar versus whole fruit or milk.'
          : 'Contains a relatively high amount of sugar. Watching portion size can help maintain balance.',
      });
    } else if (caresAboutSugar && nutrition.sugarsG <= 5) {
      findings.push({
        id: 'sugar-low',
        category: 'goal',
        severity: 'ok',
        title: `Low sugar (${nutrition.sugarsG.toFixed(1)} g ${basisLabel})`,
        detail: 'Aligns well with your goal to keep sugar intake modest.',
      });
    }
  }

  if (nutrition.saturatedFatG !== null && nutrition.saturatedFatG >= highSatFatG) {
    findings.push({
      id: 'satfat-high',
      category: caresAboutSatFat ? 'condition' : 'goal',
      severity: 'caution',
      title: `Higher saturated fat (${nutrition.saturatedFatG.toFixed(1)} g ${basisLabel})`,
      detail: caresAboutSatFat
        ? 'Since you are keeping an eye on cholesterol or heart health, consider moderating portions or comparing options with less saturated fat.'
        : 'Saturated fat is on the higher side. Pairing with unsaturated fats and vegetables can help balance the meal.',
    });
  }

  if (wantsProtein && nutrition.proteinG !== null && nutrition.proteinG >= highProteinG) {
    findings.push({
      id: 'protein-good',
      category: 'goal',
      severity: 'ok',
      title: `Good protein contribution (${nutrition.proteinG.toFixed(1)} g ${basisLabel})`,
      detail: 'Supports your goal to increase daily protein intake.',
    });
  }

  if (wantsFiber && nutrition.fiberG !== null && nutrition.fiberG >= goodFiberG) {
    findings.push({
      id: 'fiber-good',
      category: 'goal',
      severity: 'ok',
      title: `Solid fiber source (${nutrition.fiberG.toFixed(1)} g ${basisLabel})`,
      detail: 'Supports your higher-fiber and digestive comfort preferences.',
    });
  }

  // 3b. Hidden / disguised ingredient triggers & front-label claim mismatches
  const hiddenTriggers: HiddenTriggerWarning[] = detectHiddenTriggers({
    productName: product.productName,
    ingredientsText: product.ingredientsText,
    profile,
  });

  for (const trigger of hiddenTriggers) {
    // Skip duplicate avoid alerts if already flagged by keyword allergen/diet check
    const alreadyCovered =
      (trigger.group === 'gluten' && findings.some((f) => f.id === 'diet-gluten-free' || f.id.startsWith('allergen-wheat'))) ||
      (trigger.group === 'dairy' && findings.some((f) => f.id === 'diet-dairy-free' || f.id === 'diet-vegan' || f.id.startsWith('allergen-milk')));
    if (alreadyCovered) continue;

    findings.push({
      id: trigger.id,
      category: trigger.severity === 'avoid' ? 'allergen' : 'condition',
      severity: trigger.severity,
      title: trigger.title,
      detail: trigger.detail,
    });
  }

  // 3c. Personal vitals awareness (HbA1c, blood sugar, BP, cholesterol, TSH, uric acid)
  if (vitalsFlags.elevatedSugar && nutrition.sugarsG !== null && nutrition.sugarsG >= highSugarG) {
    findings.push({
      id: 'vitals-sugar-watch',
      category: 'vitals',
      severity: 'caution',
      title: 'Sugar flagged against your latest readings',
      detail: `Based on ${vitalsFlags.sugarReason}, keep higher-sugar items modest and pair with fiber or protein.`,
    });
  }
  if (vitalsFlags.elevatedBp && nutrition.sodiumMg !== null && nutrition.sodiumMg >= highSodiumMg) {
    findings.push({
      id: 'vitals-bp-watch',
      category: 'vitals',
      severity: 'caution',
      title: 'Sodium flagged against your BP reading',
      detail: `Based on ${vitalsFlags.bpReason}, limiting higher-sodium foods is helpful for everyday balance.`,
    });
  }
  if (
    vitalsFlags.elevatedCholesterol &&
    nutrition.saturatedFatG !== null &&
    nutrition.saturatedFatG >= highSatFatG
  ) {
    findings.push({
      id: 'vitals-chol-watch',
      category: 'vitals',
      severity: 'caution',
      title: 'Saturated fat flagged against your cholesterol reading',
      detail: `Based on ${vitalsFlags.cholesterolReason}, moderating saturated fat supports healthier lipid balance.`,
    });
  }

  // 3d. Genetic Awareness (family history trigger check — also activates thyroid/uric acid watch from recorded vitals)
  const effectiveFamilyHistory = [...(profile.familyHistory ?? [])];
  if (
    vitalsFlags.thyroidWatch &&
    !effectiveFamilyHistory.some((item) => item.toLowerCase().includes('thyroid'))
  ) {
    effectiveFamilyHistory.push('Thyroid');
  }
  if (
    vitalsFlags.elevatedUricAcid &&
    !effectiveFamilyHistory.some(
      (item) => item.toLowerCase().includes('gout') || item.toLowerCase().includes('uric acid'),
    )
  ) {
    effectiveFamilyHistory.push('Gout / Uric acid');
  }

  const geneticEval = evaluateGeneticTriggers({
    productName: product.productName,
    ingredientsText: product.ingredientsText,
    nutrition,
    familyHistory: effectiveFamilyHistory,
    existingConditions: profile.conditions,
  });
  findings.push(...geneticEval.findings);

  // 4. Data provenance transparency finding
  const hasNutrition = hasAnyNutritionValue(nutrition);
  if (provenance.source === 'ai_estimate') {
    findings.push({
      id: 'source-ai',
      category: 'data_quality',
      severity: 'info',
      title: 'Based on AI estimate, not verified database',
      detail: 'Nutritional figures shown below are estimated from visual appearance or general knowledge. Scan the barcode or nutrition facts panel for verified numbers.',
    });
  } else if (provenance.source === 'unavailable' || !hasNutrition) {
    findings.push({
      id: 'source-missing',
      category: 'data_quality',
      severity: 'info',
      title: 'Incomplete nutrition facts retrieved',
      detail: 'No verified nutrition table was found for this item. Try photographing the nutrition facts panel or searching by barcode.',
    });
  }

  // Sort findings so critical allergen/diet alerts and cautions always appear before positive notes.
  const severityRank: Record<GuidanceFinding['severity'], number> = {
    avoid: 0,
    caution: 1,
    info: 2,
    ok: 3,
  };
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  // Determine overall guidance verdict
  let verdict: GuidanceLevel = 'suitable';
  if (findings.some((f) => f.severity === 'avoid')) {
    verdict = 'avoid';
  } else if (findings.some((f) => f.severity === 'caution')) {
    verdict = 'caution';
  } else if (!hasNutrition || provenance.source === 'unavailable') {
    verdict = 'limited_data';
  }

  const verdictLabel = getVerdictLabel(verdict);
  const summary = buildSummaryText(product, provenance, verdict, findings);
  const isHeavyMeat = detectHeavyMeatOrNonVeg(product.productName, product.ingredientsText);
  const baseSpoken = buildSpokenSummary({
    profileName: profile.name,
    productName: product.productName,
    source: provenance.source,
    verdict,
    findings,
    language,
    voiceTone,
    isHeavyMeat,
    caresAboutSodium,
    caresAboutSugar,
    caresAboutSatFat,
  });

  const triggerSpoken =
    language === 'en' || language === 'ta'
      ? buildHiddenTriggerSpokenNote(hiddenTriggers, language)
      : '';
  const geneticSpoken =
    language === 'ta'
      ? geneticEval.spokenNotesTa[0] ?? ''
      : language === 'en'
        ? geneticEval.spokenNotesEn[0] ?? ''
        : '';
  const needsDoubleCheck =
    typeof needsIngredientsPhoto === 'boolean'
      ? needsIngredientsPhoto
      : !product.ingredientsText?.trim() && provenance.source !== 'verified_database';
  const extraParts: string[] = [];
  if (
    triggerSpoken &&
    (hiddenTriggers.some((t) => t.claimMismatch) ||
      !baseSpoken.toLowerCase().includes(hiddenTriggers[0]?.matchedTerms[0]?.toLowerCase() ?? '___'))
  ) {
    extraParts.push(triggerSpoken);
  }
  if (geneticSpoken && !baseSpoken.toLowerCase().includes('family history')) {
    extraParts.push(geneticSpoken);
  }
  const spokenMessage = extraParts.length > 0 ? `${baseSpoken} ${extraParts.join(' ')}` : baseSpoken;

  return {
    id,
    createdAt,
    inputMode,
    imagePreviewDataUrl: imagePreviewDataUrl ?? null,
    product,
    nutrition,
    provenance,
    verdict,
    verdictLabel,
    summary,
    spokenMessage,
    findings,
    aiNote: aiNote ?? null,
    disclaimer: GUIDANCE_DISCLAIMER,
    language,
    voiceTone,
    needsIngredientsPhoto: needsDoubleCheck,
    webSources: webSources && webSources.length > 0 ? webSources : undefined,
    hiddenTriggers: hiddenTriggers.length > 0 ? hiddenTriggers : undefined,
  };
}

function buildSummaryText(
  product: IdentifiedProduct,
  provenance: DataProvenance,
  verdict: GuidanceLevel,
  findings: GuidanceFinding[],
): string {
  const sourcePhrase =
    provenance.source === 'verified_database'
      ? `using verified nutrition data from ${provenance.databaseName ?? 'the nutrition database'}`
      : provenance.source === 'product_label'
        ? 'using values read from the product label'
        : provenance.source === 'ai_estimate'
          ? 'using AI-estimated nutrition values'
          : 'without verified nutrition numbers';

  const avoidCount = findings.filter((f) => f.severity === 'avoid').length;
  const cautionCount = findings.filter((f) => f.severity === 'caution').length;

  if (verdict === 'avoid') {
    return `${product.productName} triggered ${avoidCount} allergen or dietary alert${avoidCount === 1 ? '' : 's'} ${sourcePhrase}. Please check the physical label before consuming.`;
  }
  if (verdict === 'caution') {
    return `${product.productName} has ${cautionCount} nutritional note${cautionCount === 1 ? '' : 's'} worth reviewing against your profile ${sourcePhrase}.`;
  }
  if (verdict === 'limited_data') {
    return `Identified ${product.productName}, though complete nutritional information is not yet available. Scan the nutrition label or search by barcode for a full comparison.`;
  }
  return `${product.productName} appears generally aligned with your configured preferences ${sourcePhrase}.`;
}

const TAMIL_FOOD_TERMS: Array<[RegExp, string]> = [
  [/\bmysore pak\b/i, 'மைசூர் பாக்'],
  [/\brasgulla\b/i, 'ரசகுல்லா'],
  [/\bkesari\b/i, 'கேசரி'],
  [/\bpayasam\b/i, 'பாயசம்'],
  [/\bsundal\b/i, 'சுண்டல்'],
  [/\bragi\s+dosa\b/i, 'கேழ்வரகு தோசை'],
  [/\bidli\b/i, 'இட்லி'],
  [/\bdosa\b/i, 'தோசை'],
  [/\bparotta\b/i, 'பரோட்டா'],
  [/\bchapati\b|\broti\b/i, 'சப்பாத்தி'],
  [/\bmutton\s+biryani\b/i, 'மட்டன் பிரியாணி'],
  [/\bchicken\s+biryani\b/i, 'சிக்கன் பிரியாணி'],
  [/\bbiryani\b/i, 'பிரியாணி'],
  [/\bpongal\b/i, 'பொங்கல்'],
  [/\bupma\b/i, 'உப்புமா'],
  [/\bvada\b/i, 'வடை'],
  [/\bmurukku\b/i, 'முறுக்கு'],
  [/\bladdoo\b|\bladdu\b/i, 'லட்டு'],
  [/\bsambar\b/i, 'சாம்பார்'],
  [/\bcurd\s+rice\b/i, 'தயிர் சாதம்'],
  [/\bjaggery\b/i, 'வெல்லம்'],
  [/\bghee\b/i, 'நெய்'],
  [/\bragi\b/i, 'கேழ்வரகு'],
  [/\bmillet\b/i, 'சிறுதானியம்'],
  [/\bsamosa\b/i, 'சமோசா'],
  [/\bjalebi\b/i, 'ஜிலேபி'],
  [/\bdhokla\b/i, 'டோக்ளா'],
  [/\bmakhana\b/i, 'மக்கானா'],
  [/\bjamun\b/i, 'நாவல் பழம்'],
  [/\bgreen apple\b/i, 'பச்சை ஆப்பிள்'],
  [/\bred apple\b/i, 'சிவப்பு ஆப்பிள்'],
  [/\bapple\b/i, 'ஆப்பிள்'],
  [/\bguava\b/i, 'கொய்யாப்பழம்'],
  [/\bbanana\b/i, 'வாழைப்பழம்'],
  [/\borange\b/i, 'ஆரஞ்சு'],
  [/\bmango\b/i, 'மாம்பழம்'],
  [/\bpear\b/i, 'பேரிக்காய்'],
  [/\bgrapes?\b/i, 'திராட்சை'],
  [/\bpomegranate\b/i, 'மாதுளை'],
  [/\bpapaya\b/i, 'பப்பாளி'],
  [/\bwatermelon\b/i, 'தர்பூசணி'],
  [/\bpineapple\b/i, 'அன்னாசிப்பழம்'],
  [/\bdates?\b/i, 'பேரீச்சம்பழம்'],
  [/\blime\b|\blemon\b/i, 'எலுமிச்சை'],
  [/\bcoconut\b/i, 'தேங்காய்'],
  [/\bonion\b/i, 'வெங்காயம்'],
  [/\bpotato\b/i, 'உருளைக்கிழங்கு'],
  [/\btomato\b/i, 'தக்காளி'],
  [/\bcarrot\b/i, 'கேரட்'],
  [/\bcucumber\b/i, 'வெள்ளரிக்காய்'],
  [/\bbroccoli\b/i, 'ப்ரோக்கோலி'],
  [/\byogurt\b|\bcurd\b/i, 'தயிர்'],
  [/\bbuttermilk\b/i, 'மோர்'],
  [/\bmilk\b/i, 'பால்'],
  [/\bcheese\b/i, 'சீஸ்'],
  [/\bbutter\b/i, 'வெண்ணெய்'],
  [/\boats\b/i, 'ஓட்ஸ்'],
  [/\bpeanut butter\b/i, 'வேர்க்கடலை வெண்ணெய்'],
  [/\bpeanuts?\b/i, 'வேர்க்கடலை'],
  [/\balmonds?\b/i, 'பாதாம்'],
  [/\bcashews?\b/i, 'முந்திரி'],
  [/\bchocolate\b/i, 'சாக்லேட்'],
  [/\bchips\b|\bcrisps\b/i, 'சிப்ஸ்'],
  [/\bbiscuits?\b|\bcookies?\b/i, 'பிஸ்கட்'],
  [/\bcake\b/i, 'கேக்'],
  [/\bbread\b/i, 'பிரட்'],
  [/\bbun\b/i, 'பன்'],
  [/\bnoodles\b/i, 'நூடுல்ஸ்'],
  [/\beggs?\b/i, 'முட்டை'],
  [/\bmutton\b|\blamb\b|\bgoat\b/i, 'மட்டன்'],
  [/\bbeef\b/i, 'பீஃப்'],
  [/\bpork\b|\bbacon\b|\bham\b/i, 'பன்றி இறைச்சி'],
  [/\bchicken\b/i, 'சிக்கன்'],
  [/\bfish\b/i, 'மீன்'],
  [/\brice\b/i, 'சாதம்'],
  [/\bcoffee\b/i, 'காபி'],
  [/\btea\b/i, 'டீ'],
  [/\bjuice\b/i, 'பழச்சாறு'],
  [/\bwater\b/i, 'தண்ணீர்'],
  [/\bsoft drink\b|\bsoda\b|\bcola\b/i, 'குளிர்பானம்'],
];

export function localizeProductNameForTamil(productName: string): string {
  for (const [pattern, tamil] of TAMIL_FOOD_TERMS) {
    if (pattern.test(productName)) {
      return tamil;
    }
  }
  return productName;
}

function getDisplayName(profileName: string, language: AppLanguage): string {
  const trimmed = profileName.trim();
  if (trimmed && trimmed.toLowerCase() !== 'guest') return trimmed;
  return language === 'ta' ? 'நண்பா' : 'friend';
}

function buildFunnySpokenMessage(params: {
  profileName: string;
  productName: string;
  verdict: GuidanceLevel;
  findings: GuidanceFinding[];
  language: AppLanguage;
  isHeavyMeat?: boolean;
  caresAboutSodium?: boolean;
  caresAboutSugar?: boolean;
  caresAboutSatFat?: boolean;
}): string {
  const {
    profileName,
    productName,
    verdict,
    findings,
    language,
    isHeavyMeat = false,
    caresAboutSodium = false,
    caresAboutSugar = false,
    caresAboutSatFat = false,
  } = params;
  const name = getDisplayName(profileName, language);
  const hasHighSodium = findings.some((f) => f.id === 'sodium-high');
  const hasHighSugar = findings.some((f) => f.id === 'sugar-high');
  const hasHighSatFat = findings.some((f) => f.id === 'satfat-high');
  const topAllergen = findings.find((f) => f.category === 'allergen');
  const topDiet = findings.find((f) => f.category === 'diet');

  if (language === 'ta') {
    const foodTa = localizeProductNameForTamil(productName);
    if (topAllergen) {
      return `ஐயோ ${name}! ${foodTa} பொருளில் உங்களுக்கு ஒவ்வாமை இருக்கு. இதைப் பார்த்தாலே போதும், சாப்பிட வேணாம், லேபிளைச் சரிபாருங்க!`;
    }
    if (topDiet) {
      return `ஒரு நிமிஷம் ${name}! ${foodTa} உங்க டயட் ரூல்ஸ்க்கு செட் ஆகாது. இதை மெதுவா கீழே வச்சிடுங்க!`;
    }
    if ((isHeavyMeat && (caresAboutSodium || caresAboutSatFat || hasHighSodium)) || (hasHighSodium && caresAboutSodium)) {
      return `${name}, ஆல்ரெடி பி.பி. புயல் வேகத்துல போயிட்டு இருக்கு. ${foodTa} நமக்கு வேணாம்!`;
    }
    if (hasHighSugar && caresAboutSugar) {
      return `${name}, உங்களுக்கு சுகர் ஆல்ரெடி அதிகமா இருக்கு. இந்த ${foodTa} நமக்கு தேவைதானா?`;
    }
    if (hasHighSugar) {
      return `${name}, இந்த ${foodTa} ரொம்ப ஸ்வீட் தான். ஆனா சுகர் லெவல் கோச்சிக்கப் போகுது, கொஞ்சம் பார்த்து சாப்பிடுங்க!`;
    }
    if (hasHighSodium) {
      return `${name}, இந்த ${foodTa}ல உப்பு கொஞ்சம் ஜாஸ்தியா இருக்கு. உங்க ஹார்ட்டுக்கு கொஞ்சம் ரெஸ்ட் குடுங்க!`;
    }
    if (hasHighSatFat || isHeavyMeat) {
      return `ஹலோ ${name}! ${foodTa} கொஞ்சம் ஹெவியான ஐட்டம். இன்னைக்கு சாப்பிட்டா நாளைக்கு ஜிம்ல ஓட வேண்டியிருக்கும், அளவா சாப்பிடுங்க!`;
    }
    if (verdict === 'limited_data') {
      return `${name}, இந்த ${foodTa} சீக்ரெட் ஐட்டம் போல, ஊட்டச்சத்து டேட்டா காணோம். லேபிளை ஸ்கேன் பண்ணினா உண்மை தெரியும்!`;
    }
    return `சபாஷ் ${name}! இந்த ${foodTa} நல்ல சாய்ஸ் தான். தைரியமா அளவோட என்ஜாய் பண்ணுங்க!`;
  }

  // English funny mode
  if (topAllergen) {
    return `Whoa, stop right there, ${name}! ${productName} has an allergy red flag for you. Drop it gently and check that label first!`;
  }
  if (topDiet) {
    return `Hold on, ${name}! ${productName} is trying to sneak past your diet rules. Nice try, snack!`;
  }
  if ((isHeavyMeat && (caresAboutSodium || caresAboutSatFat || hasHighSodium)) || (hasHighSodium && caresAboutSodium)) {
    return `Already your blood pressure is running at storm speed, ${name}! Do we really want this ${productName} right now? Better skip it!`;
  }
  if (hasHighSugar && caresAboutSugar) {
    return `Hey ${name}, your sugar levels are already working overtime! Do we really need this ${productName}?`;
  }
  if (hasHighSugar) {
    return `Easy on the sweet tooth, ${name}! ${productName} is packed with sugar — maybe share half with a friend!`;
  }
  if (hasHighSodium) {
    return `Whoa ${name}, ${productName} is salty enough to challenge the ocean! Give your blood pressure a break today.`;
  }
  if (hasHighSatFat || isHeavyMeat) {
    return `Careful, ${name}! ${productName} is pretty heavy. Unless you plan on running a marathon after lunch, keep the portion tiny!`;
  }
  if (verdict === 'limited_data') {
    return `Hmm ${name}, ${productName} is acting mysterious with missing nutrition facts. Scan the label so we catch it in the act!`;
  }
  return `Nice pick, ${name}! ${productName} gets a happy thumbs up from your health profile. Enjoy every bite!`;
}

export function buildSpokenSummary(params: {
  profileName: string;
  productName: string;
  source: DataProvenance['source'];
  verdict: GuidanceLevel;
  findings: GuidanceFinding[];
  language?: AppLanguage;
  voiceTone?: VoiceTone;
  isHeavyMeat?: boolean;
  caresAboutSodium?: boolean;
  caresAboutSugar?: boolean;
  caresAboutSatFat?: boolean;
}): string {
  const {
    profileName,
    productName,
    source,
    verdict,
    findings,
    language = 'en',
    voiceTone = 'professional',
    isHeavyMeat = false,
    caresAboutSodium = false,
    caresAboutSugar = false,
    caresAboutSatFat = false,
  } = params;

  if (voiceTone === 'funny') {
    return buildFunnySpokenMessage({
      profileName,
      productName,
      verdict,
      findings,
      language,
      isHeavyMeat,
      caresAboutSodium,
      caresAboutSugar,
      caresAboutSatFat,
    });
  }

  if (language === 'ta') {
    const foodTa = localizeProductNameForTamil(productName);
    const dataQualifierTa =
      source === 'ai_estimate'
        ? 'AI மதிப்பீட்டின் அடிப்படையில், '
        : source === 'product_label'
          ? 'தயாரிப்பு லேபிளின்படி, '
          : source === 'verified_database'
            ? 'சரிபார்க்கப்பட்ட தரவுகளின்படி, '
            : '';

    const topAvoid = findings.find((f) => f.severity === 'avoid');
    if (verdict === 'avoid' && topAvoid) {
      return `கவனம். ${foodTa} பொருளில் ஒவ்வாமை அல்லது உணவு எச்சரிக்கை உள்ளது. சாப்பிடும் முன் பேக்கேஜ் லேபிளைச் சரிபார்க்கவும்.`;
    }

    const topCaution = findings.find((f) => f.severity === 'caution');
    if (verdict === 'caution' && topCaution) {
      return `${dataQualifierTa}${foodTa} பொருளை கவனமாகப் பரிசீலிக்கவும். உங்கள் உடல்நல இலக்குக்கு ஏற்ற அளவில் எடுத்துக்கொள்ளவும்.`;
    }

    if (verdict === 'limited_data') {
      return `${foodTa} அடையாளம் காணப்பட்டது, ஆனால் முழுமையான ஊட்டச்சத்து விவரங்கள் இல்லை. லேபிளை ஸ்கேன் செய்யவும்.`;
    }

    return `${dataQualifierTa}${foodTa} உங்கள் உடல்நல விருப்பங்களுக்குப் பொதுவாகப் பொருந்துகிறது.`;
  }

  if (language === 'hi' || language === 'te' || language === 'ml' || language === 'kn') {
    const templates: Record<'hi' | 'te' | 'ml' | 'kn', Record<GuidanceLevel, string>> = {
      hi: {
        avoid: `सावधान। ${productName} में एलर्जी या आहार से जुड़ी चेतावनी है। खाने से पहले पैकेट का लेबल जांचें।`,
        caution: `${productName} को ध्यान से लें। यह आपकी सेहत या शुगर/नमक के लक्ष्य के लिए थोड़ा अधिक हो सकता है।`,
        limited_data: `${productName} की पहचान हुई, लेकिन पूरी पोषण जानकारी उपलब्ध नहीं है। लेबल स्कैन करें।`,
        suitable: `${productName} आपकी सेहत की प्राथमिकताओं के अनुसार सामान्य रूप से उपयुक्त है।`,
      },
      te: {
        avoid: `జాగ్రత్త. ${productName} లో అలర్జీ లేదా ఆహార హెచ్చరిక ఉంది. తినే ముందు ప్యాకెట్ లేబుల్ తనిఖీ చేయండి.`,
        caution: `${productName} ను జాగ్రత్తగా తీసుకోండి. మీ ఆరోగ్య లక్ష్యాలకు తగిన పరిమాణంలోనే తినండి.`,
        limited_data: `${productName} గుర్తించబడింది, కానీ పూర్తి పోషకాహార వివరాలు లేవు. లేబుల్ స్కాన్ చేయండి.`,
        suitable: `${productName} మీ ఆరోగ్య ప్రాధాన్యతలకు సాధారణంగా సరిపోతుంది.`,
      },
      ml: {
        avoid: `ശ്രദ്ധിക്കുക. ${productName} എന്നതിൽ അലർജി അല്ലെങ്കിൽ ഭക്ഷണ മുന്നറിയിപ്പുണ്ട്. കഴിക്കുന്നതിനു മുൻപ് ലേബൽ പരിശോധിക്കുക.`,
        caution: `${productName} ശ്രദ്ധയോടെ കഴിക്കുക. നിങ്ങളുടെ ആരോഗ്യ ലക്ഷ്യങ്ങൾക്ക് അനുയോജ്യമായ അളവിൽ മാത്രം ഉപയോഗിക്കുക.`,
        limited_data: `${productName} തിരിച്ചറിഞ്ഞു, എന്നാൽ പൂർണ്ണ പോഷകാഹാര വിവരങ്ങൾ ലഭ്യമല്ല. ലേബൽ സ്കാൻ ചെയ്യുക.`,
        suitable: `${productName} നിങ്ങളുടെ ആരോഗ്യ താൽപര്യങ്ങൾക്ക് പൊതുവെ അനുയോജ്യമാണ്.`,
      },
      kn: {
        avoid: `ಎಚ್ಚರಿಕೆ. ${productName} ನಲ್ಲಿ ಅಲರ್ಜಿ ಅಥವಾ ಆಹಾರದ ಎಚ್ಚರಿಕೆ ಇದೆ. ತಿನ್ನುವ ಮೊದಲು ಲೇಬಲ್ ಪರಿಶೀಲಿಸಿ.`,
        caution: `${productName} ಅನ್ನು ಎಚ್ಚರಿಕೆಯಿಂದ ಸೇವಿಸಿ. ನಿಮ್ಮ ಆರೋಗ್ಯ ಗುರಿಗೆ ತಕ್ಕ ಪ್ರಮಾಣದಲ್ಲೇ ಬಳಸಿ.`,
        limited_data: `${productName} ಗುರುತಿಸಲಾಗಿದೆ, ಆದರೆ ಸಂಪೂರ್ಣ ಪೌಷ್ಟಿಕಾಂಶ ವಿವರಗಳು ಲಭ್ಯವಿಲ್ಲ. ಲೇಬಲ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.`,
        suitable: `${productName} ನಿಮ್ಮ ಆರೋಗ್ಯ ಆದ್ಯತೆಗಳಿಗೆ ಸಾಮಾನ್ಯವಾಗಿ ಹೊಂದಿಕೆಯಾಗುತ್ತದೆ.`,
      },
    };
    return templates[language][verdict];
  }

  const dataQualifier =
    source === 'ai_estimate'
      ? 'Based on an AI estimate, '
      : source === 'product_label'
        ? 'From the product label, '
        : source === 'verified_database'
          ? 'From verified nutrition data, '
          : '';

  const topAvoid = findings.find((f) => f.severity === 'avoid');
  if (verdict === 'avoid' && topAvoid) {
    return `Caution with ${productName}. ${dataQualifier}${topAvoid.title.toLowerCase()}. Please verify the physical label before eating.`;
  }

  const topCaution = findings.find((f) => f.severity === 'caution');
  if (verdict === 'caution' && topCaution) {
    return `${dataQualifier}${productName} is worth reviewing. Note: ${topCaution.title.toLowerCase()}.`;
  }

  if (verdict === 'limited_data') {
    return `I identified ${productName}, but verified nutrition details are missing. Please scan the nutrition label or search by barcode for personalized feedback.`;
  }

  const topOk = findings.find((f) => f.severity === 'ok');
  if (topOk) {
    return `${dataQualifier}${productName} appears generally aligned with your profile, with ${topOk.title.toLowerCase()}.`;
  }
  return `${dataQualifier}${productName} appears generally aligned with your saved health preferences.`;
}

/**
 * Generates the brief automatic spoken pause alert used when Version 2 detects
 * a sustained hand-to-food grasp or pickup. Uses only actual retrieved numbers.
 */
export function buildAutoGraspSpokenMessage(
  record: FoodEvaluationRecord,
  language?: AppLanguage,
  voiceTone?: VoiceTone,
  profileName?: string,
): string {
  const activeLang: AppLanguage = language ?? record.language ?? 'en';
  const activeTone: VoiceTone = voiceTone ?? record.voiceTone ?? 'professional';
  const { product, nutrition, provenance, findings } = record;

  if (activeTone === 'funny') {
    return record.voiceTone === 'funny' && record.language === activeLang
      ? record.spokenMessage
      : buildFunnySpokenMessage({
          profileName: profileName ?? '',
          productName: product.productName,
          verdict: record.verdict,
          findings,
          language: activeLang,
          isHeavyMeat: detectHeavyMeatOrNonVeg(product.productName, product.ingredientsText),
          caresAboutSodium: findings.some((f) => (f.id === 'sodium-high' && f.category === 'condition') || f.id === 'vitals-bp-watch'),
          caresAboutSugar: findings.some((f) => (f.id === 'sugar-high' && f.category === 'condition') || f.id === 'vitals-sugar-watch'),
          caresAboutSatFat: findings.some((f) => (f.id === 'satfat-high' && f.category === 'condition') || f.id === 'vitals-chol-watch'),
        });
  }

  if (activeLang === 'ta') {
    const foodTa = localizeProductNameForTamil(product.productName);
    const basisTa =
      nutrition.basis === 'per_100g'
        ? '100 கிராமுக்கு'
        : nutrition.basis === 'per_serving'
          ? 'ஒரு பரிமாறலுக்கு'
          : '';
    const estTa = provenance.source === 'ai_estimate' ? 'சுமார் ' : '';
    const topAvoid = findings.find((f) => f.severity === 'avoid');
    if (topAvoid) {
      return `ஒரு நிமிடம் கவனிக்கவும். ${foodTa} பொருளில் ஒவ்வாமை அல்லது உணவு எச்சரிக்கை உள்ளது. சாப்பிடும் முன் லேபிளைச் சரிபார்க்கவும்.`;
    }
    if (nutrition.sugarsG !== null && nutrition.sugarsG >= 10) {
      return `${foodTa}. ${basisTa} ${estTa}${Math.round(nutrition.sugarsG)} கிராம் சர்க்கரை உள்ளது. உங்கள் உணவுத் திட்டத்திற்கு ஏற்ப அளவாக எடுத்துக்கொள்ளவும்.`;
    }
    if (nutrition.sodiumMg !== null && nutrition.sodiumMg >= 400) {
      return `${foodTa}. ${basisTa} ${estTa}${Math.round(nutrition.sodiumMg)} மில்லிகிராம் சோடியம் உள்ளது. உங்கள் உடல்நல இலக்குக்கு ஏற்ப கவனிக்கவும்.`;
    }
    if (nutrition.carbsG !== null && nutrition.carbsG >= 15) {
      return `${foodTa}. ${basisTa} ${estTa}${Math.round(nutrition.carbsG)} கிராம் மாவுச்சத்து உள்ளது. உங்கள் உணவுத் திட்டத்திற்கு ஏற்ப எடுத்துக்கொள்ளவும்.`;
    }
    if (nutrition.caloriesKcal !== null) {
      const fiberPart =
        nutrition.fiberG !== null ? `, ${Math.round(nutrition.fiberG)} கிராம் நார்ச்சத்து` : '';
      return `${foodTa}. ${basisTa} ${estTa}${Math.round(nutrition.caloriesKcal)} கலோரி${fiberPart} உள்ளது. உங்கள் உடல்நல விருப்பங்களுக்கு இது பொதுவாகப் பொருந்துகிறது.`;
    }
    return buildSpokenSummary({
      profileName: '',
      productName: product.productName,
      source: provenance.source,
      verdict: record.verdict,
      findings,
      language: 'ta',
    });
  }

  const basisLabel =
    nutrition.basis === 'per_100g'
      ? 'per 100 grams'
      : nutrition.basis === 'per_serving'
        ? 'per serving'
        : 'as listed';

  const topAvoid = findings.find((f) => f.severity === 'avoid');
  if (topAvoid) {
    return `Pause for a moment. ${product.productName} may trigger an alert: ${topAvoid.title.toLowerCase()}. Please verify the physical label before eating.`;
  }

  if (nutrition.carbsG !== null && nutrition.carbsG >= 15) {
    const qualify = provenance.source === 'ai_estimate' ? 'an estimated ' : '';
    return `Pause for a moment. This ${product.productName} contains ${qualify}${Math.round(nutrition.carbsG)} grams of carbohydrates ${basisLabel}. Check whether it fits your personal dietary plan.`;
  }

  if (nutrition.sugarsG !== null && nutrition.sugarsG >= 10) {
    const qualify = provenance.source === 'ai_estimate' ? 'an estimated ' : '';
    return `Pause for a moment. This ${product.productName} contains ${qualify}${Math.round(nutrition.sugarsG)} grams of sugar ${basisLabel}. Check whether it fits your personal dietary plan.`;
  }

  if (nutrition.sodiumMg !== null && nutrition.sodiumMg >= 400) {
    const qualify = provenance.source === 'ai_estimate' ? 'an estimated ' : '';
    return `Pause for a moment. This ${product.productName} contains ${qualify}${Math.round(nutrition.sodiumMg)} milligrams of sodium ${basisLabel}. Check whether it fits your personal dietary plan.`;
  }

  return `Pause for a moment. ${record.spokenMessage}`;
}
