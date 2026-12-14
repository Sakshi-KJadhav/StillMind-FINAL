import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Lock,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import type { PreScreeningProfile } from '../shared/preScreening';
import {
  isValidUpiId,
  normalizeUpiId,
  PRACTICE_TYPE_LABELS,
  STILLMIND_PLATFORM_FEE_PERCENT,
  TEST_SANDBOX_FEE_PRESETS_INR,
  type PaymentMethodType,
  type PaymentSessionType,
  type PlatformPaymentSettings,
  type SharedReflectionItem,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistPaymentSummary,
  type TherapistProfilePublic,
  type UpiQrSessionPayload,
} from '../shared/therapists';
import { UpiQrCard } from './UpiQrCard';

interface TherapistCheckoutModalProps {
  therapist: TherapistProfilePublic;
  callMode: TherapistCallMode;
  clientAlias: string;
  preScreening: PreScreeningProfile | null;
  quickReflectionNote: string;
  reflectionConsent: boolean;
  onAcceptConsent: (accepted: boolean) => Promise<void>;
  fallbackTestReflections?: SharedReflectionItem[];
  getIdToken: () => Promise<string | null>;
  onClose: () => void;
  onTherapistSynced?: (fresh: TherapistProfilePublic) => void;
  preferredSessionIntent?: 'chemistry_call' | 'full_session';
  initialHighLevelGoals?: string;
  initialPreferredContactNote?: string;
  onCheckoutSuccess: (result: {
    connection: TherapistConnectionInfo;
    payment: TherapistPaymentSummary;
    clientRoomToken: string | null;
  }) => void;
}

export function TherapistCheckoutModal({
  therapist,
  callMode,
  clientAlias,
  preScreening,
  quickReflectionNote,
  reflectionConsent,
  onAcceptConsent,
  fallbackTestReflections,
  getIdToken,
  onClose,
  onTherapistSynced,
  preferredSessionIntent,
  initialHighLevelGoals,
  initialPreferredContactNote,
  onCheckoutSuccess,
}: TherapistCheckoutModalProps) {
  const [liveTherapist, setLiveTherapist] =
    useState<TherapistProfilePublic>(therapist);
  const [syncingTherapist, setSyncingTherapist] = useState(false);

  const isSandboxTherapist = liveTherapist.credentialStatus === 'test_sandbox';
  const defaultSessionType: PaymentSessionType =
    liveTherapist.offersDiscoveryCall &&
    (preferredSessionIntent === 'chemistry_call' ||
      (liveTherapist.sessionFeeInr === 0 && !isSandboxTherapist))
      ? 'discovery_free'
      : 'full_session';

  const [step, setStep] = useState<'review' | 'qr_payment'>('review');
  const [sessionType, setSessionType] = useState<PaymentSessionType>(defaultSessionType);
  const [highLevelGoals, setHighLevelGoals] = useState<string>(
    initialHighLevelGoals ?? ''
  );
  const [preferredContactNote, setPreferredContactNote] = useState<string>(
    initialPreferredContactNote ?? ''
  );
  const [sandboxPresetFeeInr, setSandboxPresetFeeInr] = useState<number>(
    liveTherapist.sessionFeeInr > 0 ? liveTherapist.sessionFeeInr : 899
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentConfirmedCheck, setPaymentConfirmedCheck] = useState(false);
  const [simulateOutcome, setSimulateOutcome] = useState<'succeed' | 'decline'>(
    'succeed'
  );
  const [consentChecked, setConsentChecked] = useState<boolean>(reflectionConsent);
  const [highlightConsent, setHighlightConsent] = useState(false);
  const [platformSettings, setPlatformSettings] =
    useState<PlatformPaymentSettings | null>(null);

  const [qrSession, setQrSession] = useState<UpiQrSessionPayload | null>(null);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const consentBoxRef = useRef<HTMLLabelElement | null>(null);

  useEffect(() => {
    setLiveTherapist(therapist);
  }, [therapist]);

  const fetchLatestTherapistProfile = useCallback(async (): Promise<TherapistProfilePublic> => {
    try {
      const res = await fetch(`/api/therapists/${therapist.id}`, {
        cache: 'no-store',
      });
      if (!res.ok) return liveTherapist;
      const data = await res.json();
      if (data?.therapist) {
        const fresh = data.therapist as TherapistProfilePublic;
        setLiveTherapist(fresh);
        if (fresh.sessionFeeInr > 0 && !fresh.offersDiscoveryCall) {
          setSessionType('full_session');
        }
        onTherapistSynced?.(fresh);
        return fresh;
      }
    } catch {
      // Keep current therapist snapshot if transient network issue
    }
    return liveTherapist;
  }, [therapist.id, liveTherapist, onTherapistSynced]);

  useEffect(() => {
    let active = true;
    setSyncingTherapist(true);
    Promise.all([
      fetch(`/api/therapists/${therapist.id}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch('/api/platform-payment-settings', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([therapistData, platformData]) => {
        if (!active) return;
        if (therapistData?.therapist) {
          const fresh = therapistData.therapist as TherapistProfilePublic;
          setLiveTherapist(fresh);
          if (fresh.sessionFeeInr > 0 && !fresh.offersDiscoveryCall) {
            setSessionType('full_session');
          }
          onTherapistSynced?.(fresh);
        }
        if (platformData?.settings) {
          setPlatformSettings(platformData.settings);
        }
      })
      .finally(() => {
        if (active) setSyncingTherapist(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [therapist.id]);

  // Countdown tick for active 3-minute UPI QR session
  useEffect(() => {
    if (step !== 'qr_payment' || !qrSession?.expiresAt) {
      return;
    }
    const updateRemaining = () => {
      const expMs = Date.parse(qrSession.expiresAt);
      if (!Number.isFinite(expMs)) {
        setQrSecondsLeft(null);
        return;
      }
      const left = Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
      setQrSecondsLeft(left);
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [step, qrSession?.expiresAt]);

  const effectiveGrossInr =
    sessionType === 'discovery_free'
      ? 0
      : liveTherapist.sessionFeeInr > 0
        ? liveTherapist.sessionFeeInr
        : isSandboxTherapist
          ? sandboxPresetFeeInr
          : 0;

  const platformFeeInr =
    effectiveGrossInr > 0
      ? Math.round((effectiveGrossInr * STILLMIND_PLATFORM_FEE_PERCENT) / 100)
      : 0;
  const therapistNetInr = Math.max(0, effectiveGrossInr - platformFeeInr);

  const savedTherapistUpiId = normalizeUpiId(
    qrSession?.upiId ||
      liveTherapist.upiId ||
      (isSandboxTherapist ? 'sandbox.therapist@upi' : '')
  );
  const hasValidSavedUpi = isValidUpiId(savedTherapistUpiId);
  const isQrExpired =
    step === 'qr_payment' && qrSecondsLeft !== null && qrSecondsLeft <= 0;

  const generateFreshQrSession = useCallback(
    async (
      targetTherapistId: number,
      presetFee: number | undefined
    ): Promise<UpiQrSessionPayload | null> => {
      setGeneratingQr(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/therapists/${targetTherapistId}/upi-qr`,
          {
            method: 'POST',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
              callMode,
              ...(typeof presetFee === 'number'
                ? { sandboxPresetFeeInr: presetFee }
                : {}),
            }),
          }
        );
        const data = await res.json();
        if (!res.ok || !data?.qrSession) {
          throw new Error(
            data?.error || 'Could not generate UPI QR code for this therapist.'
          );
        }
        const session = data.qrSession as UpiQrSessionPayload;
        setQrSession(session);
        setQrSecondsLeft(session.expiresInSeconds);
        return session;
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to generate UPI QR code right now.'
        );
        return null;
      } finally {
        setGeneratingQr(false);
      }
    },
    [callMode]
  );

  const handleRefreshTherapistStatus = async () => {
    setError(null);
    setSyncingTherapist(true);
    const fresh = await fetchLatestTherapistProfile();
    setSyncingTherapist(false);
    if (!fresh.isAvailableNow) {
      setError(
        `${fresh.fullName} is still marked offline on Therapist Desk. Ask them to click "Status: Offline (Go Online)" first.`
      );
    }
  };

  const handleProceedToQrOrStartFree = async () => {
    setError(null);
    setHighlightConsent(false);
    if (!consentChecked) {
      setHighlightConsent(true);
      consentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setError(
        'Please tick "Automatic Reflection Memory Sharing" above to continue.'
      );
      return;
    }

    setSyncingTherapist(true);
    const fresh = await fetchLatestTherapistProfile();
    setSyncingTherapist(false);

    if (!fresh.isAvailableNow) {
      setError(
        `${fresh.fullName} is currently offline on Therapist Desk. Click "Refresh Status" once they go online, or choose an Available Now practitioner.`
      );
      return;
    }

    const freshIsSandbox = fresh.credentialStatus === 'test_sandbox';
    const freshGross =
      sessionType === 'discovery_free'
        ? 0
        : fresh.sessionFeeInr > 0
          ? fresh.sessionFeeInr
          : freshIsSandbox
            ? sandboxPresetFeeInr
            : 0;
    const freshUpi = normalizeUpiId(
      fresh.upiId || (freshIsSandbox ? 'sandbox.therapist@upi' : '')
    );

    if (freshGross > 0) {
      if (!isValidUpiId(freshUpi)) {
        setError(
          `${fresh.fullName} has not saved a valid receiving UPI ID yet. Please choose a 15-min free Chemistry Call or ask the therapist to save their UPI ID in Therapist Desk.`
        );
        return;
      }

      const qr = await generateFreshQrSession(
        fresh.id,
        freshIsSandbox && fresh.sessionFeeInr === 0
          ? sandboxPresetFeeInr
          : undefined
      );
      if (qr) {
        setStep('qr_payment');
      }
      return;
    }

    await submitCheckout('free_discovery', '', null);
  };

  const handleVerifyQrAndJoin = async () => {
    setError(null);
    if (!hasValidSavedUpi) {
      setError(
        `${liveTherapist.fullName} does not have a valid receiving UPI ID configured yet.`
      );
      return;
    }
    if (isQrExpired) {
      setError(
        'This 3-minute QR payment window expired. Click "Generate New QR Code" to get a fresh QR.'
      );
      return;
    }
    const cleanedRef = paymentReference.trim();
    if (!/^[a-zA-Z0-9._-]{6,64}$/.test(cleanedRef)) {
      setError(
        'Please enter your UPI Transaction ID / UTR (at least 6 letters/numbers) after scanning the QR code.'
      );
      return;
    }
    if (!paymentConfirmedCheck) {
      setError(
        'Please confirm that you have completed the UPI QR payment to unlock the call.'
      );
      return;
    }

    await submitCheckout('upi_sandbox', cleanedRef, qrSession?.qrToken ?? null);
  };

  const submitCheckout = async (
    paymentMethod: PaymentMethodType,
    refValue: string,
    qrTokenValue: string | null
  ) => {
    setSubmitting(true);
    setError(null);
    try {
      if (consentChecked !== reflectionConsent) {
        await onAcceptConsent(true);
      }

      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/therapist-payments/checkout', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          therapistId: liveTherapist.id,
          callMode,
          sessionType,
          paymentMethod,
          paymentReference: effectiveGrossInr > 0 ? refValue : null,
          qrToken: qrTokenValue,
          sandboxPresetFeeInr:
            isSandboxTherapist && liveTherapist.sessionFeeInr === 0
              ? sandboxPresetFeeInr
              : undefined,
          simulateOutcome:
            effectiveGrossInr > 0 ? simulateOutcome : 'succeed',
          clientAlias,
          clientReflectionConsent: true,
          preScreening,
          quickReflectionNote: quickReflectionNote.trim() || null,
          sessionIntent:
            sessionType === 'discovery_free' ? 'chemistry_call' : 'full_session',
          highLevelGoals: highLevelGoals.trim() || null,
          preferredContactNote: preferredContactNote.trim() || null,
          fallbackTestReflections: isSandboxTherapist
            ? fallbackTestReflections
            : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.qrExpired || data.qrStale) {
          await fetchLatestTherapistProfile();
          setQrSecondsLeft(0);
        }
        throw new Error(data.error || 'Unable to complete session checkout.');
      }

      onCheckoutSuccess({
        connection: data.connection,
        payment: data.payment,
        clientRoomToken: data.clientRoomToken ?? null,
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Checkout could not be completed. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex items-start justify-between gap-4 bg-slate-50/70 dark:bg-[#12192B]">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
              {step === 'qr_payment' ? (
                <QrCode className="w-3.5 h-3.5" />
              ) : callMode === 'video' ? (
                <Video className="w-3.5 h-3.5" />
              ) : (
                <Phone className="w-3.5 h-3.5" />
              )}
              <span>
                {step === 'qr_payment'
                  ? `Scan & Pay ₹${qrSession?.amountInr ?? effectiveGrossInr} via UPI QR`
                  : `${callMode === 'video' ? 'Video' : 'Voice'} Session Checkout`}
              </span>
              {isSandboxTherapist && (
                <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 border border-amber-400/50 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                  SANDBOX MODE
                </span>
              )}
            </div>
            <h2
              id="checkout-modal-title"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 mt-1"
            >
              {step === 'qr_payment'
                ? `Complete UPI Payment for ${liveTherapist.fullName}`
                : `Connect with ${liveTherapist.fullName}`}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {liveTherapist.credentialStatus === 'test_sandbox'
                ? 'Sandbox Experiment Profile · Simulated checkout (no real money charged)'
                : `${PRACTICE_TYPE_LABELS[liveTherapist.practiceType]} · ${liveTherapist.qualification}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout modal"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E31] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto">
          {!liveTherapist.isAvailableNow && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <span>
                <strong>{liveTherapist.fullName}</strong> is currently offline on Therapist Desk. Ask them to toggle <strong>Available Now</strong>, then refresh status.
              </span>
              <button
                type="button"
                disabled={syncingTherapist}
                onClick={() => void handleRefreshTherapistStatus()}
                className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-amber-700 hover:bg-amber-800 dark:bg-amber-400 text-white dark:text-[#050507] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3 h-3 ${syncingTherapist ? 'animate-spin' : ''}`}
                />
                <span>Refresh Status</span>
              </button>
            </div>
          )}

          {step === 'review' ? (
            <>
              <div className="rounded-xl border border-teal-500/35 bg-teal-50/70 dark:bg-[#5EEAD4]/[0.07] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-teal-900 dark:text-[#CCFBF1]">
                <Lock className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong className="font-semibold">
                    Pre-session QR payment &amp; 10-minute answer guarantee:
                  </strong>{' '}
                  Paid sessions generate a live UPI QR from the therapist’s saved UPI ID. If the therapist does not answer within 10 minutes, the request expires and refunds automatically.
                </p>
              </div>

              {/* 1. Session Option */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  1. Choose Session Format
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {liveTherapist.offersDiscoveryCall && (
                    <button
                      type="button"
                      onClick={() => {
                        setSessionType('discovery_free');
                        setError(null);
                      }}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        sessionType === 'discovery_free'
                          ? 'border-teal-600 bg-teal-50/70 dark:border-[#5EEAD4] dark:bg-[#5EEAD4]/10'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#131A2C] hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          15-Min Chemistry Call
                        </span>
                        <span className="font-mono text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                          ₹0
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                        Vibe check &amp; high-level goals first—before sharing deep personal details.
                      </p>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSessionType('full_session');
                      setError(null);
                    }}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      sessionType === 'full_session'
                        ? 'border-violet-600 bg-violet-50/70 dark:border-[#A78BFA] dark:bg-[#A78BFA]/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#131A2C] hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Full 50-Min Session
                      </span>
                      <span className="font-mono text-xs font-semibold text-violet-700 dark:text-[#A78BFA]">
                        {liveTherapist.sessionFeeInr > 0
                          ? `₹${liveTherapist.sessionFeeInr}`
                          : isSandboxTherapist
                            ? `₹${sandboxPresetFeeInr}`
                            : '₹0'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                      {liveTherapist.sessionFeeInr > 0
                        ? `Rate set by ${liveTherapist.fullName}. Pay via UPI QR before joining.`
                        : 'Full private care session with strict confidentiality.'}
                    </p>
                  </button>
                </div>

                {/* High-level goals & optional WhatsApp/Phone note */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A2C] p-3.5 space-y-2.5">
                  <div>
                    <label
                      htmlFor="checkout-high-level-goals"
                      className="block text-[11px] font-semibold text-slate-800 dark:text-slate-200 mb-1"
                    >
                      {sessionType === 'discovery_free'
                        ? 'High-level goals for your Chemistry Call (no deep details needed yet)'
                        : 'Session focus or weekly continuation note'}
                    </label>
                    <textarea
                      id="checkout-high-level-goals"
                      rows={2}
                      maxLength={500}
                      value={highLevelGoals}
                      onChange={(e) => setHighLevelGoals(e.target.value)}
                      placeholder={
                        sessionType === 'discovery_free'
                          ? 'e.g., Looking for calmer boundaries around work stress and better sleep...'
                          : 'e.g., Follow up on Tuesday session strategies and sleep routine...'
                      }
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4] resize-none"
                    />
                  </div>
                  {sessionType === 'discovery_free' && (
                    <div>
                      <label
                        htmlFor="checkout-whatsapp-note"
                        className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Optional phone / WhatsApp preference (if coordinating a phone intro)
                      </label>
                      <input
                        id="checkout-whatsapp-note"
                        type="text"
                        maxLength={140}
                        value={preferredContactNote}
                        onChange={(e) => setPreferredContactNote(e.target.value)}
                        placeholder="e.g., Happy with StillMind audio, or WhatsApp intro after 6 PM"
                        className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                      />
                    </div>
                  )}
                </div>

                {/* Sandbox Fee Presets when testing with Test Therapist */}
                {sessionType === 'full_session' &&
                  isSandboxTherapist &&
                  liveTherapist.sessionFeeInr === 0 && (
                    <div className="rounded-xl border border-amber-400/40 bg-amber-50/60 dark:bg-amber-500/[0.06] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        <FlaskConical className="w-3.5 h-3.5" />
                        <span>
                          Sandbox fee is ₹0 — pick a test price to open the UPI QR Payment screen:
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {TEST_SANDBOX_FEE_PRESETS_INR.map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setSandboxPresetFeeInr(amt)}
                            className={`min-h-[32px] px-3 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${
                              sandboxPresetFeeInr === amt
                                ? 'bg-amber-600 border-amber-600 text-white dark:bg-amber-400 dark:border-amber-400 dark:text-[#050507]'
                                : 'bg-white dark:bg-[#101626] border-amber-300/60 dark:border-amber-500/30 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {amt === 0 ? '₹0 Free' : `₹${amt}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>

              {/* 2. Transparent Escrow & Fee Split Breakdown */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#131A2C] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                    <span>2. Transparent Session Fee &amp; 15% StillMind Share</span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Total: ₹{effectiveGrossInr}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs border-t border-slate-200 dark:border-slate-800 pt-2.5">
                  <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                    <span>Session Fee</span>
                    <span className="font-mono tabular-nums">₹{effectiveGrossInr}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>
                      StillMind Platform Share ({STILLMIND_PLATFORM_FEE_PERCENT}%)
                      {platformSettings?.upiId ? ` · ${platformSettings.upiId}` : ''}
                    </span>
                    <span className="font-mono tabular-nums">₹{platformFeeInr}</span>
                  </div>
                  <div className="flex items-center justify-between font-semibold text-teal-700 dark:text-[#5EEAD4] pt-1 border-t border-slate-200/80 dark:border-slate-800/80">
                    <span>Practitioner Net Share (85%)</span>
                    <span className="font-mono tabular-nums">₹{therapistNetInr}</span>
                  </div>
                </div>
              </div>

              {/* Reflection Memory Consent Confirm */}
              <label
                ref={consentBoxRef}
                className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                  highlightConsent && !consentChecked
                    ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A2C]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => {
                    setConsentChecked(e.target.checked);
                    if (e.target.checked) {
                      setHighlightConsent(false);
                      setError(null);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 accent-teal-600 dark:accent-[#5EEAD4] cursor-pointer shrink-0"
                />
                <span className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-slate-100">
                    Automatic Reflection Memory Sharing (Required):
                  </strong>{' '}
                  Share my StillMind reflection context with {liveTherapist.fullName}{' '}
                  for this session.
                </span>
              </label>
            </>
          ) : (
            /* STEP 2: QR PAYMENT SCREEN (Strictly generated from therapist's saved UPI ID & live fee) */
            <>
              <UpiQrCard
                key={`${savedTherapistUpiId}-${qrSession?.amountInr ?? effectiveGrossInr}-${qrSession?.transactionRef ?? ''}`}
                upiId={savedTherapistUpiId}
                payeeName={qrSession?.payeeName || liveTherapist.fullName}
                amountInr={qrSession?.amountInr ?? effectiveGrossInr}
                transactionNote={`StillMind ${callMode} session`}
                transactionRef={qrSession?.transactionRef ?? null}
                qrDataUrlOverride={qrSession?.qrDataUrl ?? null}
                upiUriOverride={qrSession?.upiUri ?? null}
                secondsRemaining={qrSecondsLeft}
                isExpired={isQrExpired}
                isGenerating={generatingQr}
                onRegenerateQr={() =>
                  void generateFreshQrSession(
                    liveTherapist.id,
                    isSandboxTherapist && liveTherapist.sessionFeeInr === 0
                      ? sandboxPresetFeeInr
                      : undefined
                  )
                }
                title={`Scan & Pay ₹${qrSession?.amountInr ?? effectiveGrossInr} via UPI`}
                subtitle={`Paying ${qrSession?.payeeName || liveTherapist.fullName} (${savedTherapistUpiId || 'UPI not set'}) · Exact fee ₹${qrSession?.amountInr ?? effectiveGrossInr}.`}
              />

              {/* Split Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#131A2C] p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                  <span>Therapist Receiving UPI ID</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {hasValidSavedUpi ? savedTherapistUpiId : 'Not configured'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                  <span>Exact Session Amount</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    ₹{qrSession?.amountInr ?? effectiveGrossInr}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>
                    StillMind Platform Share ({STILLMIND_PLATFORM_FEE_PERCENT}% ·{' '}
                    <span className="font-mono">
                      {platformSettings?.upiId || 'stillmind.platform@upi'}
                    </span>
                    )
                  </span>
                  <span className="font-mono tabular-nums">₹{platformFeeInr}</span>
                </div>
                <div className="flex items-center justify-between font-semibold text-teal-700 dark:text-[#5EEAD4] pt-1 border-t border-slate-200/80 dark:border-slate-800/80">
                  <span>Practitioner Share (85%)</span>
                  <span className="font-mono tabular-nums">₹{therapistNetInr}</span>
                </div>
              </div>

              {/* Payment Verification Input */}
              <div className="rounded-xl border border-violet-200 dark:border-[#A78BFA]/35 bg-violet-50/50 dark:bg-[#A78BFA]/[0.06] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="upi-transaction-ref"
                    className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    Payment Verification · Enter UPI Transaction ID / UTR
                  </label>
                  {isSandboxTherapist && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentReference(
                          `UTR${Math.floor(100000000 + Math.random() * 900000000)}`
                        );
                        setPaymentConfirmedCheck(true);
                        setError(null);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-[#050507] text-[11px] font-semibold cursor-pointer"
                    >
                      Fill Test UTR
                    </button>
                  )}
                </div>

                <input
                  id="upi-transaction-ref"
                  type="text"
                  maxLength={64}
                  value={paymentReference}
                  onChange={(e) => {
                    setPaymentReference(e.target.value);
                    setError(null);
                  }}
                  placeholder="e.g., 432910847512 (min 6 characters)"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                />

                <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paymentConfirmedCheck}
                    onChange={(e) => {
                      setPaymentConfirmedCheck(e.target.checked);
                      setError(null);
                    }}
                    className="mt-0.5 h-4 w-4 accent-teal-600 dark:accent-[#5EEAD4] cursor-pointer shrink-0"
                  />
                  <span className="leading-relaxed">
                    I have paid{' '}
                    <strong>₹{qrSession?.amountInr ?? effectiveGrossInr}</strong>{' '}
                    using the UPI QR code above and want to unlock my {callMode} call room.
                  </span>
                </label>

                {isSandboxTherapist && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      Sandbox Verification Test:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSimulateOutcome('succeed')}
                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer border ${
                          simulateOutcome === 'succeed'
                            ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#050507]'
                            : 'bg-white dark:bg-[#0B0F19] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSimulateOutcome('decline')}
                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer border ${
                          simulateOutcome === 'decline'
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-white dark:bg-[#0B0F19] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <AlertCircle className="w-3 h-3" />
                        <span>Simulate Decline</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#12192B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
            <span>
              {effectiveGrossInr > 0
                ? '10-min therapist answer guarantee'
                : 'Free 15-min Chemistry Call'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {step === 'qr_payment' ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep('review');
                }}
                disabled={submitting}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161E31] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161E31] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            )}

            {step === 'review' ? (
              <button
                type="button"
                disabled={submitting || syncingTherapist || generatingQr}
                onClick={() => void handleProceedToQrOrStartFree()}
                className="min-h-[40px] px-5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-55 text-white dark:text-[#050507] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                {effectiveGrossInr > 0 ? (
                  <QrCode className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>
                  {submitting
                    ? 'Connecting...'
                    : generatingQr
                      ? 'Generating QR...'
                      : syncingTherapist
                        ? 'Syncing latest rate...'
                        : effectiveGrossInr > 0
                          ? `Proceed to QR Payment (₹${effectiveGrossInr})`
                          : sessionType === 'discovery_free'
                            ? `Start 15-Min Chemistry Call (${callMode === 'video' ? 'Video' : 'Voice'})`
                            : `Start Free ${callMode === 'video' ? 'Video' : 'Voice'} Call`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || generatingQr || !hasValidSavedUpi || isQrExpired}
                onClick={() => void handleVerifyQrAndJoin()}
                className="min-h-[40px] px-5 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-55 text-white dark:text-[#050507] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Verifying Payment...'
                    : `Verify Payment & Join ${callMode === 'video' ? 'Video' : 'Voice'} Call`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
