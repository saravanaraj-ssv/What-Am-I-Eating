import { INDIAN_FOOD_DATABASE, toIndianLookupItem } from '../data/indianFoods';
import { FoodEvaluationRecord, HealthProfile, LookupResultItem } from '../types/health';
import { RankedFoodItem, rankFoodsForProfile } from './foodRanker';

function inferSwapCategory(record: FoodEvaluationRecord): string | null {
  const text = `${record.product.category ?? ''} ${record.product.productName}`.toLowerCase();
  if (/fruit|apple|mango|banana|guava|grape|juice/.test(text)) return 'fruit';
  if (/sweet|mithai|candy|chocolate|cake|dessert|pak|laddu|jalebi|halwa|rasgulla/.test(text)) {
    return 'snack';
  }
  if (/chip|crisp|snack|biscuit|cookie|murukku|mixture|namkeen|samosa|vada/.test(text)) {
    return 'snack';
  }
  if (/breakfast|idli|dosa|parotta|puri|upma|pongal|poha|bread/.test(text)) return 'meal';
  if (/rice|biryani|curry|meal|dal|sambar|roti|chapati|naan/.test(text)) return 'meal';
  if (/flour|millet|grain|oil|ghee|sugar|jaggery|grocery|nut|almond|peanut/.test(text)) {
    return 'grocery';
  }
  return null;
}

/**
 * Suggests up to `limit` safer, higher-scoring, allergy-safe alternatives from the
 * local curated catalog whenever an evaluated item triggers caution or avoid alerts.
 */
export function findSaferSwaps(
  record: FoodEvaluationRecord,
  profile: HealthProfile,
  limit = 3,
): RankedFoodItem[] {
  const targetName = record.product.productName.toLowerCase().trim();
  const preferredCategory = inferSwapCategory(record);

  const candidates: LookupResultItem[] = INDIAN_FOOD_DATABASE.filter(
    (entry) => entry.name.toLowerCase().trim() !== targetName,
  ).map((entry) => ({
    ...toIndianLookupItem(entry),
    barcode: entry.id,
  }));

  const currentItem: LookupResultItem = {
    barcode: record.product.barcode ?? '',
    productName: record.product.productName,
    brand: record.product.brand,
    category: record.product.category,
    ingredientsText: record.product.ingredientsText,
    allergens: record.product.detectedAllergens,
    nutrition: record.nutrition,
    sourceUrl: record.provenance.sourceUrl,
    imageUrl: null,
    hasCompleteMacros: true,
    sourceName: record.provenance.databaseName ?? undefined,
  };

  const currentScore = rankFoodsForProfile([currentItem], profile)[0]?.score ?? 50;
  const ranked = rankFoodsForProfile(candidates, profile).filter(
    (r) =>
      !r.hasAllergenConflict &&
      !r.hasDietConflict &&
      r.tier !== 'avoid' &&
      r.score >= Math.max(currentScore + 8, 72),
  );

  // Prefer same-category swaps first, then fill with top overall aligned picks.
  const sameCat = preferredCategory
    ? ranked.filter((r) => (r.item.category ?? '').toLowerCase().includes(preferredCategory))
    : [];
  const other = ranked.filter((r) => !sameCat.includes(r));

  return [...sameCat, ...other].slice(0, limit).map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}
