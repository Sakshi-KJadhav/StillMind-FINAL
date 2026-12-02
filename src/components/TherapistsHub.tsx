import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Phone,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Video,
} from 'lucide-react';
import type { AppAuthUser } from '../context/AuthContext';
import type { PreScreeningProfile } from '../shared/preScreening';
import {
  PRACTICE_TYPE_LABELS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistProfilePublic,
} from '../shared/therapists';
import { TherapistCallRoom } from './TherapistCallRoom';
import therapistUntanglingImg from '../assets/images/therapist_untangling_thoughts_1795782890072.jpg';

interface TherapistsHubProps {
  user: AppAuthUser | null;
  preScreening: PreScreeningProfile | null;
  getIdToken: () => Promise<string | null>;
  onAcceptReflectionConsent: (accepted: boolean) => Promise<void>;
}

export function TherapistsHub({
  user,
  preScreening,
  getIdToken,
  onAcceptReflectionConsent,
}: TherapistsHubProps) {
  const [recommended, setRecommended] = useState<TherapistProfilePublic[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [availableOnly, setAvailableOnly] = useState(true);
  const [callModeFilter, setCallModeFilter] = useState<'all' | TherapistCallMode>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('');
  const [specFilter, setSpecFilter] = useState<string>('');
  const [reflectionConsent, setReflectionConsent] = useState<boolean>(
    Boolean(preScreening?.reflectionShareConsent)
  );
  const [showShareTerms, setShowShareTerms] = useState(false);
  const [connectingTherapistId, setConnectingTherapistId] = useState<number | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [graphicFailed, setGraphicFailed] = useState(false);

  const [activeCall, setActiveCall] = useState<{
    connection: TherapistConnectionInfo;
    clientRoomToken?: string | null;
  } | null>(null);

  useEffect(() => {
    if (preScreening?.reflectionShareConsent) {
      setReflectionConsent(true);
    }
  }, [preScreening?.reflectionShareConsent]);

  const fetchRecommended = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/therapists/recommended', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preScreening,
          availableOnly,
          callMode: callModeFilter === 'all' ? null : callModeFilter,
          language: languageFilter || null,
          specialization: specFilter || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load therapists.');
      }
      setRecommended(Array.isArray(data.therapists) ? data.therapists : []);
    } catch (err: unknown) {
      setListError(
        err instanceof Error ? err.message : 'Unable to load therapists.'
      );
    } finally {
      setLoadingList(false);
    }
  }, [preScreening, availableOnly, callModeFilter, languageFilter, specFilter]);

  useEffect(() => {
    if (!activeCall) {
      void fetchRecommended();
    }
  }, [activeCall, fetchRecommended]);

  const handleToggleConsent = async (checked: boolean) => {
    setReflectionConsent(checked);
    setConnectError(null);
    await onAcceptReflectionConsent(checked);
  };

  const handleConnectTherapist = async (
    therapist: TherapistProfilePublic,
    callMode: TherapistCallMode
  ) => {
    setConnectError(null);
    if (!reflectionConsent) {
      setConnectError(
        'Please accept the automatic reflection memory sharing terms above before connecting.'
      );
      return;
    }

    setConnectingTherapistId(therapist.id);
    try {
      await onAcceptReflectionConsent(true);
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/therapist-connections', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          therapistId: therapist.id,
          callMode,
          clientAlias: preScreening?.preferredName || 'Guest',
          clientReflectionConsent: true,
          preScreening,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to connect to therapist.');
      }

      setActiveCall({
        connection: data.connection,
        clientRoomToken: data.clientRoomToken ?? null,
      });
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to start therapist call.'
      );
    } finally {
      setConnectingTherapistId(null);
    }
  };

  if (activeCall) {
    return (
      <TherapistCallRoom
        connection={activeCall.connection}
        role="client"
        getIdToken={getIdToken}
        clientRoomToken={activeCall.clientRoomToken}
        onCallEnded={() => {
          setActiveCall(null);
          void fetchRecommended();
        }}
      />
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto py-3 space-y-6">
      {/* Header with Visual Untangling Illustration */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs dark:shadow-none">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-2.5">
          <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
            Human Care &amp; Thought Clarity
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Find a Therapist to help untangle what feels heavy
          </h1>
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
            Connect via live video or voice with recommended and available
            certified therapists. Your saved StillMind reflection memory is
            shared automatically so you spend your call sorting through what
            matters—never starting from zero.
          </p>
        </div>
        <div className="lg:col-span-5 bg-slate-100 dark:bg-[#0D1322] min-h-[200px] sm:min-h-[220px]">
          {!graphicFailed ? (
            <img
              src={therapistUntanglingImg}
              alt="Illustration of a compassionate therapist gently untangling tangled threads of thoughts for a user"
              referrerPolicy="no-referrer"
              onError={() => setGraphicFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6 text-slate-500">
              <Stethoscope className="w-8 h-8" />
            </div>
          )}
        </div>
      </div>

      {/* Reflection Memory Automatic Sharing Consent */}
      <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-2.5 shadow-xs dark:shadow-none">
        <label
          htmlFor="hub-reflection-consent"
          className="flex items-start gap-3 cursor-pointer select-none"
        >
          <input
            id="hub-reflection-consent"
            type="checkbox"
            checked={reflectionConsent}
            onChange={(e) => void handleToggleConsent(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-[#0B0F19] accent-teal-600 dark:accent-[#5EEAD4] cursor-pointer shrink-0"
          />
          <span className="text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200">
            <strong className="font-semibold text-teal-700 dark:text-[#5EEAD4]">
              Terms &amp; Conditions — Automatic Reflection Memory Sharing:
            </strong>{' '}
            By connecting with a therapist, your saved StillMind AI reflection
            summaries, mood insights, and current mindset check-in will be
            shared automatically with that therapist for care continuity.{' '}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowShareTerms((v) => !v);
              }}
              className="text-violet-700 dark:text-[#A78BFA] hover:text-violet-900 dark:hover:text-[#DDD6FE] underline underline-offset-4 cursor-pointer"
            >
              {showShareTerms ? 'Hide details' : 'Read sharing details'}
            </button>
          </span>
        </label>

        {showShareTerms && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1">
            <p>
              • What is shared: Your pseudonymous alias, mindset check-in
              label/focus, and up to 5 recent AI reflection summaries and
              takeaways from your StillMind Account Memory
              {!user ? ' (log in to include saved server reflections).' : '.'}
            </p>
            <p>
              • Confidentiality: Therapists are bound by verified ethical and
              legal confidentiality commitments and can view this memory context
              only during your connected video or voice session.
            </p>
          </div>
        )}
      </div>

      {/* Swipeable Call-Mode & Specialization Option Strips */}
      <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4 shadow-xs dark:shadow-none">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
              <span>Personalized Recommendation Ranking</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {preScreening
                ? `Matching for ${preScreening.primaryReason} · ${preScreening.mindsetLabel} · ${preScreening.region}`
                : 'Swipe options below to filter certified therapists by call type, topic, or language.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-teal-600 dark:accent-[#5EEAD4]"
              />
              <span>Available Now Only</span>
            </label>

            <select
              aria-label="Filter by language"
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            >
              <option value="">All Languages</option>
              {THERAPIST_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void fetchRecommended()}
              disabled={loadingList}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Horizontally Swipeable Call Mode + Focus Chips */}
        <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/70">
          <div className="flex items-center gap-2 overflow-x-auto snap-x no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: 'Video & Voice' },
                { id: 'video', label: 'Video Calls Only' },
                { id: 'voice', label: 'Voice Calls Only' },
              ] as const
            ).map((mode) => {
              const active = callModeFilter === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setCallModeFilter(mode.id)}
                  className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#0B0F19] font-semibold'
                      : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}

            <span
              aria-hidden="true"
              className="h-5 w-px bg-slate-200 dark:bg-slate-800 shrink-0 mx-1"
            />

            <button
              type="button"
              onClick={() => setSpecFilter('')}
              className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                specFilter === ''
                  ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19] font-semibold'
                  : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              All Topics
            </button>

            {THERAPIST_SPECIALIZATIONS.map((spec) => {
              const active = specFilter === spec;
              return (
                <button
                  key={spec}
                  type="button"
                  onClick={() => setSpecFilter(active ? '' : spec)}
                  className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19] font-semibold'
                      : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {spec}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {(listError || connectError) && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/35 px-4 py-3 text-xs text-rose-700 dark:text-rose-200"
        >
          {connectError || listError}
        </div>
      )}

      {/* Therapist Cards or Honest Empty State */}
      {loadingList ? (
        <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
          Finding certified and available therapists...
        </div>
      ) : recommended.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-8 sm:p-10 text-center space-y-4 shadow-xs dark:shadow-none">
          <div className="w-12 h-12 rounded-full bg-violet-100 dark:bg-[#161E31] text-violet-700 dark:text-[#A78BFA] mx-auto flex items-center justify-center">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div className="max-w-lg mx-auto space-y-2">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
              {availableOnly
                ? 'No certified therapists are online right now'
                : 'No verified therapists are available yet'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              StillMind lists only licensed or verified practitioners who have
              passed credential screening.{' '}
              {availableOnly
                ? 'Try showing offline practitioners or check back soon.'
                : 'Please check back soon as certified therapists come online.'}
            </p>
          </div>
          {availableOnly && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setAvailableOnly(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Show All Verified Therapists
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex md:grid md:grid-cols-2 gap-5 overflow-x-auto md:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
          {recommended.map((t) => {
            const isBusy = connectingTherapistId === t.id;
            return (
              <article
                key={t.id}
                className="snap-start shrink-0 w-[90%] md:w-auto rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 hover:border-violet-400 dark:hover:border-[#A78BFA]/45 p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors shadow-xs dark:shadow-none"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {t.fullName}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {PRACTICE_TYPE_LABELS[t.practiceType]} ·{' '}
                        {t.qualification}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 whitespace-nowrap ${
                        t.isAvailableNow
                          ? 'text-teal-700 dark:text-[#5EEAD4]'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.isAvailableNow ? 'Available now' : 'Offline'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="inline-flex items-center gap-1 text-teal-700 dark:text-[#5EEAD4] font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {t.credentialStatus === 'verified_licensed'
                          ? 'Licensed'
                          : 'Verified'}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {t.licenseNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {t.yearsExperience} yrs exp
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {t.sessionFeeInr > 0
                        ? `₹${t.sessionFeeInr}/session`
                        : 'Free / Sliding'}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-300 line-clamp-3">
                    {t.bio}
                  </p>

                  <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                    <div>
                      <span className="text-slate-500">Languages: </span>
                      <span className="text-slate-800 dark:text-slate-300">
                        {t.languages.join(', ')}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{t.region}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Focus: </span>
                      <span className="text-slate-800 dark:text-slate-300">
                        {t.specializations.slice(0, 3).join(', ')}
                      </span>
                    </div>
                    {t.matchReasons && t.matchReasons.length > 0 && (
                      <div className="text-violet-700 dark:text-[#A78BFA] font-medium">
                        Recommended: {t.matchReasons.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t.offersDiscoveryCall
                      ? '15-min discovery or full session'
                      : 'Full private session'}
                  </span>

                  <div className="flex items-center gap-2 shrink-0">
                    {t.supportsVoice && (
                      <button
                        type="button"
                        disabled={!t.isAvailableNow || isBusy}
                        onClick={() => void handleConnectTherapist(t, 'voice')}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                        <span>{isBusy ? 'Connecting...' : 'Voice Call'}</span>
                      </button>
                    )}
                    {t.supportsVideo && (
                      <button
                        type="button"
                        disabled={!t.isAvailableNow || isBusy}
                        onClick={() => void handleConnectTherapist(t, 'video')}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 disabled:cursor-not-allowed text-white dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Connecting...' : 'Video Call'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
