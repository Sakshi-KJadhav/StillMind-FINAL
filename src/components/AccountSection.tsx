import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Lock,
  LogIn,
  LogOut,
  MailCheck,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCircle2,
  Volume2,
} from 'lucide-react';
import type { AppAuthUser, OtpRequestResult } from '../context/AuthContext';
import { ReflectionsMemorySection } from './ReflectionsMemorySection';
import { UpiQrCard } from './UpiQrCard';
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
import {
  isValidUpiId,
  normalizeUpiId,
  STILLMIND_PLATFORM_FEE_PERCENT,
  type PlatformPaymentSettings,
} from '../shared/therapists';

export type AccountSectionTab = 'profile' | 'memory' | 'platform';

interface AccountSectionProps {
  user: AppAuthUser | null;
  profile: PreScreeningProfile | null;
  activeSection: AccountSectionTab;
  onChangeSection: (section: AccountSectionTab) => void;
  getIdToken: () => Promise<string | null>;
  memoryRefreshKey: number;
  onSignIn: () => Promise<AppAuthUser | null>;
  onOpenEmailAuth: (tab: 'signin' | 'signup') => void;
  onRequestPasswordOtp: () => Promise<OtpRequestResult>;
  onVerifySetPassword: (params: {
    otp: string;
    newPassword: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveProfile: (profile: PreScreeningProfile) => void;
  onRetakeCheckIn: () => void;
  authError?: string | null;
}

export function AccountSection({
  user,
  profile,
  activeSection,
  onChangeSection,
  getIdToken,
  memoryRefreshKey,
  onSignIn,
  onOpenEmailAuth,
  onRequestPasswordOtp,
  onVerifySetPassword,
  onSignOut,
  onSaveProfile,
  onRetakeCheckIn,
  authError = null,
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

  const [passwordPanelOpen, setPasswordPanelOpen] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpDelivery, setOtpDelivery] = useState<'email' | 'preview' | null>(
    null
  );
  const [otpDeliveryWarning, setOtpDeliveryWarning] = useState<string | null>(
    null
  );
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  const [platformSettings, setPlatformSettings] =
    useState<PlatformPaymentSettings | null>(null);
  const [platformCanEdit, setPlatformCanEdit] = useState(false);
  const [platformLoading, setPlatformLoading] = useState(false);
  const [platformSaving, setPlatformSaving] = useState(false);
  const [platformError, setPlatformError] = useState<string | null>(null);
  const [platformSaved, setPlatformSaved] = useState(false);
  const [platformUpiId, setPlatformUpiId] = useState('');
  const [platformAccountHolder, setPlatformAccountHolder] = useState('');
  const [platformBusinessName, setPlatformBusinessName] = useState('');
  const [platformBankHint, setPlatformBankHint] = useState('');
  const [platformNotes, setPlatformNotes] = useState('');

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

  useEffect(() => {
    if (activeSection !== 'platform') return;
    let active = true;
    setPlatformLoading(true);
    setPlatformError(null);
    const loadPlatform = async () => {
      try {
        const token = user ? await getIdToken() : null;
        const headers: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch('/api/platform-payment-settings', {
          credentials: 'include',
          headers,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not load StillMind platform payment account.');
        }
        if (!active) return;
        const settings = data.settings as PlatformPaymentSettings;
        setPlatformSettings(settings);
        setPlatformCanEdit(Boolean(data.canEdit));
        setPlatformUpiId(settings.upiId || '');
        setPlatformAccountHolder(settings.accountHolderName || '');
        setPlatformBusinessName(settings.businessName || '');
        setPlatformBankHint(settings.bankAccountHint || '');
        setPlatformNotes(settings.notes || '');
      } catch (err: unknown) {
        if (active) {
          setPlatformError(
            err instanceof Error
              ? err.message
              : 'Unable to load StillMind platform payment settings.'
          );
        }
      } finally {
        if (active) {
          setPlatformLoading(false);
        }
      }
    };
    void loadPlatform();
    return () => {
      active = false;
    };
  }, [activeSection, user, getIdToken]);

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
    if (!user) return;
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
      reflectionShareConsent: profile?.reflectionShareConsent,
      completedAt: profile?.completedAt || new Date().toISOString(),
    };

    setValidationError(null);
    onSaveProfile(updated);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="w-full max-w-3xl mx-auto py-4 sm:py-6 px-2 sm:px-4">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Account
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Manage your profile, security, and saved post-call reflections &amp;
            long-term memory.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Account sections"
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#111726]/95 border border-slate-200 dark:border-slate-800/90 shrink-0 self-start sm:self-auto overflow-x-auto snap-x no-scrollbar max-w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'profile'}
            onClick={() => onChangeSection('profile')}
            className={`min-h-[38px] snap-start inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'profile'
                ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <UserCircle2 className="w-3.5 h-3.5" />
            <span>Profile &amp; Security</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'memory'}
            onClick={() => onChangeSection('memory')}
            className={`min-h-[38px] snap-start inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'memory'
                ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#0B0F19] font-semibold shadow-sm'
                : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Reflections &amp; Memory</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'platform'}
            onClick={() => onChangeSection('platform')}
            className={`min-h-[38px] snap-start inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'platform'
                ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>Platform Account ({STILLMIND_PLATFORM_FEE_PERCENT}%)</span>
          </button>
        </div>
      </div>

      {activeSection === 'memory' ? (
        <ReflectionsMemorySection
          user={user}
          getIdToken={getIdToken}
          refreshKey={memoryRefreshKey}
          onSignIn={onSignIn}
          onOpenEmailAuth={onOpenEmailAuth}
          authError={authError}
        />
      ) : activeSection === 'platform' ? (
        <div className="space-y-6">
          <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-5 sm:p-6 space-y-5 shadow-xs dark:shadow-none">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800/80">
              <div>
                <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <Landmark className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
                  <span>StillMind Platform Payment Account</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Configure StillMind’s receiving UPI ID &amp; payout account details for the{' '}
                  <strong>{STILLMIND_PLATFORM_FEE_PERCENT}% platform share</strong> (85% goes to therapists).
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-violet-50 dark:bg-[#A78BFA]/15 border border-violet-200 dark:border-[#A78BFA]/30 font-mono text-xs font-semibold text-violet-800 dark:text-[#DDD6FE] self-start sm:self-auto shrink-0">
                15% StillMind / 85% Therapist
              </span>
            </div>

            {platformLoading ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 py-4 text-center">
                Loading StillMind platform payment settings...
              </p>
            ) : (
              <>
                {platformError && (
                  <p
                    role="alert"
                    className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                  >
                    {platformError}
                  </p>
                )}

                <UpiQrCard
                  compact
                  upiId={platformUpiId || platformSettings?.upiId || ''}
                  payeeName={
                    platformAccountHolder ||
                    platformSettings?.accountHolderName ||
                    'StillMind Care Platform'
                  }
                  transactionNote="StillMind Platform Share (15%)"
                  title="StillMind Platform Receiving UPI QR"
                  subtitle="Used as the platform account reference for StillMind’s 15% session share. Can be updated anytime without breaking existing calls."
                />

                {!platformCanEdit ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1322] p-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                      <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>Read-Only View (Platform Admin Required to Edit)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Business Name:</span>{' '}
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {platformSettings?.businessName || 'StillMind Care Platform'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Platform UPI ID:</span>{' '}
                        <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {platformSettings?.upiId || 'stillmind.platform@upi'}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      Sign in with the verified StillMind platform administrator account to edit StillMind’s payout UPI ID, bank hint, or settlement notes.
                    </p>
                    {!user && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenEmailAuth('signin')}
                          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold cursor-pointer"
                        >
                          Sign In as Admin
                        </button>
                        <button
                          type="button"
                          onClick={onSignIn}
                          className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141C2F] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          Continue with Google
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setPlatformError(null);
                      setPlatformSaved(false);
                      const normalized = normalizeUpiId(platformUpiId);
                      if (!isValidUpiId(normalized)) {
                        setPlatformError(
                          'Please enter a valid StillMind UPI ID (e.g., stillmind.platform@upi).'
                        );
                        return;
                      }
                      if (!platformAccountHolder.trim()) {
                        setPlatformError('Please enter the account holder / payee name.');
                        return;
                      }
                      setPlatformSaving(true);
                      try {
                        const token = user ? await getIdToken() : null;
                        const headers: Record<string, string> = {
                          'Content-Type': 'application/json',
                          'X-Requested-With': 'XMLHttpRequest',
                        };
                        if (token) {
                          headers.Authorization = `Bearer ${token}`;
                        }
                        const res = await fetch('/api/platform-payment-settings', {
                          method: 'PUT',
                          credentials: 'include',
                          headers,
                          body: JSON.stringify({
                            upiId: normalized,
                            accountHolderName: platformAccountHolder.trim(),
                            businessName:
                              platformBusinessName.trim() || 'StillMind Care Platform',
                            bankAccountHint: platformBankHint.trim(),
                            notes: platformNotes.trim(),
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                          throw new Error(
                            data.error || 'Could not update StillMind payment account.'
                          );
                        }
                        if (data.settings) {
                          const updated = data.settings as PlatformPaymentSettings;
                          setPlatformSettings(updated);
                          setPlatformUpiId(updated.upiId);
                          setPlatformAccountHolder(updated.accountHolderName);
                          setPlatformBusinessName(updated.businessName);
                          setPlatformBankHint(updated.bankAccountHint);
                          setPlatformNotes(updated.notes);
                        }
                        setPlatformSaved(true);
                        window.setTimeout(() => setPlatformSaved(false), 3500);
                      } catch (err: unknown) {
                        setPlatformError(
                          err instanceof Error
                            ? err.message
                            : 'Failed to save platform payment details.'
                        );
                      } finally {
                        setPlatformSaving(false);
                      }
                    }}
                    className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800/80"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="platform-upi-id"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          StillMind Platform UPI ID *
                        </label>
                        <input
                          id="platform-upi-id"
                          type="text"
                          required
                          maxLength={100}
                          value={platformUpiId}
                          onChange={(e) => {
                            setPlatformUpiId(e.target.value);
                            setPlatformError(null);
                            setPlatformSaved(false);
                          }}
                          placeholder="e.g., stillmind.team@okicici"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="platform-account-holder"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Payee / Account Holder Name *
                        </label>
                        <input
                          id="platform-account-holder"
                          type="text"
                          required
                          maxLength={80}
                          value={platformAccountHolder}
                          onChange={(e) => {
                            setPlatformAccountHolder(e.target.value);
                            setPlatformError(null);
                            setPlatformSaved(false);
                          }}
                          placeholder="StillMind Care Platform"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="platform-business-name"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Business / Ledger Display Name
                        </label>
                        <input
                          id="platform-business-name"
                          type="text"
                          maxLength={80}
                          value={platformBusinessName}
                          onChange={(e) => {
                            setPlatformBusinessName(e.target.value);
                            setPlatformSaved(false);
                          }}
                          placeholder="StillMind Wellness Tech"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="platform-bank-hint"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Settlement Bank / Account Hint (optional)
                        </label>
                        <input
                          id="platform-bank-hint"
                          type="text"
                          maxLength={120}
                          value={platformBankHint}
                          onChange={(e) => {
                            setPlatformBankHint(e.target.value);
                            setPlatformSaved(false);
                          }}
                          placeholder="e.g., HDFC Current •••• 4821 (IFSC HDFC0000123)"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="platform-notes"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Settlement &amp; Fee Notes (optional)
                      </label>
                      <textarea
                        id="platform-notes"
                        rows={2}
                        maxLength={300}
                        value={platformNotes}
                        onChange={(e) => {
                          setPlatformNotes(e.target.value);
                          setPlatformSaved(false);
                        }}
                        placeholder="Notes for platform fee reconciliation or payout schedule..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {platformSettings?.updatedAt
                          ? `Last saved: ${new Date(platformSettings.updatedAt).toLocaleString()}`
                          : 'Using default platform settings'}
                      </div>
                      <div className="flex items-center gap-3">
                        {platformSaved && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                            <Check className="w-4 h-4" />
                            <span>Platform Account Saved</span>
                          </span>
                        )}
                        <button
                          type="submit"
                          disabled={platformSaving}
                          className="min-h-[42px] px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          {platformSaving
                            ? 'Saving...'
                            : 'Save Platform Account Details'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Section 1: Account Sync, Password & OTP Verification */}
          <section className="pb-7 mb-7 border-b border-slate-200 dark:border-slate-800/80 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-full bg-violet-50 border border-violet-200 text-violet-700 dark:bg-[#151D31] dark:border-slate-800 dark:text-[#A78BFA] flex items-center justify-center shrink-0">
                  <UserCircle2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {user
                        ? user.provider === 'password'
                          ? 'Password & OTP Account Connected'
                          : 'Google Account Connected'
                        : 'Login Required for Account & User Data'}
                    </h2>
                    {user?.emailVerified && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Verified</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {user
                      ? user.email || 'Signed in for cross-session memory sync'
                      : 'To see your chats, profile details, or saved reflections, please log in first. Nothing personal is exposed without authentication.'}
                  </p>
                  {user && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Your companion still addresses you strictly by your chosen
                      pseudonym below.
                    </p>
                  )}
                </div>
              </div>

              {user ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-slate-800/80 text-xs font-medium dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenEmailAuth('signin')}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Login with Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEmailAuth('signup')}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-slate-800/80 text-xs font-medium dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Create Account (OTP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-slate-800/80 text-xs font-medium dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                    <span>Google</span>
                  </button>
                </div>
              )}
            </div>

            {!user && authError && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
              >
                {authError}
              </p>
            )}

            {/* Password Set & OTP Verification Management for Signed-In Accounts */}
            {user && (
              <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4 shadow-xs dark:shadow-none">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Password &amp; OTP Verification
                      </h3>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      {user.hasPassword
                        ? 'A StillMind password is set for your email. Verify a 6-digit OTP to update it anytime.'
                        : 'No password set yet. Verify a 6-digit OTP to set a password so you can also sign in with email & password.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPasswordPanelOpen((v) => !v);
                      setPasswordError(null);
                      setPasswordSuccess(false);
                    }}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:border-violet-400 text-slate-800 dark:border-slate-700/80 dark:bg-[#141C2F] dark:hover:border-[#A78BFA]/60 text-xs font-medium dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
                    <span>
                      {passwordPanelOpen
                        ? 'Close'
                        : user.hasPassword
                          ? 'Change Password'
                          : 'Set Password'}
                    </span>
                  </button>
                </div>

                {passwordSuccess && (
                  <div className="flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      OTP verified and password saved. You can now sign in with
                      your email and password anytime.
                    </span>
                  </div>
                )}

                {passwordPanelOpen && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        Step 1: Send a 6-digit OTP to{' '}
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {user.email}
                        </span>
                      </p>
                      <button
                        type="button"
                        disabled={passwordBusy}
                        onClick={async () => {
                          setPasswordBusy(true);
                          setPasswordError(null);
                          setPasswordSuccess(false);
                          try {
                            const res = await onRequestPasswordOtp();
                            setOtpSent(true);
                            setOtpDelivery(res.delivery);
                            setOtpDeliveryWarning(res.deliveryWarning ?? null);
                            setOtpPreview(res.previewOtp ?? null);
                          } catch (err: unknown) {
                            setPasswordError(
                              err instanceof Error
                                ? err.message
                                : 'Failed to send verification OTP.'
                            );
                          } finally {
                            setPasswordBusy(false);
                          }
                        }}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-xs font-semibold text-teal-800 dark:bg-[#5EEAD4]/15 dark:hover:bg-[#5EEAD4]/25 dark:border-[#5EEAD4]/40 dark:text-[#99F6E4] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <MailCheck className="w-3.5 h-3.5" />
                        <span>
                          {passwordBusy
                            ? 'Sending...'
                            : otpSent
                              ? 'Resend 6-Digit OTP'
                              : 'Send 6-Digit OTP'}
                        </span>
                      </button>
                    </div>

                    {otpSent && (
                      <div className="space-y-3.5">
                        <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300 space-y-2">
                          <div>
                            {otpDelivery === 'email'
                              ? `We emailed a 6-digit verification code to ${user.email}.`
                              : otpDeliveryWarning
                                ? otpDeliveryWarning
                                : "Email delivery isn't configured yet, so no email was sent to your inbox. Use this on-screen code to verify:"}
                          </div>
                          {otpPreview && (
                            <div className="flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800 px-3 py-2">
                              <span className="font-mono text-sm font-bold text-teal-700 dark:text-[#5EEAD4] tracking-[0.25em]">
                                {otpPreview}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setOtpCode(otpPreview);
                                  setPasswordError(null);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-600 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#7CF2DF] dark:text-[#0B0F19] text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                Fill code
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label
                              htmlFor="account-otp-code"
                              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                            >
                              6-Digit OTP
                            </label>
                            <input
                              id="account-otp-code"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) => {
                                setOtpCode(
                                  e.target.value.replace(/\D/g, '').slice(0, 6)
                                );
                                setPasswordError(null);
                              }}
                              placeholder="123456"
                              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-center font-mono tracking-[0.3em] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="account-new-password"
                              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                            >
                              New Password
                            </label>
                            <div className="relative">
                              <input
                                id="account-new-password"
                                type={showNewPassword ? 'text' : 'password'}
                                value={newPassword}
                                onChange={(e) => {
                                  setNewPassword(e.target.value);
                                  setPasswordError(null);
                                }}
                                placeholder="Min 8 chars + number"
                                className="w-full min-h-[44px] pl-3.5 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowNewPassword((v) => !v)}
                                aria-label={
                                  showNewPassword
                                    ? 'Hide password'
                                    : 'Show password'
                                }
                                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {showNewPassword ? (
                                  <EyeOff className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="account-confirm-password"
                              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                            >
                              Confirm Password
                            </label>
                            <input
                              id="account-confirm-password"
                              type={showNewPassword ? 'text' : 'password'}
                              value={confirmNewPassword}
                              onChange={(e) => {
                                setConfirmNewPassword(e.target.value);
                                setPasswordError(null);
                              }}
                              placeholder="Re-enter password"
                              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="text-[11px] text-slate-600 dark:text-slate-400">
                            Use at least 8 characters with a letter and a number
                            or symbol.
                          </span>
                          <button
                            type="button"
                            disabled={passwordBusy}
                            onClick={async () => {
                              setPasswordError(null);
                              if (!/^\d{6}$/.test(otpCode.trim())) {
                                setPasswordError(
                                  'Please enter the 6-digit verification code.'
                                );
                                return;
                              }
                              if (newPassword !== confirmNewPassword) {
                                setPasswordError('Passwords do not match.');
                                return;
                              }
                              setPasswordBusy(true);
                              try {
                                await onVerifySetPassword({
                                  otp: otpCode.trim(),
                                  newPassword,
                                });
                                setPasswordSuccess(true);
                                setPasswordPanelOpen(false);
                                setOtpSent(false);
                                setOtpCode('');
                                setOtpPreview(null);
                                setNewPassword('');
                                setConfirmNewPassword('');
                              } catch (err: unknown) {
                                setPasswordError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not update password.'
                                );
                              } finally {
                                setPasswordBusy(false);
                              }
                            }}
                            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-60 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {passwordBusy
                                ? 'Verifying...'
                                : 'Verify OTP & Save Password'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {passwordError && (
                      <p
                        role="alert"
                        className="text-xs text-rose-700 dark:text-rose-300"
                      >
                        {passwordError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {user ? (
            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Section 2: Pseudonymous Profile Info */}
              <section className="space-y-5 pb-7 border-b border-slate-200 dark:border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Private Profile Info
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Keep your display name pseudonymous for privacy.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRetakeCheckIn}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:border-slate-400 text-slate-700 hover:text-slate-950 dark:border-slate-800 dark:bg-[#121827] dark:hover:border-slate-700 text-xs font-medium dark:text-slate-300 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                    <span>Retake Mindset Check-In</span>
                  </button>
                </div>

                {profile && (
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2">
                    <span>Current mindset snapshot:</span>
                    <span className="font-medium text-teal-700 dark:text-[#5EEAD4]">
                      {profile.mindsetLabel}
                    </span>
                  </div>
                )}

                {/* Pseudonym */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="account-pseudonym"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Pseudonym / Alias
                    </label>
                    <button
                      type="button"
                      onClick={handleSuggestPseudonym}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] transition-colors cursor-pointer"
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
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#111726] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                  />
                </div>

                {/* Gender */}
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Gender
                  </span>
                  <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-4 gap-2 pb-1 sm:pb-0">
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
                          className={`min-h-[44px] snap-start shrink-0 sm:shrink px-4 sm:px-3 py-2 rounded-xl border text-center text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-violet-50 border-violet-500 text-violet-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800/90 dark:text-slate-300 dark:hover:border-slate-700'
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
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Region
                  </span>
                  <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-3 gap-2 pb-1 sm:pb-0">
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
                          className={`min-h-[42px] snap-start shrink-0 sm:shrink px-3.5 sm:px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap sm:whitespace-normal ${
                            active
                              ? 'bg-violet-50 border-violet-500 text-violet-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800/90 dark:text-slate-300 dark:hover:border-slate-700'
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
                      className={`min-h-[42px] snap-start shrink-0 sm:shrink px-3.5 sm:px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap sm:whitespace-normal ${
                        region === 'custom'
                          ? 'bg-violet-50 border-violet-500 text-violet-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800/90 dark:text-slate-300 dark:hover:border-slate-700'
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
                      className="mt-2.5 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#111726] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                    />
                  )}
                </div>

                {/* Primary Reason */}
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Current focus / reason for visiting
                  </span>
                  <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-2 gap-2 pb-1 sm:pb-0">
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
                          className={`min-h-[42px] snap-start shrink-0 sm:shrink px-3.5 py-2 rounded-xl border text-left text-xs font-medium leading-snug transition-colors cursor-pointer whitespace-nowrap sm:whitespace-normal ${
                            active
                              ? 'bg-teal-50 border-teal-500 text-teal-900 dark:bg-[#5EEAD4]/12 dark:border-[#5EEAD4]/60 dark:text-slate-100'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800/90 dark:text-slate-300 dark:hover:border-slate-700'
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
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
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
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#111726] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
                  />
                </div>
              </section>

              {/* Section 3: AI Companion Voice, Nickname & Support Style */}
              <section className="space-y-5 pb-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    AI Companion Preferences
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Customize the voice, nickname, and pacing used in calls and
                    chats.
                  </p>
                </div>

                <div>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    <Volume2 className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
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
                          ? 'bg-violet-50 border-violet-500 text-slate-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-semibold">Female Voice</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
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
                          ? 'bg-violet-50 border-violet-500 text-slate-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-semibold">Male Voice</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Grounded, steady &amp; friendly
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="account-companion-name"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Companion Nickname
                    </label>
                    <button
                      type="button"
                      onClick={handleSuggestCompanionNickname}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] transition-colors cursor-pointer"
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
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#111726] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Support Style
                  </span>
                  <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-3 gap-2 pb-1 sm:pb-0">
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
                          className={`min-h-[44px] min-w-[200px] sm:min-w-0 snap-start px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-50 border-teal-500 dark:bg-[#5EEAD4]/12 dark:border-[#5EEAD4]/60'
                              : 'bg-white border-slate-200 hover:border-slate-300 dark:bg-[#111726] dark:border-slate-800/90 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                            {opt.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {validationError && (
                <p
                  role="alert"
                  className="text-xs text-rose-700 dark:text-rose-300"
                >
                  {validationError}
                </p>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
                <p className="text-[11px] text-slate-500">
                  StillMind is an AI companion, not a replacement for a licensed
                  human therapist.
                </p>
                <div className="flex items-center gap-3">
                  {savedNotice && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                      <Check className="w-4 h-4" />
                      <span>Saved</span>
                    </span>
                  )}
                  <button
                    type="submit"
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] active:scale-[0.99] font-semibold text-sm transition-all cursor-pointer whitespace-nowrap"
                  >
                    Save Profile
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#101626]/80 border border-slate-200 dark:border-slate-800/80 p-6 text-center space-y-2 shadow-xs dark:shadow-none">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-200">
                Your profile, chats, and preferences are hidden while logged
                out.
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Log in above to view or customize your personal profile and
                access your private conversations.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
