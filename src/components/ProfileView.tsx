import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Cpu,
  Dna,
  Droplet,
  Heart,
  HeartPulse,
  Pencil,
  Pill,
  Plus,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Volume2,
} from 'lucide-react';
import { GUIDANCE_DISCLAIMER } from '../lib/constants';
import { getLanguageOption, LANGUAGE_OPTIONS } from '../lib/ttsSanitizer';
import { classifyVitals, getVitalGuidanceNote } from '../lib/vitalsGuidance';
import { AppLanguage, HealthProfile, VoiceTone } from '../types/health';
import { VitalsEmptyConstellation } from './VitalsEmptyConstellation';

interface ProfileViewProps {
  profile: HealthProfile;
  profiles?: HealthProfile[];
  activeProfileId?: string;
  historyCount: number;
  language: AppLanguage;
  voiceTone: VoiceTone;
  activeVoiceName: string | null;
  audioError?: string | null;
  onChangeLanguage: (language: AppLanguage) => void;
  onChangeVoiceTone: (tone: VoiceTone) => void;
  onTestVoice: () => void;
  onEditProfile: () => void;
  onSwitchProfile?: (profileId: string) => void;
  onAddFamilyMember?: () => void;
  onDeleteProfile?: (profileId: string) => void;
  onOpenGenetic: () => void;
  onClearHistory: () => void;
  onClearAllData: () => void;
}

export function ProfileView({
  profile,
  profiles = [],
  activeProfileId,
  historyCount,
  language,
  voiceTone,
  activeVoiceName,
  audioError,
  onChangeLanguage,
  onChangeVoiceTone,
  onTestVoice,
  onEditProfile,
  onSwitchProfile,
  onAddFamilyMember,
  onDeleteProfile,
  onOpenGenetic,
  onClearHistory,
  onClearAllData,
}: ProfileViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [expandedVitalId, setExpandedVitalId] = useState<string | null>(null);
  const vitalBadges = classifyVitals(profile.vitals);
  const familyHistory = profile.familyHistory ?? [];

  const updatedLabel = (() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date(profile.updatedAt));
    } catch {
      return profile.updatedAt;
    }
  })();

  const initials = (profile.name.trim() || 'G').slice(0, 1).toUpperCase();

  return (
    <main className="mx-auto w-full max-w-7xl bg-white px-4 py-6 pb-24 sm:px-6 lg:px-8">
      {/* Brand-Kit Profile Header Card */}
      <section className="ui-card flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-4">
          <span
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#A78BFA] via-[#F472B6] to-[#FBBF24] text-2xl font-bold text-white shadow-[0_4px_14px_rgba(167,139,250,0.3)]"
            aria-hidden="true"
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-ink">{profile.name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-2.5 py-0.5 text-[#6D28D9]">
                Age <span className="font-mono tabular-nums">{profile.age}</span>
              </span>
              <span className="rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[#1D4ED8]">
                <span className="font-mono tabular-nums">{vitalBadges.length}</span> readings
              </span>
              <span className="rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-0.5 text-[#C2410C]">
                <span className="font-mono tabular-nums">{familyHistory.length}</span> family history
              </span>
              <span className="rounded-full border border-line bg-[#F3F4F6] px-2.5 py-0.5 font-medium text-ink-secondary">
                Updated {updatedLabel}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onEditProfile}
          className="inline-flex min-h-[40px] w-fit shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] px-4 text-[13px] font-semibold text-white shadow-[0_2px_10px_rgba(37,99,235,0.28)] transition-all hover:from-[#1D4ED8] hover:to-[#4338CA]"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Edit profile</span>
        </button>
      </section>

      {/* 1-Tap Family Member Profiles Switcher */}
      {onSwitchProfile && onAddFamilyMember && (
        <section className="ui-card mt-5 rounded-2xl p-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">Family member profiles</h2>
              <p className="text-xs text-ink-muted">
                Switch in one tap to scan foods for kids, spouse, or parents — all stored locally.
              </p>
            </div>
            {profiles.length < 8 && (
              <button
                type="button"
                onClick={onAddFamilyMember}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-sidebar"
              >
                <Plus className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                <span>Add family member</span>
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {profiles.map((member) => {
              const memberId = member.id || 'primary';
              const isActive = memberId === (activeProfileId || profile.id || 'primary');
              return (
                <div key={memberId} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => onSwitchProfile(memberId)}
                    aria-pressed={isActive}
                    className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-all ${
                      isActive
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-line bg-white text-ink-secondary hover:text-ink'
                    }`}
                  >
                    <span>{member.name}</span>
                    <span className="font-mono text-[11px] opacity-75">{member.age}y</span>
                  </button>
                  {profiles.length > 1 && onDeleteProfile && (
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(memberId)}
                      aria-label={`Remove ${member.name}`}
                      className="ml-1 rounded-full p-1 text-ink-muted hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          {/* 4 Soft-Tinted Focus & Preference Cards */}
          <section className="ui-card rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#6366F1]" aria-hidden="true" />
              <h2 className="text-base font-bold text-ink">Personal focus &amp; preferences</h2>
            </div>

            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] p-4 transition-all hover:-translate-y-0.5 hover:border-[#C4B5FD] hover:shadow-xs">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#A78BFA] to-[#7C3AED] text-white shadow-xs" aria-hidden="true">
                  <Pill className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[#6D28D9]">Health conditions</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-ink">
                    {profile.conditions.length > 0 ? profile.conditions.join(', ') : 'None selected'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 transition-all hover:-translate-y-0.5 hover:border-[#6EE7B7] hover:shadow-xs">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#34D399] to-[#059669] text-white shadow-xs" aria-hidden="true">
                  <Heart className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[#047857]">Health goals</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-ink">
                    {profile.goals.length > 0 ? profile.goals.join(', ') : 'None selected'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 transition-all hover:-translate-y-0.5 hover:border-[#FDBA74] hover:shadow-xs">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FB923C] to-[#EF4444] text-white shadow-xs" aria-hidden="true">
                  <ShieldAlert className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[#C2410C]">Allergies</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-ink">
                    {profile.allergies.length > 0 ? profile.allergies.join(', ') : 'None selected'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 transition-all hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-xs">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#38BDF8] to-[#2563EB] text-white shadow-xs" aria-hidden="true">
                  <Droplet className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[#1D4ED8]">Dietary preferences</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-ink">
                    {profile.dietaryPreferences.length > 0
                      ? profile.dietaryPreferences.join(', ')
                      : 'None selected'}
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Health Readings & Vitals Card */}
          <section className="ui-card overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div className="flex items-center gap-2.5">
                <HeartPulse className="h-5 w-5 text-[#F97316]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-ink">Health readings &amp; vitals</h2>
                  <p className="text-xs text-ink-muted">
                    {profile.vitals?.measuredAt
                      ? `Latest reading date: ${profile.vitals.measuredAt}`
                      : 'Optional HbA1c, blood sugar, BP, cholesterol, TSH, uric acid & BMI'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onEditProfile}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] px-3.5 text-xs font-semibold text-white shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{vitalBadges.length > 0 ? 'Update readings' : 'Add readings'}</span>
              </button>
            </div>

            {vitalBadges.length === 0 ? (
              <div className="flex flex-col items-center gap-4 p-5 sm:flex-row">
                <VitalsEmptyConstellation compact />
                <div className="text-center sm:text-left">
                  <p className="text-sm font-bold text-ink">No readings entered yet.</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
                    Add your HbA1c, fasting or post-meal sugar, blood pressure, cholesterol, TSH, or
                    uric acid to tighten scan alerts automatically.
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <p className="border-b border-line bg-[#F8FAFC] px-5 py-2 text-[11px] font-medium text-ink-muted">
                  Select any reading to see typical range notes and how scans adapt.
                </p>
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
                          className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-[12.5px] transition-colors hover:bg-[#F8FAFC] sm:gap-3 sm:px-5 sm:text-[13px]"
                        >
                          <span className="min-w-0 truncate font-medium text-ink">
                            {badge.label}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 sm:gap-3">
                            <span className="whitespace-nowrap font-mono font-semibold tabular-nums text-ink">
                              {badge.valueText}
                            </span>
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap sm:px-2.5 sm:text-[11px] ${pillClass}`}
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
                          <div className="animate-fade-panel border-t border-line bg-[#F8FAFC] px-5 py-3 text-xs leading-relaxed text-ink-secondary">
                            <p className="font-medium text-ink">{note.typicalRange}</p>
                            <p className="mt-1">{note.scanTip}</p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>

          {/* Family History Card */}
          <section className="ui-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Dna className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
                <h2 className="text-base font-bold text-ink">
                  Family history (Genetic Awareness)
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenGenetic}
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover"
              >
                <span>Manage avoid list</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {familyHistory.length > 0 ? (
                familyHistory.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-3 py-1 text-xs font-semibold text-[#6D28D9]"
                  >
                    {item}
                  </span>
                ))
              ) : (
                <span className="text-sm text-ink-muted">None listed yet</span>
              )}
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              Foods linked to these family conditions are flagged automatically during scans and in
              your spoken feedback.
            </p>
          </section>
        </div>

        {/* Right Column */}
        <section className="space-y-5 lg:col-span-4">
          <div className="ui-card rounded-2xl p-5">
            <h2 className="text-base font-bold text-ink">Voice settings</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Choose your spoken language and personality style for food feedback.
            </p>

            <p className="mt-4 text-xs font-semibold text-ink-secondary">Language</p>
            <div
              role="group"
              aria-label="Spoken feedback language"
              className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-line bg-[#F3F4F6] p-1"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  aria-pressed={language === opt.code}
                  onClick={() => onChangeLanguage(opt.code)}
                  className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-all ${
                    language === opt.code
                      ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>

            <p className="mt-4 text-xs font-semibold text-ink-secondary">Voice style</p>
            <div
              role="group"
              aria-label="Voice style"
              className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-line bg-[#F3F4F6] p-1"
            >
              <button
                type="button"
                aria-pressed={voiceTone === 'professional'}
                onClick={() => onChangeVoiceTone('professional')}
                className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-all ${
                  voiceTone === 'professional'
                    ? 'bg-white text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Professional
              </button>
              <button
                type="button"
                aria-pressed={voiceTone === 'funny'}
                onClick={() => onChangeVoiceTone('funny')}
                className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-all ${
                  voiceTone === 'funny'
                    ? 'bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] text-white shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Funny
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">
              {voiceTone === 'funny'
                ? `Playful reminders using your name (${profile.name}) — great for catching high sugar or salty foods.`
                : 'Calm, direct nutrition guidance suited for everyday scanning.'}
            </p>

            <div className="mt-3 rounded-xl border border-line bg-[#F8FAFC] px-3 py-2 text-xs text-ink-secondary">
              Neural voice:{' '}
              <span className="font-semibold text-ink">
                {activeVoiceName ?? `${getLanguageOption(language).edgeVoice} (Neural)`}
              </span>
            </div>
            <button
              type="button"
              onClick={onTestVoice}
              className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-sidebar"
            >
              <Volume2 className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>{language === 'ta' ? 'குரலைச் சோதிக்க' : 'Test voice'}</span>
            </button>
            {audioError && (
              <p role="alert" className="mt-2.5 text-xs leading-relaxed text-[#DC2626]">
                {audioError}
              </p>
            )}
          </div>

          <div className="ui-card rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
              <h2 className="text-base font-bold text-ink">Detection engine</h2>
            </div>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#047857]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              On-device hand and food tracking runs locally
            </span>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Calls vision analysis only when a steady item is shown or when you tap Scan.
            </p>
          </div>

          <div className="ui-card rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
              <h2 className="text-base font-bold text-ink">Privacy &amp; device data</h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              Your profile, family history, vitals, and{' '}
              <span className="font-mono font-semibold tabular-nums text-ink">{historyCount}</span>{' '}
              saved {historyCount === 1 ? 'evaluation' : 'evaluations'} stay strictly in this
              browser.
            </p>

            {historyCount > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="mt-4 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-4 text-xs font-semibold text-ink transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear scan history</span>
              </button>
            )}

            {confirmClear && (
              <div className="mt-4 space-y-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                <p className="text-xs font-medium text-[#B91C1C]">
                  Remove all {historyCount} saved scans from this device?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                    }}
                    className="min-h-[34px] rounded-lg bg-[#EF4444] px-3.5 text-xs font-semibold text-white"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[34px] rounded-lg border border-line bg-white px-3.5 text-xs font-medium text-ink"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {!confirmResetAll ? (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="mt-2.5 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEE2E2]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear profile &amp; all data</span>
              </button>
            ) : (
              <div className="mt-3 space-y-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                <p className="text-xs font-medium text-[#B91C1C]">
                  Delete your profile, vitals, family history, basket, and scan history from this
                  device?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmResetAll(false);
                      onClearAllData();
                    }}
                    className="min-h-[34px] rounded-lg bg-[#EF4444] px-3.5 text-xs font-semibold text-white"
                  >
                    Delete all data
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    className="min-h-[34px] rounded-lg border border-line bg-white px-3.5 text-xs font-medium text-ink"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      <p className="mt-8 text-xs leading-relaxed text-ink-muted">{GUIDANCE_DISCLAIMER}</p>
    </main>
  );
}
