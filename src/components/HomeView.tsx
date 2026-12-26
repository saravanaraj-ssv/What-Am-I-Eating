import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Dna,
  HeartPulse,
  ListOrdered,
  Play,
  Plus,
} from 'lucide-react';
import scannerFreshHero from '../assets/images/scanner_fresh_hero_1798306691181.jpg';
import basketSouthIndian from '../assets/images/basket_south_indian_1798306690339.jpg';
import basketFruitsSnacks from '../assets/images/basket_fruits_snacks_1798306691205.jpg';
import basketGroceriesPantry from '../assets/images/basket_groceries_pantry_1798306689990.jpg';
import { resolveFamilyConditionGuides } from '../data/geneticGuidance';
import {
  DAILY_SODIUM_GUIDELINE_MG,
  DAILY_SUGAR_GUIDELINE_G,
  DailyTotals,
} from '../lib/dailyLog';
import { classifyVitals, getVitalGuidanceNote } from '../lib/vitalsGuidance';
import { AppScreen, FoodEvaluationRecord, GuidanceLevel, HealthProfile } from '../types/health';
import { FoodCategoryIcon } from './FoodCategoryIcon';
import { VitalsEmptyConstellation } from './VitalsEmptyConstellation';

interface HomeViewProps {
  profile: HealthProfile;
  history: FoodEvaluationRecord[];
  dailyTotals?: DailyTotals;
  onClearTodayLog?: () => void;
  onNavigate: (screen: AppScreen) => void;
  onOpenEvaluation: (record: FoodEvaluationRecord) => void;
}

type SnapshotTab = 'vitals' | 'conditions' | 'genetic';

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function CircularAlignmentRing({ pct }: { pct: number | null }) {
  const value = pct ?? 0;
  const r = 21;
  const c = 2 * Math.PI * r;
  const offset = c - (value / 100) * c;

  return (
    <div className="relative flex h-13 w-13 shrink-0 items-center justify-center" aria-hidden="true">
      <svg className="h-13 w-13 -rotate-90" viewBox="0 0 52 52">
        <circle cx="26" cy="26" r={r} fill="none" stroke="#D1FAE5" strokeWidth="5" />
        {pct !== null && (
          <circle
            cx="26"
            cy="26"
            r={r}
            fill="none"
            stroke="#10B981"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      <span className="absolute font-mono text-[11px] font-bold tabular-nums text-[#047857]">
        {pct !== null ? `${pct}%` : '—'}
      </span>
    </div>
  );
}

function GuidancePill({ verdict, label }: { verdict: FoodEvaluationRecord['verdict']; label: string }) {
  if (verdict === 'suitable') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#047857] whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (verdict === 'caution') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-semibold text-[#B45309] whitespace-nowrap">
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (verdict === 'avoid') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-line bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-ink-secondary whitespace-nowrap">
      {label}
    </span>
  );
}

function SourcePill({ source, label }: { source: FoodEvaluationRecord['provenance']['source']; label: string }) {
  if (source === 'ai_estimate') {
    return (
      <span className="inline-flex items-center rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-2.5 py-0.5 text-xs font-medium text-[#6D28D9] whitespace-nowrap">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-xs font-medium text-[#1D4ED8] whitespace-nowrap">
      {label}
    </span>
  );
}

export function HomeView({
  profile,
  history,
  dailyTotals,
  onClearTodayLog,
  onNavigate,
  onOpenEvaluation,
}: HomeViewProps) {
  const [activeTab, setActiveTab] = useState<SnapshotTab>('vitals');
  const [expandedVitalId, setExpandedVitalId] = useState<string | null>(null);
  const [recentFilter, setRecentFilter] = useState<'all' | GuidanceLevel>('all');
  const [imgFailed, setImgFailed] = useState(false);

  const filteredHistory =
    recentFilter === 'all' ? history : history.filter((item) => item.verdict === recentFilter);
  const recentScans = filteredHistory.slice(0, 6);
  const alignedCount = history.filter((item) => item.verdict === 'suitable').length;
  const cautionCount = history.filter((item) => item.verdict === 'caution').length;
  const avoidCount = history.filter((item) => item.verdict === 'avoid').length;
  const alignedPct = history.length > 0 ? Math.round((alignedCount / history.length) * 100) : null;

  const vitalBadges = classifyVitals(profile.vitals);
  const elevatedVitalsCount = vitalBadges.filter(
    (b) => b.status === 'high' || b.status === 'elevated' || b.status === 'low',
  ).length;

  const familyHistory = profile.familyHistory ?? [];
  const { matched: matchedGuides } = resolveFamilyConditionGuides(familyHistory);
  const topAvoidItems = matchedGuides
    .flatMap((guide) =>
      guide.avoidFoods.slice(0, 2).map((item) => ({
        condition: guide.shortLabel,
        food: item.food,
        swap: item.swap,
      })),
    )
    .slice(0, 4);

  const lastScan = history[0] ?? null;

  const alignedWidth = history.length > 0 ? (alignedCount / history.length) * 100 : 0;
  const cautionWidth = history.length > 0 ? (cautionCount / history.length) * 100 : 0;
  const avoidWidth = history.length > 0 ? (avoidCount / history.length) * 100 : 0;

  return (
    <main className="mx-auto w-full max-w-7xl bg-white px-4 py-6 pb-24 sm:px-6 lg:px-8">
      {/* Page Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-ink">Overview</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {profile.name} · Age <span className="font-mono tabular-nums">{profile.age}</span>
            {profile.vitals?.measuredAt ? ` · Latest readings ${profile.vitals.measuredAt}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-white px-4 text-[13px] font-semibold text-ink shadow-xs transition-all hover:border-line-strong hover:bg-sidebar active:scale-[0.98] whitespace-nowrap"
          >
            <ListOrdered className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
            <span>Rank 8+ Foods</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] px-4 text-[13px] font-semibold text-white shadow-[0_2px_10px_rgba(37,99,235,0.28)] transition-all hover:from-[#1D4ED8] hover:to-[#4338CA] active:scale-[0.98] whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Start Live Scan</span>
          </button>
        </div>
      </div>

      {/* 4 Brand-Kit Soft Tinted KPI Cards */}
      <section aria-label="Health summary" className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="group flex flex-col justify-between rounded-2xl border border-[#DBEAFE] bg-[#F0F7FF] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-md active:scale-[0.99]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#1E3A8A]">Total evaluations</span>
            <ChevronRight
              className="h-4 w-4 text-[#60A5FA] transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3">
            <span className="font-display text-3xl font-bold tabular-nums text-ink">
              {history.length}
            </span>
            <div className="mt-2">
              {avoidCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C]">
                  <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {avoidCount} alert{avoidCount === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-medium text-[#1D4ED8]">
                  {history.length === 0 ? 'Ready to scan' : 'No alerts'}
                </span>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="group flex flex-col justify-between rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#6EE7B7]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#065F46]">Aligned choices</span>
            <ChevronRight
              className="h-4 w-4 text-[#34D399] transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div>
              <span className="font-display text-3xl font-bold tabular-nums text-ink">
                {alignedPct !== null ? `${alignedPct}%` : '—'}
              </span>
              <p className="mt-1 text-xs font-medium text-[#047857]">
                {history.length > 0 ? `${alignedCount} of ${history.length}` : 'No scans yet'}
              </p>
            </div>
            <CircularAlignmentRing pct={alignedPct} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('genetic')}
          className="group flex flex-col justify-between rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#C4B5FD]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#5B21B6]">Family conditions</span>
            <ChevronRight
              className="h-4 w-4 text-[#A78BFA] transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-3xl font-bold tabular-nums text-ink">
                {familyHistory.length}
              </span>
              <span className="text-xs font-medium text-[#6D28D9]">tracked for triggers</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {familyHistory.length > 0 ? (
                familyHistory.slice(0, 2).map((item) => (
                  <span
                    key={item}
                    className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-[#DDD6FE] bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#6D28D9]"
                  >
                    <Dna className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item}</span>
                  </span>
                ))
              ) : (
                <span className="text-xs font-medium text-[#6D28D9]">Add family history</span>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="group flex flex-col justify-between rounded-2xl border border-[#FED7AA] bg-[#FFF7ED] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#FDBA74]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#9A3412]">Health readings</span>
            <ChevronRight
              className="h-4 w-4 text-[#FB923C] transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div>
              <span className="font-display text-3xl font-bold tabular-nums text-ink">
                {vitalBadges.length}
              </span>
              <p className="mt-1 text-xs font-medium text-[#C2410C]">
                {vitalBadges.length === 0
                  ? 'Add readings'
                  : elevatedVitalsCount > 0
                    ? `${elevatedVitalsCount} outside typical`
                    : 'All in range'}
              </p>
            </div>
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FBBF24] to-[#F97316] text-white shadow-[0_4px_10px_rgba(249,115,22,0.28)]"
              aria-hidden="true"
            >
              <HeartPulse className="h-6 w-6" />
            </span>
          </div>
        </button>
      </section>

      {/* Local-Only Daily Sugar & Sodium Running Meter */}
      {dailyTotals && (
        <section className="ui-card mt-5 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">
                Today&apos;s sugar &amp; sodium meter
              </h2>
              <p className="text-xs text-ink-muted">
                {dailyTotals.count === 0
                  ? 'Tap "I ate this" on any food result to track today privately on this device.'
                  : `${dailyTotals.count} logged today · ~${dailyTotals.caloriesKcal} kcal`}
              </p>
            </div>
            {dailyTotals.count > 0 && onClearTodayLog && (
              <button
                type="button"
                onClick={onClearTodayLog}
                className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-secondary hover:text-ink"
              >
                Reset today
              </button>
            )}
          </div>
          <div className="mt-3.5 grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-ink-secondary">Sugar</span>
                <span className={dailyTotals.sugarsG > DAILY_SUGAR_GUIDELINE_G ? 'text-danger' : 'text-ink'}>
                  {dailyTotals.sugarsG} g / {DAILY_SUGAR_GUIDELINE_G} g guide
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className={`h-full rounded-full transition-all ${
                    dailyTotals.sugarPct >= 100
                      ? 'bg-danger'
                      : dailyTotals.sugarPct >= 75
                        ? 'bg-caution'
                        : 'bg-[#10B981]'
                  }`}
                  style={{ width: `${Math.min(100, dailyTotals.sugarPct)}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-ink-secondary">Sodium</span>
                <span className={dailyTotals.sodiumMg > DAILY_SODIUM_GUIDELINE_MG ? 'text-danger' : 'text-ink'}>
                  {dailyTotals.sodiumMg} mg / {DAILY_SODIUM_GUIDELINE_MG} mg guide
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className={`h-full rounded-full transition-all ${
                    dailyTotals.sodiumPct >= 100
                      ? 'bg-danger'
                      : dailyTotals.sodiumPct >= 75
                        ? 'bg-caution'
                        : 'bg-[#2563EB]'
                  }`}
                  style={{ width: `${Math.min(100, dailyTotals.sodiumPct)}%` }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main 2-Column Grid */}
      <section className="mt-6 grid items-stretch gap-5 lg:grid-cols-12">
        {/* Left: Personal Health Snapshot Card */}
        <div className="ui-card flex flex-col justify-between overflow-hidden rounded-2xl lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
              <div
                role="tablist"
                aria-label="Personal health snapshot"
                className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-[#F3F4F6] p-1"
              >
                {(
                  [
                    { id: 'vitals', label: 'Vitals', count: vitalBadges.length },
                    {
                      id: 'conditions',
                      label: 'Conditions',
                      count: profile.conditions.length + profile.allergies.length,
                    },
                    { id: 'genetic', label: 'Genetic', count: familyHistory.length },
                  ] as Array<{ id: SnapshotTab; label: string; count: number }>
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                        active
                          ? 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[10px] tabular-nums ${
                          active ? 'bg-white/25 text-white' : 'bg-[#E5E7EB] text-ink-secondary'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onNavigate(activeTab === 'genetic' ? 'genetic' : 'profile')}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap"
              >
                <span>
                  {activeTab === 'genetic'
                    ? 'Manage list'
                    : activeTab === 'vitals'
                      ? vitalBadges.length > 0
                        ? 'Update readings'
                        : 'Add readings'
                      : 'Edit profile'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {activeTab === 'vitals' && (
              <div className="p-5">
                {vitalBadges.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6 text-center">
                    <VitalsEmptyConstellation />
                    <p className="mt-3 text-base font-bold text-ink">
                      No health readings recorded yet
                    </p>
                    <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-muted">
                      Record optional HbA1c, fasting or post-meal sugar, blood pressure, cholesterol,
                      TSH, or uric acid so food evaluations adjust to your numbers automatically.
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('profile')}
                      className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] px-5 text-[13px] font-semibold text-white shadow-[0_2px_10px_rgba(37,99,235,0.28)] transition-all hover:from-[#1D4ED8] hover:to-[#4338CA]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Add health readings</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-ink-muted">
                      Tap any reading to view reference range context and how scans adapt.
                    </p>
                    <div className="overflow-hidden rounded-xl border border-line">
                      <ul className="divide-y divide-line">
                        {vitalBadges.map((badge) => {
                          const pillClass =
                            badge.status === 'high'
                              ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                              : badge.status === 'elevated' || badge.status === 'low'
                                ? 'bg-[#FFF7ED] text-[#B45309] border-[#FED7AA]'
                                : 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
                          const isExpanded = expandedVitalId === badge.id;
                          const note = getVitalGuidanceNote(badge.id);
                          return (
                            <li key={badge.id} className="bg-white">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedVitalId(isExpanded ? null : badge.id)}
                                className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left text-[12.5px] transition-colors hover:bg-[#F8FAFC] sm:gap-3 sm:px-4 sm:text-[13px]"
                              >
                                <span className="min-w-0 truncate font-medium text-ink">
                                  {badge.label}
                                </span>
                                <span className="flex shrink-0 items-center gap-2 sm:gap-3">
                                  <span className="whitespace-nowrap font-mono font-semibold tabular-nums text-ink">
                                    {badge.valueText}
                                  </span>
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap sm:text-[11px] ${pillClass}`}
                                  >
                                    {badge.statusLabel}
                                  </span>
                                  <ChevronDown
                                    className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-200 ${
                                      isExpanded ? 'rotate-180 text-accent' : ''
                                    }`}
                                    aria-hidden="true"
                                  />
                                </span>
                              </button>
                              {isExpanded && (
                                <div className="animate-fade-panel border-t border-line bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed text-ink-secondary">
                                  <p className="font-medium text-ink">{note.typicalRange}</p>
                                  <p className="mt-1">{note.scanTip}</p>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'conditions' && (
              <dl className="grid gap-3 p-5 sm:grid-cols-2">
                <div className="rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] p-4">
                  <dt className="text-xs font-semibold text-[#6D28D9]">Conditions</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {profile.conditions.length > 0 ? profile.conditions.join(', ') : 'None selected'}
                  </dd>
                </div>
                <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4">
                  <dt className="text-xs font-semibold text-[#047857]">Health goals</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {profile.goals.length > 0 ? profile.goals.join(', ') : 'None selected'}
                  </dd>
                </div>
                <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4">
                  <dt className="text-xs font-semibold text-[#C2410C]">Allergies</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {profile.allergies.length > 0 ? profile.allergies.join(', ') : 'None selected'}
                  </dd>
                </div>
                <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4">
                  <dt className="text-xs font-semibold text-[#1D4ED8]">Dietary preferences</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {profile.dietaryPreferences.length > 0
                      ? profile.dietaryPreferences.join(', ')
                      : 'None selected'}
                  </dd>
                </div>
              </dl>
            )}

            {activeTab === 'genetic' && (
              <div className="p-5">
                {familyHistory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DDD6FE] bg-[#F5F3FF]/60 px-5 py-7 text-center">
                    <p className="text-sm font-bold text-ink">Track inherited health conditions</p>
                    <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-ink-muted">
                      Add conditions that run in your family — such as thyroid, diabetes, or high
                      blood pressure — to see trigger foods to avoid and automatic scan alerts.
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('genetic')}
                      className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] px-4 text-xs font-semibold text-white shadow-xs"
                    >
                      Configure Genetic Awareness
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-1.5">
                      {familyHistory.map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center gap-1 rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-3 py-1 text-xs font-semibold text-[#6D28D9]"
                        >
                          <Dna className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{item}</span>
                        </span>
                      ))}
                    </div>
                    {topAvoidItems.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-line text-xs font-medium text-ink-muted">
                              <th className="py-2 pr-4 font-medium">Trigger food</th>
                              <th className="py-2 pr-4 font-medium">Condition</th>
                              <th className="py-2 font-medium">Suggested swap</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {topAvoidItems.map((entry) => (
                              <tr key={`${entry.condition}-${entry.food}`}>
                                <td className="py-2.5 pr-4 font-medium text-ink">{entry.food}</td>
                                <td className="py-2.5 pr-4 text-ink-muted">{entry.condition}</td>
                                <td className="py-2.5 font-medium text-[#047857]">{entry.swap}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {history.length > 0 && (
            <div className="border-t border-line bg-[#F8FAFC] px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">Evaluation breakdown</span>
                <div className="flex flex-wrap items-center gap-3.5 text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                    <span>
                      Aligned{' '}
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {alignedCount}
                      </span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#F59E0B]" aria-hidden="true" />
                    <span>
                      Review{' '}
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {cautionCount}
                      </span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
                    <span>
                      Alert{' '}
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {avoidCount}
                      </span>
                    </span>
                  </span>
                </div>
              </div>
              <div
                className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]"
                role="img"
                aria-label={`Evaluations: ${alignedCount} aligned, ${cautionCount} review, ${avoidCount} alert`}
              >
                {alignedWidth > 0 && (
                  <div className="h-full bg-[#10B981]" style={{ width: `${alignedWidth}%` }} />
                )}
                {cautionWidth > 0 && (
                  <div className="h-full bg-[#F59E0B]" style={{ width: `${cautionWidth}%` }} />
                )}
                {avoidWidth > 0 && (
                  <div className="h-full bg-[#EF4444]" style={{ width: `${avoidWidth}%` }} />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Food Scanner Photo Card */}
        <div className="ui-card-interactive group flex flex-col overflow-hidden rounded-2xl lg:col-span-5">
          <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-subtle">
            {!imgFailed ? (
              <img
                src={scannerFreshHero}
                alt="Fresh halved pink guava, avocado, rolled oats, almonds, pomegranate, and glass water bottle on sunlit marble"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-surface-subtle">
                <Camera className="h-10 w-10 text-ink-muted" aria-hidden="true" />
              </div>
            )}
            <span className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/95 px-3 py-1 text-xs font-semibold text-ink shadow-sm backdrop-blur-xs">
              <Database className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              <span className="font-mono tabular-nums">8,105</span> indexed foods
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-between p-5">
            <div>
              <h2 className="text-lg font-bold text-ink">Food Scanner</h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
                Scan a live item, ingredient label, or barcode across{' '}
                <span className="font-mono font-semibold tabular-nums text-ink">8,105</span> indexed
                foods. Get instant spoken guidance in English or Tamil tailored to vitals and family
                history.
              </p>

              {lastScan && (
                <button
                  type="button"
                  onClick={() => onOpenEvaluation(lastScan)}
                  className="mt-4 flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-[#F8FAFC] px-3.5 py-2.5 text-left transition-colors hover:border-[#93C5FD] hover:bg-[#F0F7FF]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FoodCategoryIcon
                      name={lastScan.product.productName}
                      category={lastScan.product.category}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-ink-muted">
                        Latest scan · {formatShortDate(lastScan.createdAt)}
                      </p>
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {lastScan.product.productName}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#047857]">
                    {Math.round(lastScan.product.confidence * 100)}%
                  </span>
                </button>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('scanner')}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] px-4 text-[13px] font-semibold text-white shadow-[0_2px_8px_rgba(37,99,235,0.25)] transition-all hover:from-[#1D4ED8] hover:to-[#2563EB] whitespace-nowrap"
              >
                <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Open Scanner</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('compare')}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-line bg-white px-3.5 text-[13px] font-semibold text-ink transition-colors hover:bg-sidebar whitespace-nowrap"
              >
                Compare Basket
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Food Baskets Photo Strip */}
      <section aria-label="Explore curated baskets" className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">Explore curated baskets</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Jump into Food Ranker to compare real everyday foods for your profile
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap"
          >
            <span>Open Ranker</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          {[
            {
              title: 'South Indian Breakfast',
              caption: 'Idli, ragi dosa, sambar & chutneys',
              img: basketSouthIndian,
              alt: 'South Indian breakfast with idli, ragi dosa, sambar, and fresh chutneys',
              tint: 'text-[#C2410C] bg-[#FFF7ED] border-[#FED7AA]',
            },
            {
              title: 'Fruits & Smart Snacks',
              caption: 'Guava, apple, jamun, makhana & almonds',
              img: basketFruitsSnacks,
              alt: 'Ceramic bowls of sliced pink guava, apple wedges, jamun, makhana, and almonds',
              tint: 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]',
            },
            {
              title: 'Everyday Pantry Staples',
              caption: 'Moong dal, oats, ragi, chia & brown rice',
              img: basketGroceriesPantry,
              alt: 'Glass pantry jars of moong dal, rolled oats, ragi flour, nuts, and seeds',
              tint: 'text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]',
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate('compare')}
              className="ui-card-interactive group overflow-hidden rounded-2xl text-left active:scale-[0.99]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-subtle">
                <img
                  src={card.img}
                  alt={card.alt}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
                />
                <span
                  className={`absolute bottom-2.5 left-2.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-xs ${card.tint}`}
                >
                  8 items
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold text-ink">{card.title}</p>
                  <p className="mt-0.5 truncate text-xs text-ink-muted">{card.caption}</p>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                  aria-hidden="true"
                />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Evaluations Table Card (Brand Kit History Styling) */}
      <section className="ui-card mt-6 overflow-hidden rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-ink">Recent evaluations</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Saved locally in this browser for quick review
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {history.length > 0 && (
              <div
                role="group"
                aria-label="Filter recent evaluations"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: 'All', count: history.length },
                    { id: 'suitable', label: 'Aligned', count: alignedCount },
                    { id: 'caution', label: 'Review', count: cautionCount },
                    { id: 'avoid', label: 'Alert', count: avoidCount },
                  ] as Array<{ id: 'all' | GuidanceLevel; label: string; count: number }>
                ).map((pill) => {
                  const active = recentFilter === pill.id;
                  const activeStyle =
                    pill.id === 'suitable'
                      ? 'bg-[#10B981] text-white border-[#10B981]'
                      : pill.id === 'caution'
                        ? 'bg-[#F59E0B] text-white border-[#F59E0B]'
                        : pill.id === 'avoid'
                          ? 'bg-[#EF4444] text-white border-[#EF4444]'
                          : 'bg-[#2563EB] text-white border-[#2563EB]';
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRecentFilter(pill.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
                        active
                          ? activeStyle
                          : 'border-line bg-[#F8FAFC] text-ink-secondary hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span>{pill.label}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          active ? 'opacity-90' : 'text-ink-muted'
                        }`}
                      >
                        {pill.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="ml-1 text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap"
              >
                View all ({history.length})
              </button>
            )}
          </div>
        </div>

        {recentScans.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-bold text-ink">
              {history.length === 0 ? 'No foods evaluated yet' : 'No evaluations in this filter'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-ink-muted">
              {history.length === 0
                ? 'Scan a packaged product, upload a nutrition label photo, or look up a food by barcode to see your personalized evaluation history here.'
                : 'Choose another filter above or view your complete evaluation history.'}
            </p>
            {history.length === 0 ? (
              <button
                type="button"
                onClick={() => onNavigate('scanner')}
                className="mt-4 inline-flex min-h-[38px] items-center justify-center rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] px-4 text-[13px] font-semibold text-white shadow-xs transition-all active:scale-[0.98]"
              >
                Open scanner
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRecentFilter('all')}
                className="mt-4 inline-flex min-h-[36px] items-center justify-center rounded-xl border border-line bg-white px-4 text-xs font-semibold text-ink transition-colors hover:bg-sidebar"
              >
                Show all evaluations
              </button>
            )}
          </div>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden">
              {recentScans.map((record) => {
                const conf = Math.round(record.product.confidence * 100);
                return (
                  <li key={record.id}>
                    <button
                      type="button"
                      onClick={() => onOpenEvaluation(record)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-sidebar"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FoodCategoryIcon
                          name={record.product.productName}
                          category={record.product.category}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">
                            {record.product.productName}
                          </p>
                          <div className="mt-1">
                            <GuidancePill verdict={record.verdict} label={record.verdictLabel} />
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-xs font-bold tabular-nums text-ink">{conf}%</p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                          {formatShortDate(record.createdAt)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-[#F8FAFC] text-xs font-semibold text-ink-muted">
                    <th className="px-5 py-3">Product</th>
                    <th className="px-4 py-3">Guidance</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Confidence</th>
                    <th className="px-5 py-3 text-right">Evaluated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recentScans.map((record) => {
                    const conf = Math.round(record.product.confidence * 100);
                    return (
                      <tr
                        key={record.id}
                        onClick={() => onOpenEvaluation(record)}
                        className="cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                      >
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenEvaluation(record);
                            }}
                            className="flex items-center gap-3 text-left font-semibold text-ink hover:text-accent"
                          >
                            <FoodCategoryIcon
                              name={record.product.productName}
                              category={record.product.category}
                            />
                            <span>{record.product.productName}</span>
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <GuidancePill verdict={record.verdict} label={record.verdictLabel} />
                        </td>
                        <td className="px-4 py-3">
                          <SourcePill source={record.provenance.source} label={record.provenance.label} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span className="w-9 font-mono text-xs font-semibold tabular-nums text-ink">
                              {conf}%
                            </span>
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#E5E7EB]">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#10B981]"
                                style={{ width: `${Math.min(100, Math.max(8, conf))}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-ink-muted">
                          {formatShortDate(record.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
