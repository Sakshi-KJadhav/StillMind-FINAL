import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles, Stethoscope } from 'lucide-react';
import {
  describeRecommendedTherapistFit,
  MATCH_BUDGET_OPTIONS,
  MATCH_TIME_OPTIONS,
  MATCH_URGENCY_OPTIONS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  THERAPY_APPROACH_OPTIONS,
  type MatchBudgetTier,
  type MatchPreferredTime,
  type MatchUrgencyLevel,
  type TherapistMatchScreening as TherapistMatchScreeningType,
  type TherapyApproachId,
} from '../shared/therapists';

interface TherapistMatchScreeningProps {
  initialScreening?: TherapistMatchScreeningType | null;
  defaultConcern?: string | null;
  onComplete: (screening: TherapistMatchScreeningType) => void;
  onSkip?: () => void;
}

export function TherapistMatchScreening({
  initialScreening,
  defaultConcern,
  onComplete,
  onSkip,
}: TherapistMatchScreeningProps) {
  const [primaryConcern, setPrimaryConcern] = useState<string>(
    initialScreening?.primaryConcern ||
      (defaultConcern &&
      (THERAPIST_SPECIALIZATIONS as readonly string[]).includes(defaultConcern)
        ? defaultConcern
        : THERAPIST_SPECIALIZATIONS[0])
  );
  const [preferredApproach, setPreferredApproach] =
    useState<TherapyApproachId>(
      initialScreening?.preferredApproach || 'practical_cbt'
    );
  const [budgetTier, setBudgetTier] = useState<MatchBudgetTier>(
    initialScreening?.budgetTier || 'under_1000'
  );
  const [urgency, setUrgency] = useState<MatchUrgencyLevel>(
    initialScreening?.urgency || 'right_now'
  );
  const [preferredTime, setPreferredTime] = useState<MatchPreferredTime>(
    initialScreening?.preferredTime || 'now'
  );
  const [preferredLanguage, setPreferredLanguage] = useState<string>(
    initialScreening?.preferredLanguage || ''
  );

  const previewDraft: TherapistMatchScreeningType = useMemo(
    () => ({
      primaryConcern,
      preferredApproach,
      budgetTier,
      urgency,
      preferredTime,
      preferredLanguage: preferredLanguage || undefined,
      completedAt: new Date().toISOString(),
    }),
    [
      primaryConcern,
      preferredApproach,
      budgetTier,
      urgency,
      preferredTime,
      preferredLanguage,
    ]
  );

  const fit = useMemo(
    () => describeRecommendedTherapistFit(previewDraft),
    [previewDraft]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onComplete({
      ...previewDraft,
      completedAt: new Date().toISOString(),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0B0C12] p-6 sm:p-8 space-y-7 shadow-xs dark:shadow-none"
    >
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-white/[0.08]">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
            <Stethoscope className="w-4 h-4" />
            <span>Step 1 · Pre-Match Screening</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Find the right therapist before browsing the directory
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Answer 5 quick questions so StillMind identifies what type of
            practitioner fits best and ranks clinicians by availability,
            affordability, and verified ratings.
          </p>
        </div>

        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-4 cursor-pointer self-start shrink-0"
          >
            Skip screening &amp; browse all
          </button>
        )}
      </div>

      {/* 1. Primary Concern */}
      <div className="space-y-2.5">
        <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
          1. What are you mainly hoping to work through?
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {THERAPIST_SPECIALIZATIONS.map((concern) => {
            const active = primaryConcern === concern;
            return (
              <button
                key={concern}
                type="button"
                onClick={() => setPrimaryConcern(concern)}
                className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-50 border-violet-600 text-violet-950 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA] dark:text-slate-100 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#101626] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {concern}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Preferred Therapy Approach */}
      <div className="space-y-2.5">
        <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
          2. Which therapy approach feels most helpful right now?
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {THERAPY_APPROACH_OPTIONS.map((approach) => {
            const active = preferredApproach === approach.id;
            return (
              <button
                key={approach.id}
                type="button"
                onClick={() => setPreferredApproach(approach.id)}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50 border-teal-600 text-slate-950 dark:bg-[#5EEAD4]/12 dark:border-[#5EEAD4] dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#101626] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-semibold">
                    {approach.label}
                  </span>
                  {active && (
                    <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4] shrink-0" />
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {approach.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Budget Range */}
      <div className="space-y-2.5">
        <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
          3. Comfort budget per session (INR)
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {MATCH_BUDGET_OPTIONS.map((opt) => {
            const active = budgetTier === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBudgetTier(opt.id)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-50 border-violet-600 text-slate-950 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA] dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#101626] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold font-mono tabular-nums">
                  {opt.label}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                  {opt.hint}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 & 5. Urgency, Preferred Time & Language */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2.5">
          <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
            4. How soon do you want to connect?
          </label>
          <div className="space-y-2">
            {MATCH_URGENCY_OPTIONS.map((opt) => {
              const active = urgency === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setUrgency(opt.id)}
                  className={`w-full p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-50 border-teal-600 text-slate-950 dark:bg-[#5EEAD4]/12 dark:border-[#5EEAD4] dark:text-slate-100'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#101626] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {opt.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
              5. Preferred session window
            </label>
            <div className="grid grid-cols-2 gap-2">
              {MATCH_TIME_OPTIONS.map((opt) => {
                const active = preferredTime === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreferredTime(opt.id)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-violet-50 border-violet-600 text-slate-950 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA] dark:text-slate-100 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#101626] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="screening-language"
              className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              Preferred language (optional)
            </label>
            <select
              id="screening-language"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#101626] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            >
              <option value="">Any language</option>
              {THERAPIST_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Live Therapist Fit Summary & Submit */}
      <div className="rounded-xl border border-violet-200 dark:border-[#A78BFA]/35 bg-violet-50/60 dark:bg-[#12182A] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-violet-800 dark:text-[#A78BFA]">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>Recommended Profile: {fit.fitTitle}</span>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {fit.fitSummary}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {fit.approachLabel} · {fit.budgetLabel} · {fit.urgencyLabel} · {fit.timeLabel}
          </p>
        </div>

        <button
          type="submit"
          className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>See Matched Therapists</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </form>
  );
}
