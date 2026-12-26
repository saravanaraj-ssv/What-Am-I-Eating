import assert from 'node:assert/strict';
import test from 'node:test';
import { findSaferSwaps } from './saferSwaps';
import { FoodEvaluationRecord, HealthProfile } from '../types/health';

const profile: HealthProfile = {
  id: 'primary',
  name: 'Test',
  age: 40,
  conditions: ['Type 2 diabetes', 'High blood pressure'],
  goals: ['Reduce added sugar', 'Lower sodium intake', 'Higher fiber'],
  allergies: ['Peanuts'],
  dietaryPreferences: ['Vegetarian'],
  updatedAt: '2026-12-27T00:00:00.000Z',
};

test('findSaferSwaps suggests higher-scoring allergy-safe alternatives for risky snacks', () => {
  const riskyRecord: FoodEvaluationRecord = {
    id: 'risky-1',
    createdAt: '2026-12-27T00:00:00.000Z',
    inputMode: 'lookup',
    product: {
      productName: 'Mysore Pak',
      brand: null,
      category: 'snack',
      barcode: 'sweet-mysore-pak',
      confidence: 1,
      confidenceLabel: 'High',
      ingredientsText: 'Sugar, ghee, gram flour',
      detectedAllergens: [],
      nutritionLabelVisible: false,
    },
    nutrition: {
      basis: 'per_100g',
      servingSize: '100 g',
      caloriesKcal: 480,
      proteinG: 5,
      carbsG: 58,
      sugarsG: 42,
      fiberG: 1,
      fatG: 26,
      saturatedFatG: 15,
      sodiumMg: 120,
    },
    provenance: {
      source: 'verified_database',
      label: 'Verified database',
      databaseName: 'IFCT',
      barcode: null,
      sourceUrl: null,
      note: '',
    },
    verdict: 'caution',
    verdictLabel: 'Review carefully',
    summary: '',
    spokenMessage: '',
    findings: [],
    aiNote: null,
    disclaimer: '',
  };

  const swaps = findSaferSwaps(riskyRecord, profile, 3);
  assert.equal(swaps.length, 3);
  for (const swap of swaps) {
    assert.equal(swap.hasAllergenConflict, false);
    assert.equal(swap.hasDietConflict, false);
    assert.ok(swap.score >= 72);
    assert.notEqual(swap.item.productName.toLowerCase(), 'mysore pak');
  }
});
