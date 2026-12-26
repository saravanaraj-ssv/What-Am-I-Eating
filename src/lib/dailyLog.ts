export interface DailyIntakeEntry {
  id: string;
  productName: string;
  servingLabel: string;
  caloriesKcal: number;
  sugarsG: number;
  sodiumMg: number;
  loggedAt: string; // ISO
}

export interface DailyIntakeDay {
  date: string; // YYYY-MM-DD
  entries: DailyIntakeEntry[];
}

export interface DailyTotals {
  date: string;
  count: number;
  caloriesKcal: number;
  sugarsG: number;
  sodiumMg: number;
  sugarPct: number;
  sodiumPct: number;
  entries: DailyIntakeEntry[];
}

export const DAILY_SUGAR_GUIDELINE_G = 25; // WHO conditional target for free sugars
export const DAILY_SODIUM_GUIDELINE_MG = 2000; // WHO sodium guideline
const DAILY_LOG_KEY = 'hg_daily_intake_v1';
const MAX_DAYS_KEPT = 7;

export function getTodayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function safeNonNeg(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0
    ? Math.round(val * 10) / 10
    : 0;
}

export function loadDailyLogMap(): Record<string, DailyIntakeEntry[]> {
  try {
    const raw = window.localStorage.getItem(DAILY_LOG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, DailyIntakeEntry[]> = {};
    for (const [date, entries] of Object.entries(parsed)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(entries)) continue;
      clean[date] = entries.filter(
        (e): e is DailyIntakeEntry =>
          Boolean(
            e &&
              typeof e === 'object' &&
              typeof e.id === 'string' &&
              typeof e.productName === 'string',
          ),
      );
    }
    return clean;
  } catch {
    return {};
  }
}

function saveDailyLogMap(map: Record<string, DailyIntakeEntry[]>): void {
  try {
    const keys = Object.keys(map).sort().slice(-MAX_DAYS_KEPT);
    const pruned: Record<string, DailyIntakeEntry[]> = {};
    for (const k of keys) pruned[k] = map[k];
    window.localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function summarizeDailyEntries(entries: DailyIntakeEntry[], date = getTodayKey()): DailyTotals {
  let caloriesKcal = 0;
  let sugarsG = 0;
  let sodiumMg = 0;
  for (const e of entries) {
    caloriesKcal += safeNonNeg(e.caloriesKcal);
    sugarsG += safeNonNeg(e.sugarsG);
    sodiumMg += safeNonNeg(e.sodiumMg);
  }
  const cal = Math.round(caloriesKcal);
  const sug = Math.round(sugarsG * 10) / 10;
  const sod = Math.round(sodiumMg);
  return {
    date,
    count: entries.length,
    caloriesKcal: cal,
    sugarsG: sug,
    sodiumMg: sod,
    sugarPct: Math.min(100, Math.round((sug / DAILY_SUGAR_GUIDELINE_G) * 100)),
    sodiumPct: Math.min(100, Math.round((sod / DAILY_SODIUM_GUIDELINE_MG) * 100)),
    entries,
  };
}

export function getTodayTotals(now = new Date()): DailyTotals {
  const date = getTodayKey(now);
  const map = loadDailyLogMap();
  return summarizeDailyEntries(map[date] ?? [], date);
}

export function addEntryToTodayLog(
  entry: Omit<DailyIntakeEntry, 'id' | 'loggedAt'>,
  now = new Date(),
): DailyTotals {
  const date = getTodayKey(now);
  const map = loadDailyLogMap();
  const next: DailyIntakeEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    productName: entry.productName.trim().slice(0, 80) || 'Food item',
    servingLabel: entry.servingLabel.trim().slice(0, 40) || '1 serving',
    caloriesKcal: Math.round(safeNonNeg(entry.caloriesKcal)),
    sugarsG: safeNonNeg(entry.sugarsG),
    sodiumMg: Math.round(safeNonNeg(entry.sodiumMg)),
    loggedAt: now.toISOString(),
  };
  map[date] = [next, ...(map[date] ?? [])].slice(0, 40);
  saveDailyLogMap(map);
  return summarizeDailyEntries(map[date], date);
}

export function clearTodayLog(now = new Date()): DailyTotals {
  const date = getTodayKey(now);
  const map = loadDailyLogMap();
  delete map[date];
  saveDailyLogMap(map);
  return summarizeDailyEntries([], date);
}

export function clearAllDailyLogs(): void {
  try {
    window.localStorage.removeItem(DAILY_LOG_KEY);
  } catch {
    // Ignore storage errors gracefully.
  }
}
