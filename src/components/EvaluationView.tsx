import { FormEvent, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Dna,
  ExternalLink,
  Info,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { findSaferSwaps } from '../lib/saferSwaps';
import { FoodEvaluationRecord, HealthProfile, LookupResultItem } from '../types/health';

interface EvaluationViewProps {
  record: FoodEvaluationRecord;
  profile: HealthProfile;
  isSpeechSupported: boolean;
  isSpeaking: boolean;
  audioBlocked: boolean;
  muted: boolean;
  onSpeak: (text: string) => void;
  onReplay: (text: string) => void;
  onStopSpeech: () => void;
  onToggleMute: () => void;
  onScanAnother: () => void;
  onBack: () => void;
  onRecheckIngredients?: (ingredientsText: string) => void;
  onLogMeal?: (entry: {
    productName: string;
    servingLabel: string;
    caloriesKcal: number;
    sugarsG: number;
    sodiumMg: number;
  }) => void;
  onSelectSwap?: (item: LookupResultItem) => void;
}

function formatMetric(
  value: number | null,
  unit: string,
  decimals = 1,
  multiplier = 1,
): string {
  if (value === null) return 'Not listed';
  const scaled = value * multiplier;
  const rounded = decimals === 0 ? Math.round(scaled) : Number(scaled.toFixed(decimals));
  return `${rounded} ${unit}`;
}

export function EvaluationView({
  record,
  profile,
  isSpeechSupported,
  isSpeaking,
  audioBlocked,
  muted,
  onSpeak,
  onReplay,
  onStopSpeech,
  onToggleMute,
  onScanAnother,
  onBack,
  onRecheckIngredients,
  onLogMeal,
  onSelectSwap,
}: EvaluationViewProps) {
  const [manualIngredients, setManualIngredients] = useState('');
  const [multiplier, setMultiplier] = useState(1);
  const [loggedToday, setLoggedToday] = useState(false);
  const { product, nutrition, provenance, verdict, verdictLabel, findings, summary, spokenMessage } =
    record;

  const saferSwaps = useMemo(() => {
    if (verdict !== 'caution' && verdict !== 'avoid') return [];
    return findSaferSwaps(record, profile, 3);
  }, [profile, record, verdict]);

  const servingLabel =
    nutrition.basis === 'per_100g'
      ? `${Math.round(multiplier * 100)} g`
      : `${multiplier}× serving`;

  const hasAnyLoggableMetric =
    nutrition.caloriesKcal !== null ||
    nutrition.sugarsG !== null ||
    nutrition.sodiumMg !== null;

  const handleLogAte = () => {
    if (!onLogMeal || loggedToday) return;
    onLogMeal({
      productName: product.productName,
      servingLabel,
      caloriesKcal: (nutrition.caloriesKcal ?? 0) * multiplier,
      sugarsG: (nutrition.sugarsG ?? 0) * multiplier,
      sodiumMg: (nutrition.sodiumMg ?? 0) * multiplier,
    });
    setLoggedToday(true);
  };

  const handleIngredientsSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = manualIngredients.trim();
    if (!cleaned || !onRecheckIngredients) return;
    onRecheckIngredients(cleaned);
    setManualIngredients('');
  };

  const basisText =
    nutrition.basis === 'per_100g'
      ? 'Per 100 g'
      : nutrition.basis === 'per_serving'
        ? nutrition.servingSize
          ? `Per serving (${nutrition.servingSize})`
          : 'Per serving'
        : 'Basis unspecified';

  const verdictStyle =
    verdict === 'avoid'
      ? { box: 'bg-danger-soft border-danger/25 text-danger', Icon: AlertTriangle }
      : verdict === 'caution'
        ? { box: 'bg-caution-soft border-caution/25 text-caution', Icon: AlertTriangle }
        : verdict === 'suitable'
          ? { box: 'bg-ok-soft border-ok/25 text-ok', Icon: CheckCircle2 }
          : { box: 'bg-surface-subtle border-line text-ink-muted', Icon: Info };

  const VerdictIcon = verdictStyle.Icon;

  const nutrientRows = [
    { label: 'Calories', value: formatMetric(nutrition.caloriesKcal, 'kcal', 0, multiplier) },
    { label: 'Protein', value: formatMetric(nutrition.proteinG, 'g', 1, multiplier) },
    { label: 'Carbohydrates', value: formatMetric(nutrition.carbsG, 'g', 1, multiplier) },
    { label: 'Total sugars', value: formatMetric(nutrition.sugarsG, 'g', 1, multiplier) },
    { label: 'Dietary fiber', value: formatMetric(nutrition.fiberG, 'g', 1, multiplier) },
    { label: 'Total fat', value: formatMetric(nutrition.fatG, 'g', 1, multiplier) },
    { label: 'Saturated fat', value: formatMetric(nutrition.saturatedFatG, 'g', 1, multiplier) },
    { label: 'Sodium', value: formatMetric(nutrition.sodiumMg, 'mg', 0, multiplier) },
  ];

  const confidencePct = Math.round(product.confidence * 100);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-24 sm:px-6 md:pb-12 lg:px-8 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onScanAnother}
          className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-line bg-surface px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle"
        >
          Scan another item
        </button>
      </div>

      {/* Product Header & Overall Verdict */}
      <section className="mt-4 rounded-xl border border-line bg-surface p-6 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">
              <span>{provenance.label}</span>
              <span aria-hidden="true"> · </span>
              <span>
                Identification confidence:{' '}
                <span className="font-mono tabular-nums">{confidencePct}%</span> ({product.confidenceLabel})
              </span>
              {product.brand && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{product.brand}</span>
                </>
              )}
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              {product.productName}
            </h1>
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-muted">{summary}</p>
            {product.confidence < 0.72 && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-caution/30 bg-caution-soft px-3.5 py-2.5 text-xs text-caution">
                <span>
                  {record.aiNote?.trim() ||
                    'Lower visual certainty — show the front label text clearly or search by exact product name to verify.'}
                </span>
                <button
                  type="button"
                  onClick={onScanAnother}
                  className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Scan again
                </button>
              </div>
            )}
          </div>

          <div
            className={`inline-flex shrink-0 items-center gap-2 self-start rounded-xl border px-4 py-2.5 text-sm font-semibold ${verdictStyle.box}`}
          >
            <VerdictIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{verdictLabel}</span>
          </div>
        </div>

        {/* Audio Feedback Bar */}
        <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Spoken feedback</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{spokenMessage}</p>
            {!isSpeechSupported && (
              <p className="mt-1 text-xs text-caution">
                Text-to-Speech is not supported in this browser, so feedback is shown as text above.
              </p>
            )}
            {isSpeechSupported && audioBlocked && (
              <p className="mt-1 text-xs font-medium text-caution">
                Your browser blocked automatic playback. Tap Speak or Replay to hear this feedback aloud.
              </p>
            )}
            {isSpeechSupported && !audioBlocked && muted && (
              <p className="mt-1 text-xs text-caution">
                Automatic audio is muted. Tap Replay or unmute to hear spoken feedback.
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isSpeaking ? (
              <button
                type="button"
                onClick={onStopSpeech}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!isSpeechSupported}
                onClick={() => onSpeak(spokenMessage)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Speak</span>
              </button>
            )}

            <button
              type="button"
              disabled={!isSpeechSupported}
              onClick={() => onReplay(spokenMessage)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replay</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-pressed={muted}
              aria-label={muted ? 'Unmute automatic audio feedback' : 'Mute automatic audio feedback'}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-4 text-xs font-medium transition-colors ${
                muted
                  ? 'border-caution/40 bg-caution-soft text-caution'
                  : 'border-line bg-canvas text-ink hover:bg-surface-subtle'
              }`}
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{muted ? 'Muted' : 'Mute'}</span>
            </button>
          </div>
        </div>
      </section>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left: Data provenance & Nutrition table */}
        <section className="rounded-xl border border-line bg-surface p-6 lg:col-span-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <h2 className="text-base font-semibold text-ink">Nutrition facts</h2>
            <span className="text-xs font-medium text-ink-muted">{basisText}</span>
          </div>

          <div
            className={`mt-4 rounded-xl border p-3.5 text-xs leading-relaxed ${
              provenance.source === 'verified_database'
                ? 'border-ok/25 bg-ok-soft text-ok'
                : provenance.source === 'product_label'
                  ? 'border-accent/25 bg-accent-soft text-accent'
                  : 'border-caution/25 bg-caution-soft text-caution'
            }`}
          >
            <p className="font-semibold">{provenance.label}</p>
            <p className="mt-1 opacity-90">{provenance.note}</p>
            {provenance.sourceUrl && /^https:\/\//i.test(provenance.sourceUrl) && (
              <a
                href={provenance.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
              >
                <span>View source record on Open Food Facts</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>

          {/* Interactive serving-size / quantity slider + daily intake log */}
          <div className="mt-4 rounded-xl border border-line bg-surface-subtle p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="serving-slider" className="font-semibold text-ink">
                Real portion you eat
              </label>
              <span className="rounded-full bg-white px-2.5 py-0.5 font-mono font-semibold text-accent shadow-xs">
                {servingLabel}
              </span>
            </div>
            <input
              id="serving-slider"
              type="range"
              min="0.25"
              max="3"
              step="0.25"
              value={multiplier}
              onChange={(e) => {
                setMultiplier(Number(e.target.value));
                setLoggedToday(false);
              }}
              className="mt-2.5 w-full accent-[#10B981]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(nutrition.basis === 'per_100g'
                ? [
                    { label: '50 g', value: 0.5 },
                    { label: '100 g', value: 1 },
                    { label: '150 g', value: 1.5 },
                    { label: '200 g', value: 2 },
                  ]
                : [
                    { label: '0.5×', value: 0.5 },
                    { label: '1×', value: 1 },
                    { label: '1.5×', value: 1.5 },
                    { label: '2×', value: 2 },
                  ]
              ).map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setMultiplier(preset.value);
                    setLoggedToday(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    multiplier === preset.value
                      ? 'border-accent bg-accent text-white'
                      : 'border-line bg-white text-ink-secondary hover:text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {onLogMeal && hasAnyLoggableMetric && (
              <button
                type="button"
                onClick={handleLogAte}
                disabled={loggedToday}
                className={`mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  loggedToday
                    ? 'border border-ok/30 bg-ok-soft text-ok'
                    : 'bg-ink text-white hover:opacity-90'
                }`}
              >
                {loggedToday ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Added {servingLabel} to today&apos;s meter</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>I ate this ({servingLabel}) — add to today&apos;s sugar &amp; sodium</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-muted">
                  <th className="py-2.5 pr-4">Nutrient</th>
                  <th className="py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {nutrientRows.map((row) => (
                  <tr key={row.label}>
                    <td className="py-2.5 pr-4 text-ink">{row.label}</td>
                    <td
                      className={`py-2.5 text-right font-mono text-xs tabular-nums sm:text-sm ${
                        row.value === 'Not listed' ? 'font-sans text-ink-muted' : 'font-medium text-ink'
                      }`}
                    >
                      {row.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {product.barcode && (
            <p className="mt-4 border-t border-line pt-3 text-xs text-ink-muted">
              Barcode: <span className="font-mono tabular-nums text-ink">{product.barcode}</span>
            </p>
          )}
        </section>

        {/* Right: Personalized guidance comparison & ingredients */}
        <section className="space-y-6 lg:col-span-6">
          <div className="rounded-xl border border-line bg-surface p-6">
            <h2 className="border-b border-line pb-3 text-base font-semibold text-ink">
              Personalized guidance
            </h2>

            {findings.length === 0 ? (
              <p className="mt-4 text-sm leading-relaxed text-ink-muted">
                No specific concerns were flagged from the available nutrition facts and your saved
                health profile. Review the ingredient panel on the physical package to confirm.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line">
                {findings.map((finding) => {
                  const Icon =
                    finding.category === 'genetic'
                      ? Dna
                      : finding.category === 'vitals'
                        ? Activity
                        : finding.severity === 'avoid' || finding.severity === 'caution'
                          ? AlertTriangle
                          : finding.severity === 'ok'
                            ? CheckCircle2
                            : Info;
                  const iconColor =
                    finding.severity === 'avoid'
                      ? 'text-danger'
                      : finding.severity === 'caution'
                        ? 'text-caution'
                        : finding.severity === 'ok'
                          ? 'text-ok'
                          : 'text-ink-muted';

                  return (
                    <li key={finding.id} className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0">
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{finding.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                          {finding.detail}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {record.aiNote && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-xs font-semibold text-ink">Visual assistant note</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">{record.aiNote}</p>
              </div>
            )}
          </div>

          {record.hiddenTriggers && record.hiddenTriggers.length > 0 && (
            <div className="rounded-xl border border-caution/30 bg-caution-soft/60 p-6">
              <h2 className="border-b border-caution/20 pb-2.5 text-base font-semibold text-ink">
                Hidden ingredient & claim alerts
              </h2>
              <ul className="mt-3 space-y-3">
                {record.hiddenTriggers.map((trigger) => (
                  <li key={trigger.id} className="text-xs leading-relaxed">
                    <p
                      className={`font-semibold ${
                        trigger.severity === 'avoid' ? 'text-danger' : 'text-caution'
                      }`}
                    >
                      {trigger.claimMismatch ? 'Label claim warning: ' : ''}
                      {trigger.title}
                    </p>
                    <p className="mt-0.5 text-ink-muted">{trigger.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {saferSwaps.length > 0 && (
            <div className="rounded-xl border border-ok/30 bg-ok-soft/50 p-6">
              <div className="flex items-center gap-2 border-b border-ok/20 pb-2.5">
                <Sparkles className="h-4 w-4 text-ok" aria-hidden="true" />
                <h2 className="text-base font-semibold text-ink">Safer swaps for your profile</h2>
              </div>
              <ul className="mt-3 space-y-2.5">
                {saferSwaps.map((swap) => (
                  <li
                    key={`${swap.item.barcode}-${swap.item.productName}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-ok/20 bg-white px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {swap.item.productName}
                      </p>
                      <p className="truncate text-xs text-ink-muted">
                        Score {swap.score}/100
                        {swap.reasons.length > 0 ? ` · ${swap.reasons.slice(0, 2).join(', ')}` : ''}
                      </p>
                    </div>
                    {onSelectSwap && (
                      <button
                        type="button"
                        onClick={() => onSelectSwap(swap.item)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ok px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                      >
                        <span>Check</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-line bg-surface p-6">
            <h2 className="border-b border-line pb-3 text-base font-semibold text-ink">
              Ingredients & allergens
            </h2>
            <p className="mt-3 text-xs leading-relaxed text-ink-muted">
              {product.ingredientsText || 'Ingredient text was not listed or readable for this product.'}
            </p>
            {product.detectedAllergens.length > 0 && (
              <p className="mt-3 text-xs text-ink-muted">
                Tagged allergens:{' '}
                <span className="font-medium text-ink">
                  {product.detectedAllergens.join(', ')}
                </span>
              </p>
            )}

            {record.webSources && record.webSources.some((src) => /^https:\/\//i.test(src.url)) && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="text-[11px] font-semibold text-ink-muted">Verified web sources</p>
                <ul className="mt-1.5 space-y-1">
                  {record.webSources
                    .filter((src) => /^https:\/\//i.test(src.url))
                    .map((src) => (
                      <li key={src.url}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-accent underline underline-offset-2"
                        >
                          <span className="truncate max-w-[260px]">{src.title || src.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                </ul>
              </div>
            )}

            {record.needsIngredientsPhoto && onRecheckIngredients && (
              <form
                onSubmit={handleIngredientsSubmit}
                className="mt-4 space-y-2.5 rounded-xl border border-dashed border-accent/40 bg-accent-soft/50 p-3.5"
              >
                <p className="text-xs font-semibold text-ink">
                  Ingredients unclear online — want to double-check?
                </p>
                <p className="text-[11px] leading-relaxed text-ink-muted">
                  Paste the ingredient list from the back of the pack so I can catch hidden sugar,
                  sodium, fat, or allergen triggers right away.
                </p>
                <textarea
                  value={manualIngredients}
                  onChange={(e) => setManualIngredients(e.target.value)}
                  rows={2}
                  placeholder="e.g. Sugar, maltodextrin, palm oil, INS 322..."
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={!manualIngredients.trim()}
                    className="inline-flex min-h-[34px] items-center rounded-lg bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
                  >
                    Check ingredients
                  </button>
                  <button
                    type="button"
                    onClick={onScanAnother}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle"
                  >
                    Photo back label
                  </button>
                </div>
              </form>
            )}

            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-muted">
              {record.disclaimer}
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
