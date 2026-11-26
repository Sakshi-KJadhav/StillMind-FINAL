import { useEffect, useState } from 'react';
import {
  Check,
  LogIn,
  LogOut,
  RotateCcw,
  Sparkles,
  UserCircle2,
  Volume2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  COMPANION_NICKNAME_SUGGESTIONS,
  GENDER_OPTIONS,
  PSEUDONYM_SUGGESTIONS,
  REASON_OPTIONS,
  REGION_OPTIONS,
  SUPPORT_PREFERENCE_OPTIONS,
  evaluateMindset,
  type CompanionVoice,
  type PreScreeningProfile,
  type SupportPreference,
  type UserGender,
} from '../shared/preScreening';

interface AccountSectionProps {
  user: User | null;
  profile: PreScreeningProfile | null;
  onSignIn: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  onSaveProfile: (profile: PreScreeningProfile) => void;
  onRetakeCheckIn: () => void;
}

export function AccountSection({
  user,
  profile,
  onSignIn,
  onSignOut,
  onSaveProfile,
  onRetakeCheckIn,
}: AccountSectionProps) {
  const [preferredName, setPreferredName] = useState(
    profile?.preferredName && profile.preferredName !== 'Friend'
      ? profile.preferredName
      : ''
  );
  const [gender, setGender] = useState<UserGender>(
    profile?.gender ?? 'Prefer not to say'
  );
  const [companionVoice, setCompanionVoice] = useState<CompanionVoice>(
    profile?.companionVoice ?? 'female'
  );
  const [companionName, setCompanionName] = useState(
    profile?.companionName && profile.companionName !== 'StillMind'
      ? profile.companionName
      : ''
  );

  const initialIsPresetRegion = profile?.region
    ? (REGION_OPTIONS as readonly string[]).includes(profile.region)
    : true;
  const [region, setRegion] = useState<string>(
    profile?.region
      ? initialIsPresetRegion
        ? profile.region
        : 'custom'
      : REGION_OPTIONS[0]
  );
  const [customRegion, setCustomRegion] = useState(
    profile?.region && !initialIsPresetRegion ? profile.region : ''
  );
  const [primaryReason, setPrimaryReason] = useState<string>(
    profile?.primaryReason || REASON_OPTIONS[0]
  );
  const [reasonDetails, setReasonDetails] = useState(
    profile?.reasonDetails || ''
  );
  const [supportPreference, setSupportPreference] =
    useState<SupportPreference>(profile?.supportPreference || 'listen');

  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setPreferredName(
      profile?.preferredName && profile.preferredName !== 'Friend'
        ? profile.preferredName
        : ''
    );
    setGender(profile?.gender ?? 'Prefer not to say');
    setCompanionVoice(profile?.companionVoice ?? 'female');
    setCompanionName(
      profile?.companionName && profile.companionName !== 'StillMind'
        ? profile.companionName
        : ''
    );
    const isPreset = profile?.region
      ? (REGION_OPTIONS as readonly string[]).includes(profile.region)
      : true;
    setRegion(
      profile?.region
        ? isPreset
          ? profile.region
          : 'custom'
        : REGION_OPTIONS[0]
    );
    setCustomRegion(profile?.region && !isPreset ? profile.region : '');
    setPrimaryReason(profile?.primaryReason || REASON_OPTIONS[0]);
    setReasonDetails(profile?.reasonDetails || '');
    setSupportPreference(profile?.supportPreference || 'listen');
  }, [profile]);

  const handleSuggestPseudonym = () => {
    const others = PSEUDONYM_SUGGESTIONS.filter(
      (s) => s.toLowerCase() !== preferredName.trim().toLowerCase()
    );
    const next = others[Math.floor(Math.random() * others.length)] || 'Noor';
    setPreferredName(next);
    setValidationError(null);
    setSavedNotice(false);
  };

  const handleSuggestCompanionNickname = () => {
    const pool = COMPANION_NICKNAME_SUGGESTIONS[companionVoice];
    const others = pool.filter(
      (s) => s.toLowerCase() !== companionName.trim().toLowerCase()
    );
    const next = others[Math.floor(Math.random() * others.length)] || pool[0];
    setCompanionName(next);
    setSavedNotice(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!preferredName.trim()) {
      setValidationError('Please enter a pseudonym or alias for your profile.');
      return;
    }
    if (region === 'custom' && !customRegion.trim()) {
      setValidationError('Please enter your city or region, or select one.');
      return;
    }

    const scores = profile?.mindsetScores ?? [1, 1, 1, 1];
    const mindset = evaluateMindset(scores);

    const updated: PreScreeningProfile = {
      preferredName: preferredName.trim(),
      gender,
      companionVoice,
      companionName: companionName.trim() || 'StillMind',
      region:
        region === 'custom'
          ? customRegion.trim() || 'Outside listed regions'
          : region,
      primaryReason,
      reasonDetails: reasonDetails.trim(),
      mindsetScores: scores,
      mindsetLabel: profile?.mindsetLabel || mindset.label,
      mindsetTotal: profile?.mindsetTotal ?? mindset.total,
      supportPreference,
      completedAt: profile?.completedAt || new Date().toISOString(),
    };

    setValidationError(null);
    onSaveProfile(updated);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="w-full max-w-3xl mx-auto py-4 sm:py-6 px-2 sm:px-4">
      <div className="mb-8">
        <h1 className="font-display text-2xl sm:text-3xl font-medium text-slate-100 tracking-tight text-balance">
          Account &amp; Profile
        </h1>
        <p className="text-sm text-slate-400 mt-1.5">
          Manage your sign-in account, pseudonymous identity, and AI companion
          preferences.
        </p>
      </div>

      {/* Section 1: Google Account Sync */}
      <section className="pb-7 mb-7 border-b border-slate-800/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#151D31] border border-slate-800 flex items-center justify-center shrink-0 text-[#A78BFA]">
              <UserCircle2 className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100">
                {user ? 'Google Account Connected' : 'Guest Mode (Local Only)'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {user
                  ? user.email || 'Signed in for cross-session memory sync'
                  : 'Sign in with Google to back up chat sync and session memories privately.'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Your companion still addresses you strictly by your chosen
                pseudonym below.
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-700/80 bg-[#121827] hover:bg-slate-800/80 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </section>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Section 2: Pseudonymous Profile Info */}
        <section className="space-y-5 pb-7 border-b border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Private Profile Info
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Keep your display name pseudonymous for privacy.
              </p>
            </div>
            <button
              type="button"
              onClick={onRetakeCheckIn}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-800 bg-[#121827] hover:border-slate-700 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#5EEAD4]" />
              <span>Retake Mindset Check-In</span>
            </button>
          </div>

          {profile && (
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
              <span>Current mindset snapshot:</span>
              <span className="font-medium text-[#5EEAD4]">
                {profile.mindsetLabel}
              </span>
            </div>
          )}

          {/* Pseudonym */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="account-pseudonym"
                className="block text-xs font-medium text-slate-300"
              >
                Pseudonym / Alias
              </label>
              <button
                type="button"
                onClick={handleSuggestPseudonym}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5EEAD4] hover:text-[#99F6E4] transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Suggest alias</span>
              </button>
            </div>
            <input
              id="account-pseudonym"
              type="text"
              maxLength={60}
              value={preferredName}
              onChange={(e) => {
                setPreferredName(e.target.value);
                setValidationError(null);
                setSavedNotice(false);
              }}
              placeholder="e.g., Noor, Sukun, Rahi"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#111726] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]"
            />
          </div>

          {/* Gender */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Gender
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {GENDER_OPTIONS.map((opt) => {
                const active = gender === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setGender(opt);
                      setSavedNotice(false);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-center text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                        : 'bg-[#111726] border-slate-800/90 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Region */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Region
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {REGION_OPTIONS.map((opt) => {
                const active = region === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setRegion(opt);
                      setValidationError(null);
                      setSavedNotice(false);
                    }}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                        : 'bg-[#111726] border-slate-800/90 text-slate-300 hover:border-slate-700'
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
                  setSavedNotice(false);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                  region === 'custom'
                    ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                    : 'bg-[#111726] border-slate-800/90 text-slate-300 hover:border-slate-700'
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
                  setValidationError(null);
                  setSavedNotice(false);
                }}
                placeholder="Enter your city, state, or country"
                className="mt-2.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#111726] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]"
              />
            )}
          </div>

          {/* Primary Reason */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Current focus / reason for visiting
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
                      setSavedNotice(false);
                    }}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium leading-snug transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#5EEAD4]/12 border-[#5EEAD4]/60 text-slate-100'
                        : 'bg-[#111726] border-slate-800/90 text-slate-300 hover:border-slate-700'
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
              htmlFor="account-reason-details"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Personal context note (optional)
            </label>
            <textarea
              id="account-reason-details"
              rows={2}
              maxLength={240}
              value={reasonDetails}
              onChange={(e) => {
                setReasonDetails(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="Anything you want your companion to keep in mind..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#111726] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA] resize-none"
            />
          </div>
        </section>

        {/* Section 3: AI Companion Voice, Nickname & Support Style */}
        <section className="space-y-5 pb-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              AI Companion Preferences
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize the voice, nickname, and pacing used in calls and chats.
            </p>
          </div>

          <div>
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-2">
              <Volume2 className="w-3.5 h-3.5 text-[#5EEAD4]" />
              <span>Voice Selection</span>
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setCompanionVoice('female');
                  setSavedNotice(false);
                }}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  companionVoice === 'female'
                    ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                    : 'bg-[#111726] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">Female Voice</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Warm, gentle &amp; calm
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompanionVoice('male');
                  setSavedNotice(false);
                }}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  companionVoice === 'male'
                    ? 'bg-[#A78BFA]/15 border-[#A78BFA]/70 text-slate-100'
                    : 'bg-[#111726] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">Male Voice</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Grounded, steady &amp; friendly
                </div>
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="account-companion-name"
                className="block text-xs font-medium text-slate-300"
              >
                Companion Nickname
              </label>
              <button
                type="button"
                onClick={handleSuggestCompanionNickname}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5EEAD4] hover:text-[#99F6E4] transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Suggest nickname</span>
              </button>
            </div>
            <input
              id="account-companion-name"
              type="text"
              maxLength={40}
              value={companionName}
              onChange={(e) => {
                setCompanionName(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="Leave blank for StillMind, or enter e.g. Asha / Kabir"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#111726] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Support Style
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {SUPPORT_PREFERENCE_OPTIONS.map((opt) => {
                const active = supportPreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSupportPreference(opt.id);
                      setSavedNotice(false);
                    }}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#5EEAD4]/12 border-[#5EEAD4]/60'
                        : 'bg-[#111726] border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {validationError && (
          <p role="alert" className="text-xs text-rose-300">
            {validationError}
          </p>
        )}

        <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
          <p className="text-[11px] text-slate-500">
            StillMind is an AI companion, not a replacement for a licensed human
            therapist.
          </p>
          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5EEAD4]">
                <Check className="w-4 h-4" />
                <span>Saved</span>
              </span>
            )}
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-[0.99] text-[#0B0F19] font-semibold text-sm transition-all cursor-pointer whitespace-nowrap"
            >
              Save Profile
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
