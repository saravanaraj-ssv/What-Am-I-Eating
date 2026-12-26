import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAILY_SODIUM_GUIDELINE_MG,
  DAILY_SUGAR_GUIDELINE_G,
  getTodayKey,
  summarizeDailyEntries,
} from './dailyLog';

test('getTodayKey formats YYYY-MM-DD cleanly', () => {
  const key = getTodayKey(new Date('2026-12-27T01:15:00Z'));
  assert.match(key, /^\d{4}-\d{2}-\d{2}$/);
});

test('summarizeDailyEntries sums nutrition and caps guideline percentages at 100%', () => {
  const totals = summarizeDailyEntries(
    [
      {
        id: '1',
        productName: 'Sweet Drink',
        servingLabel: '200 g',
        caloriesKcal: 120,
        sugarsG: 20,
        sodiumMg: 600,
        loggedAt: '2026-12-27T00:00:00.000Z',
      },
      {
        id: '2',
        productName: 'Salty Chips',
        servingLabel: '50 g',
        caloriesKcal: 260,
        sugarsG: 10,
        sodiumMg: 1600,
        loggedAt: '2026-12-27T01:00:00.000Z',
      },
    ],
    '2026-12-27',
  );

  assert.equal(totals.count, 2);
  assert.equal(totals.caloriesKcal, 380);
  assert.equal(totals.sugarsG, 30);
  assert.equal(totals.sodiumMg, 2200);
  assert.ok(totals.sugarsG > DAILY_SUGAR_GUIDELINE_G);
  assert.ok(totals.sodiumMg > DAILY_SODIUM_GUIDELINE_MG);
  assert.equal(totals.sugarPct, 100);
  assert.equal(totals.sodiumPct, 100);
});
