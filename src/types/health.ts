export type AppScreen =
  | 'onboarding'
  | 'home'
  | 'scanner'
  | 'compare'
  | 'genetic'
  | 'debug'
  | 'evaluation'
  | 'history'
  | 'profile';

export type AppLanguage = 'en' | 'ta' | 'hi' | 'te' | 'ml' | 'kn';

export type VoiceTone = 'professional' | 'funny';

export type NutritionDataSource =
  | 'verified_database'
  | 'product_label'
  | 'ai_estimate'
  | 'unavailable';

export type GuidanceLevel = 'suitable' | 'caution' | 'avoid' | 'limited_data';

export interface HealthVitals {
  hba1cPct?: number | null;
  fastingBloodSugarMgDl?: number | null;
  postMealBloodSugarMgDl?: number | null;
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  totalCholesterolMgDl?: number | null;
  ldlCholesterolMgDl?: number | null;
  tshMiuL?: number | null;
  uricAcidMgDl?: number | null;
  weightKg?: number | null;
  heightCm?: number | null;
  measuredAt?: string | null;
}

export interface HealthProfile {
  id?: string;
  name: string;
  age: number;
  conditions: string[];
  goals: string[];
  allergies: string[];
  dietaryPreferences: string[];
  familyHistory?: string[];
  vitals?: HealthVitals;
  updatedAt: string;
}

export interface NutritionFacts {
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
}

export interface DataProvenance {
  source: NutritionDataSource;
  label: string;
  databaseName: string | null;
  barcode: string | null;
  sourceUrl: string | null;
  note: string;
}

export interface IdentifiedProduct {
  productName: string;
  brand: string | null;
  category: string | null;
  barcode: string | null;
  confidence: number; // 0 to 1
  confidenceLabel: 'High' | 'Medium' | 'Low';
  ingredientsText: string | null;
  detectedAllergens: string[];
  nutritionLabelVisible: boolean;
}

export interface GuidanceFinding {
  id: string;
  category: 'allergen' | 'diet' | 'condition' | 'genetic' | 'vitals' | 'goal' | 'data_quality';
  severity: 'ok' | 'caution' | 'avoid' | 'info';
  title: string;
  detail: string;
}

export interface FoodEvaluationRecord {
  id: string;
  createdAt: string;
  inputMode: 'camera' | 'upload' | 'lookup' | 'auto_grasp';
  imagePreviewDataUrl?: string | null;
  product: IdentifiedProduct;
  nutrition: NutritionFacts;
  provenance: DataProvenance;
  verdict: GuidanceLevel;
  verdictLabel: string;
  summary: string;
  spokenMessage: string;
  findings: GuidanceFinding[];
  aiNote: string | null;
  disclaimer: string;
  language?: AppLanguage;
  voiceTone?: VoiceTone;
  needsIngredientsPhoto?: boolean;
  webSources?: Array<{ url: string; title?: string }>;
  hiddenTriggers?: Array<{
    id: string;
    group: string;
    severity: 'avoid' | 'caution' | 'info';
    title: string;
    detail: string;
    matchedTerms: string[];
    claimMismatch: boolean;
  }>;
}

export interface LookupResultItem {
  barcode: string;
  productName: string;
  brand: string | null;
  category: string | null;
  ingredientsText: string | null;
  allergens: string[];
  nutrition: NutritionFacts;
  sourceUrl: string | null;
  imageUrl: string | null;
  hasCompleteMacros: boolean;
  sourceName?: string;
}
