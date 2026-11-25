import { useEffect, useState } from 'react';
import { ArrowLeft, HeartHandshake, ShieldCheck, X } from 'lucide-react';
import {
  MINDSET_QUESTIONS,
  REASON_OPTIONS,
  REGION_OPTIONS,
  SUPPORT_PREFERENCE_OPTIONS,
  evaluateMindset,
  type PreScreeningProfile,
  type SupportPreference,
} from '../shared/preScreening';

interface OnboardingModalProps {
  open: boolean;
  initialProfile: PreScreeningProfile | null;
  allowClose: boolean;
  onComplete: (profile: PreScreeningProfile) => void;
  onTriggerEmergency: () => void;
  onClose?: () => void;
}

type Step = 1 | 2 | 3 | 4;

export function OnboardingModal({
  open,
  initialProfile,
  allowClose,
  onComplete,
  onTriggerEmergency,
  onClose,
}: OnboardingModalProps) {
  const [step, setStep] = useState<Step>(1);
  const [preferredName, setPreferredName] = useState('');
  const [region, setRegion] = useState<string>(REGION_OPTIONS[0]);
  const [customRegion, setCustomRegion] = useState('');
  const [primaryReason, setPrimaryReason] = useState<string>(REASON_OPTIONS[0]);
  const [reasonDetails, setReasonDetails] = useState('');
  const [mindsetScores, setMindsetScores] = useState<[number, number, number, number]>([
    1, 1, 1, 1,
  ]);
  const [supportPreference, setSupportPreference] =
    useState<SupportPreference>('listen');
  const [needsUrgentSafetyHelp, setNeedsUrgentSafetyHelp] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    setNeedsUrgentSafetyHelp(false);
    if (initialProfile) {
      setPreferredName(
        initialProfile.preferredName === 'Friend' ? '' : initialProfile.preferredName
      );
      const isPresetRegion = (REGION_OPTIONS as readonly string[]).includes(
        initialProfile.region
      );
      if (isPresetRegion) {
        setRegion(initialProfile.region);
        setCustomRegion('');
      } else {
        setRegion('custom');
        setCustomRegion(initialProfile.region);
      }
      setPrimaryReason(initialProfile.primaryReason || REASON_OPTIONS[0]);
      setReasonDetails(initialProfile.reasonDetails || '');
      setMindsetScores(initialProfile.mindsetScores || [1, 1, 1, 1]);
      setSupportPreference(initialProfile.supportPreference || 'listen');
      setStep(allowClose ? 2 : 1);
    } else {
      setStep(1);
    }
  }, [open, initialProfile, allowClose]);

  if (!open) return null;

  const resolvedRegion =
    region === 'custom' ? customRegion.trim() || 'Outside listed regions' : region;

  const mindsetResult = evaluateMindset(mindsetScores);

  const handleScoreChange = (questionIndex: number, score: number) => {
    setMindsetScores((prev) => {
      const next: [number, number, number, number] = [...prev];
      next[questionIndex] = score;
      return next;
    });
  };

  const handleContinueFromStep2 = () => {
    if (!preferredName.trim()) {
      setValidationError('Please enter a first name or nickname you are comfortable with.');
      return;
    }
    if (region === 'custom' && !customRegion.trim()) {
      setValidationError('Please enter your city or region, or select one above.');
      return;
    }
    if (primaryReason === 'Something else' && !reasonDetails.trim()) {
      setValidationError('Please briefly share what brings you here today.');
      return;
    }
    setValidationError(null);
    setStep(3);
  };

  const handleContinueFromStep3 = () => {
    if (needsUrgentSafetyHelp) {
      onTriggerEmergency();
      return;
    }
    setStep(4);
  };

  const handleFinish = () => {
    const profile: PreScreeningProfile = {
      preferredName: preferredName.trim() || 'Friend',
      region: resolvedRegion,
      primaryReason,
      reasonDetails: reasonDetails.trim(),
      mindsetScores,
      mindsetLabel: mindsetResult.label,
      mindsetTotal: mindsetResult.total,
      supportPreference,
      completedAt: new Date().toISOString(),
    };
    onComplete(profile);
  };

  const stepLabel =
    step === 1
      ? 'Step 1 of 3 · Introduction & Boundaries'
      : step === 2
        ? 'Step 2 of 3 · About You'
        : step === 3
          ? 'Step 3 of 3 · Mindset Check-In'
          : 'Check-In Complete';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060911]/88 backdrop-blur-md overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-xl my-auto rounded-2xl bg-[#121827] border border-slate-800/90 p-6 sm:p-8 shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Top Row: Step Metadata & Optional Close */}
        <div className="flex items-center justify-between gap-4 mb-5">
          <div className="text-xs text-slate-400 font-medium">
            <span>{stepLabel}</span>
          </div>
          {allowClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close check-in"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Step 1: Website Intro & Clear Boundary */}
        {step === 1 && (
          <div>
            <div className="flex items-center justify-center w-11 h-11 rounded-full bg-[#A78BFA]/12 text-[#A78BFA] mb-5">
              <ShieldCheck className="w-5 h-5" />
            </div>

            <h1
              id="onboarding-title"
              className="font-display text-2xl sm:text-[28px] font-medium text-slate-100 tracking-tight mb-3 text-balance"
            >
              Meet StillMind — a calm voice space whenever you need to talk
            </h1>

            <p className="text-[15px] leading-relaxed text-slate-300 mb-5">
              StillMind is an interactive AI voice companion built to feel like a
              gentle, judgment-free phone call in conversational Hinglish or
              English—morning, afternoon, or late at night.
            </p>

            <div className="rounded-xl bg-[#0D1322] border border-slate-800/90 p-4 sm:p-5 mb-5">
              <h2 className="text-sm font-semibold text-slate-100 mb-1.5">
                We are not replacing a human therapist
              </h2>
              <p className="text-xs sm:text-[13px] leading-relaxed text-slate-300">
                StillMind is an AI emotional support companion—not a licensed
                therapist, psychologist, or doctor. It cannot diagnose medical
                or mental health conditions, prescribe medication, or replace
                professional human therapy. In an emergency or crisis, please
                contact a qualified helpline right away.
              </p>
            </div>

            <div className="text-xs leading-relaxed text-slate-400 border-t border-slate-800/80 pt-4 mb-6 space-y-1">
              <p>
                Next, a quick 1-minute check-in asks your name, region, reason
                for calling, and current mindset so StillMind can support you
                thoughtfully.
              </p>
              <p>
                Live voice audio streams in real time without saving raw audio
                recordings.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-[0.99] text-[#0B0F19] font-semibold text-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]"
            >
              I Understand &amp; Continue
            </button>
          </div>
        )}

        {/* Step 2: Name, Region, Particular Reason */}
        {step === 2 && (
          <div>
            <h1
              id="onboarding-title"
              className="font-display text-2xl font-medium text-slate-100 tracking-tight mb-2 text-balance"
            >
              Tell StillMind a little about you
            </h1>
            <p className="text-sm text-slate-400 mb-6">
              This helps tailor the conversation to your comfort, language tone,
              and reason for reaching out today.
            </p>

            <div className="space-y-5">
              {/* Name */}
              <div>
                <label
                  htmlFor="prescreen-name"
                  className="block text-xs font-medium text-slate-300 mb-2"
                >
                  What name or nickname should StillMind call you?
                </label>
                <input
                  id="prescreen-name"
                  type="text"
                  maxLength={60}
                  value={preferredName}
                  onChange={(e) => {
                    setPreferredName(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="e.g., Aarav, Priya, or a nickname"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0D1322] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]"
                />
              </div>

              {/* Region */}
              <div>
                <span className="block text-xs font-medium text-slate-300 mb-2">
                  Which region are you joining from?
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {REGION_OPTIONS.map((opt) => {
                    const active = region === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setRegion(opt);
                          setValidationError(null);
                        }}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                            : 'bg-[#0D1322] border-slate-800/90 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setRegion('custom');
                      setValidationError(null);
                    }}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer sm:col-span-2 ${
                      region === 'custom'
                        ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                        : 'bg-[#0D1322] border-slate-800/90 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Other city / region
                  </button>
                </div>

                {region === 'custom' && (
                  <input
                    type="text"
                    maxLength={80}
                    value={customRegion}
                    onChange={(e) => {
                      setCustomRegion(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="Enter your city, state, or country"
                    className="mt-2.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0D1322] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]"
                  />
                )}
              </div>

              {/* Particular Reason */}
              <div>
                <span className="block text-xs font-medium text-slate-300 mb-2">
                  Particular reason for using StillMind today
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[...REASON_OPTIONS, 'Something else'].map((opt) => {
                    const active = primaryReason === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setPrimaryReason(opt);
                          setValidationError(null);
                        }}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium leading-snug transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#5EEAD4]/12 border-[#5EEAD4]/60 text-slate-100'
                            : 'bg-[#0D1322] border-slate-800/90 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="prescreen-details"
                  className="block text-xs font-medium text-slate-400 mb-1.5"
                >
                  Anything specific on your mind right now?{' '}
                  <span className="text-slate-500">
                    ({primaryReason === 'Something else' ? 'Required' : 'Optional'})
                  </span>
                </label>
                <textarea
                  id="prescreen-details"
                  rows={2}
                  maxLength={240}
                  value={reasonDetails}
                  onChange={(e) => {
                    setReasonDetails(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="e.g., Upcoming job interview, feeling disconnected lately, or hard to unwind..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D1322] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA] resize-none"
                />
              </div>
            </div>

            {validationError && (
              <p role="alert" className="mt-4 text-xs text-rose-300">
                {validationError}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 mt-6 pt-5 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => {
                  setValidationError(null);
                  setStep(1);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={handleContinueFromStep2}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer"
              >
                Next: Mindset Check-In
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Mindset Pre-Screening Test */}
        {step === 3 && (
          <div>
            <h1
              id="onboarding-title"
              className="font-display text-2xl font-medium text-slate-100 tracking-tight mb-2 text-balance"
            >
              Quick mindset check-in
            </h1>
            <p className="text-sm text-slate-400 mb-6">
              Answer honestly so StillMind knows how gentle and paced to be. This
              is a reflective check-in, not a medical screening.
            </p>

            <div className="space-y-5">
              {MINDSET_QUESTIONS.map((q, qIdx) => (
                <div
                  key={q.id}
                  className="pb-4 border-b border-slate-800/70 last:border-b-0"
                >
                  <p className="text-sm font-medium text-slate-200 mb-2.5">
                    {qIdx + 1}. {q.prompt}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {q.options.map((optLabel, scoreIdx) => {
                      const active = mindsetScores[qIdx] === scoreIdx;
                      return (
                        <button
                          key={optLabel}
                          type="button"
                          onClick={() => handleScoreChange(qIdx, scoreIdx)}
                          className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-center text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#A78BFA]/18 border-[#A78BFA]/75 text-slate-100'
                              : 'bg-[#0D1322] border-slate-800/90 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          {optLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Support Style */}
              <div className="pt-1">
                <p className="text-sm font-medium text-slate-200 mb-2.5">
                  How would you like StillMind to respond today?
                </p>
                <div className="space-y-2">
                  {SUPPORT_PREFERENCE_OPTIONS.map((opt) => {
                    const active = supportPreference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSupportPreference(opt.id)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#5EEAD4]/12 border-[#5EEAD4]/60'
                            : 'bg-[#0D1322] border-slate-800/90 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-100">
                          {opt.label}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {opt.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Safety Check */}
              <div className="rounded-xl bg-[#0D1322] border border-slate-800/90 p-4">
                <p className="text-xs font-medium text-slate-200 mb-2.5">
                  Are you feeling safe with yourself right now?
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNeedsUrgentSafetyHelp(false)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      !needsUrgentSafetyHelp
                        ? 'bg-[#5EEAD4]/15 border-[#5EEAD4]/60 text-slate-100'
                        : 'bg-[#121827] border-slate-800 text-slate-300'
                    }`}
                  >
                    Yes, I feel safe
                  </button>
                  <button
                    type="button"
                    onClick={() => setNeedsUrgentSafetyHelp(true)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      needsUrgentSafetyHelp
                        ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                        : 'bg-[#121827] border-slate-800 text-slate-300 hover:border-rose-500/40'
                    }`}
                  >
                    I need urgent crisis support
                  </button>
                </div>
                {needsUrgentSafetyHelp && (
                  <p className="text-xs text-rose-200 mt-2.5 leading-relaxed">
                    Your safety matters most. Tap below to view immediate,
                    confidential Indian crisis helplines.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 mt-6 pt-5 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={handleContinueFromStep3}
                className={`min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors cursor-pointer ${
                  needsUrgentSafetyHelp
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19]'
                }`}
              >
                {needsUrgentSafetyHelp
                  ? 'View Crisis Helplines'
                  : 'See Mindset Snapshot'}
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Pre-Screening Mindset Snapshot */}
        {step === 4 && (
          <div>
            <div className="flex items-center justify-center w-11 h-11 rounded-full bg-[#5EEAD4]/12 text-[#5EEAD4] mb-5">
              <HeartHandshake className="w-5 h-5" />
            </div>

            <div className="text-xs text-slate-400 mb-1.5">
              <span>{preferredName.trim() || 'Friend'}</span>
              <span aria-hidden="true" className="mx-2">
                ·
              </span>
              <span>{resolvedRegion}</span>
            </div>

            <h1
              id="onboarding-title"
              className="font-display text-2xl font-medium text-slate-100 tracking-tight mb-3 text-balance"
            >
              {mindsetResult.label}
            </h1>

            <p className="text-[15px] leading-relaxed text-slate-300 mb-5">
              {mindsetResult.guidance}
            </p>

            <div className="rounded-xl bg-[#0D1322] border border-slate-800/90 p-4 mb-6 space-y-2 text-xs text-slate-300">
              <div>
                <span className="text-slate-400">Focus for today: </span>
                <span className="text-slate-100 font-medium">{primaryReason}</span>
              </div>
              {reasonDetails.trim() && (
                <div>
                  <span className="text-slate-400">Your note: </span>
                  <span className="text-slate-200">{reasonDetails.trim()}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-800/80 text-slate-400">
                Reminder: StillMind is an AI companion here to listen alongside
                you, not a replacement for a licensed human therapist.
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
              >
                Adjust Answers
              </button>

              <button
                type="button"
                onClick={handleFinish}
                className="flex-1 min-h-[46px] px-6 py-3 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-[0.99] text-[#0B0F19] font-semibold text-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]"
              >
                Enter StillMind
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
