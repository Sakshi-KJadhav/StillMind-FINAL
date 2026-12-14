import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import {
  isValidUpiId,
  LICENSE_BODY_OPTIONS,
  normalizeUpiId,
  PRACTICE_TYPE_OPTIONS,
  STILLMIND_PLATFORM_FEE_PERCENT,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  THERAPY_APPROACH_OPTIONS,
  type PracticeType,
  type TherapistSelfProfile,
} from '../shared/therapists';
import { UpiQrCard } from './UpiQrCard';

interface ApplicationResult {
  therapist: TherapistSelfProfile;
  evaluation: {
    status: string;
    certified: boolean;
    checks: Array<{ label: string; passed: boolean; detail: string }>;
    summaryNote: string;
  };
  therapistToken: string;
}

interface TherapistApplyFormProps {
  defaultEmail?: string | null;
  getIdToken: () => Promise<string | null>;
  onApplied: (result: ApplicationResult) => void;
  onOpenDesk: () => void;
}

export function TherapistApplyForm({
  defaultEmail,
  getIdToken,
  onApplied,
  onOpenDesk,
}: TherapistApplyFormProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(defaultEmail || '');
  const [practiceType, setPracticeType] =
    useState<PracticeType>('clinical_psychologist');
  const [qualification, setQualification] = useState('');
  const [licenseBody, setLicenseBody] = useState<string>(LICENSE_BODY_OPTIONS[0]);
  const [licenseNumber, setLicenseNumber] = useState('');
  const [yearsExperience, setYearsExperience] = useState(3);
  const [supervisedHours, setSupervisedHours] = useState(500);
  const [region, setRegion] = useState('');
  const [bio, setBio] = useState('');
  const [upiId, setUpiId] = useState('');
  const [sessionFeeInr, setSessionFeeInr] = useState(0);
  const [offersDiscoveryCall, setOffersDiscoveryCall] = useState(true);
  const [isAvailableNow, setIsAvailableNow] = useState(true);
  const [supportsVideo, setSupportsVideo] = useState(true);
  const [supportsVoice, setSupportsVoice] = useState(true);
  const [specializations, setSpecializations] = useState<string[]>([
    THERAPIST_SPECIALIZATIONS[0],
    THERAPIST_SPECIALIZATIONS[1],
  ]);
  const [therapyApproaches, setTherapyApproaches] = useState<string[]>([
    'practical_cbt',
    'empathetic_listening',
  ]);
  const [languages, setLanguages] = useState<string[]>(['English', 'Hindi']);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplicationResult | null>(null);

  const toggleItem = (
    item: string,
    current: string[],
    setter: (next: string[]) => void
  ) => {
    if (current.includes(item)) {
      setter(current.filter((i) => i !== item));
    } else {
      setter([...current, item]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidUpiId(upiId)) {
      setError(
        'Please enter a valid UPI ID (e.g., ananya@okaxis or name@upi) to receive client payments.'
      );
      return;
    }

    if (!termsAccepted) {
      setError(
        'Please accept the Therapist Ethics, Licensing & Confidentiality Terms & Conditions.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/therapists/apply', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          fullName,
          email,
          practiceType,
          qualification,
          licenseBody,
          licenseNumber,
          yearsExperience,
          supervisedHours,
          specializations,
          therapyApproaches,
          languages,
          region,
          bio,
          upiId: normalizeUpiId(upiId),
          sessionFeeInr,
          offersDiscoveryCall,
          isAvailableNow,
          supportsVideo,
          supportsVoice,
          termsAccepted,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit application.');
      }

      setResult(data);
      onApplied(data);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to process application.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const certified = result.evaluation.certified;
    return (
      <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-6 sm:p-8 space-y-6 shadow-xs dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                certified
                  ? 'bg-teal-50 text-teal-700 dark:bg-[#5EEAD4]/15 dark:text-[#5EEAD4]'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
              }`}
            >
              {certified ? (
                <ShieldCheck className="w-6 h-6" />
              ) : (
                <ShieldAlert className="w-6 h-6" />
              )}
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {certified
                  ? `Welcome, ${result.therapist.fullName}`
                  : 'Additional Credential Details Needed'}
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                {result.evaluation.summaryNote}
              </p>
            </div>
          </div>

          {certified && (
            <button
              type="button"
              onClick={onOpenDesk}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Open Therapist Desk
            </button>
          )}
        </div>

        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            License &amp; Certification Verification Report
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {result.evaluation.checks.map((chk) => (
              <div
                key={chk.label}
                className={`rounded-xl p-3.5 border ${
                  chk.passed
                    ? 'bg-teal-50/50 border-teal-200 dark:bg-[#0D1322] dark:border-[#5EEAD4]/35'
                    : 'bg-amber-50/60 border-amber-300 dark:bg-[#0D1322] dark:border-amber-500/40'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {chk.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4] shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                  )}
                  <span>{chk.label}</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {chk.detail}
                </p>
              </div>
            ))}
          </div>
        </div>

        {result.therapist.upiId && (
          <UpiQrCard
            upiId={result.therapist.upiId}
            payeeName={result.therapist.fullName}
            amountInr={result.therapist.sessionFeeInr}
            transactionNote="StillMind Session Payment"
            title="Your Saved Payment UPI QR"
            subtitle="Clients scan this QR before paid calls. StillMind tracks a 15% platform share and 85% practitioner payout."
            compact
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => setResult(null)}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-slate-50 dark:border-slate-700/80 dark:text-slate-300 dark:hover:text-white cursor-pointer"
          >
            Update Application Details
          </button>
          {certified && (
            <span className="text-xs text-teal-700 dark:text-[#5EEAD4]">
              You are now discoverable to clients looking for support.
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl bg-white dark:bg-[#101626]/90 border border-slate-200 dark:border-slate-800/90 p-6 sm:p-8 space-y-6 shadow-xs dark:shadow-none"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-200 text-violet-700 dark:bg-[#151D31] dark:border-slate-800 dark:text-[#A78BFA] flex items-center justify-center shrink-0">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Freelance Therapist &amp; License Verification Form
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              We verify degrees, registration numbers, and ethical commitments
              before listing any practitioner.
            </p>
          </div>
        </div>
      </div>

      {/* Row 1: Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="therapist-name"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Full Name &amp; Title
          </label>
          <input
            id="therapist-name"
            type="text"
            required
            maxLength={80}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g., Dr. Ananya Deshmukh"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          />
        </div>
        <div>
          <label
            htmlFor="therapist-email"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Professional Email
          </label>
          <input
            id="therapist-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="practitioner@clinic.org"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          />
        </div>
      </div>

      {/* Practice Type */}
      <div>
        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Practice Category
        </span>
        <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-3 gap-2.5 pb-1 sm:pb-0">
          {PRACTICE_TYPE_OPTIONS.map((opt) => {
            const active = practiceType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPracticeType(opt.id)}
                className={`min-w-[220px] sm:min-w-0 snap-start p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-50 border-violet-500 text-slate-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#0B0F19] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                  {opt.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Credentials & Licensing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="therapist-qual"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Highest Degree / Clinical Qualification
          </label>
          <input
            id="therapist-qual"
            type="text"
            required
            maxLength={120}
            value={qualification}
            onChange={(e) => setQualification(e.target.value)}
            placeholder="e.g., M.Phil Clinical Psychology / M.Sc. Counseling"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          />
        </div>

        <div>
          <label
            htmlFor="therapist-body"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Licensing / Credentialing Body
          </label>
          <select
            id="therapist-body"
            value={licenseBody}
            onChange={(e) => setLicenseBody(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          >
            {LICENSE_BODY_OPTIONS.map((body) => (
              <option key={body} value={body}>
                {body}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="therapist-license-num"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            License / Registration ID
          </label>
          <input
            id="therapist-license-num"
            type="text"
            required
            maxLength={60}
            value={licenseNumber}
            onChange={(e) => setLicenseNumber(e.target.value)}
            placeholder="e.g., RCI-A84921 or State Board ID"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="therapist-years"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Years Experience
            </label>
            <input
              id="therapist-years"
              type="number"
              min={0}
              max={60}
              value={yearsExperience}
              onChange={(e) => setYearsExperience(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            />
          </div>
          <div>
            <label
              htmlFor="therapist-hours"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Supervised Hours
            </label>
            <input
              id="therapist-hours"
              type="number"
              min={0}
              max={20000}
              value={supervisedHours}
              onChange={(e) => setSupervisedHours(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            />
          </div>
        </div>
      </div>

      {/* Specializations */}
      <div>
        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Specializations (used to match incoming clients)
        </span>
        <div className="flex overflow-x-auto snap-x no-scrollbar sm:grid sm:grid-cols-2 gap-2 pb-1 sm:pb-0">
          {THERAPIST_SPECIALIZATIONS.map((spec) => {
            const active = specializations.includes(spec);
            return (
              <button
                key={spec}
                type="button"
                onClick={() =>
                  toggleItem(spec, specializations, setSpecializations)
                }
                className={`min-h-[40px] snap-start shrink-0 sm:shrink px-3.5 sm:px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap sm:whitespace-normal ${
                  active
                    ? 'bg-teal-50 border-teal-500 text-teal-900 dark:bg-[#5EEAD4]/12 dark:border-[#5EEAD4]/60 dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#0B0F19] dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                {spec}
              </button>
            );
          })}
        </div>
      </div>

      {/* Therapeutic Approaches / Style */}
      <div>
        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Therapeutic Approach &amp; Session Style
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {THERAPY_APPROACH_OPTIONS.map((approach) => {
            const active = therapyApproaches.includes(approach.id);
            return (
              <button
                key={approach.id}
                type="button"
                onClick={() =>
                  toggleItem(
                    approach.id,
                    therapyApproaches,
                    setTherapyApproaches
                  )
                }
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-50 border-violet-500 text-slate-900 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]/70 dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#0B0F19] dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{approach.label}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                  {approach.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Languages */}
      <div>
        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Languages You Conduct Therapy In
        </span>
        <div className="flex overflow-x-auto snap-x no-scrollbar sm:flex-wrap gap-2 pb-1 sm:pb-0">
          {THERAPIST_LANGUAGE_OPTIONS.map((lang) => {
            const active = languages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => toggleItem(lang, languages, setLanguages)}
                className={`min-h-[36px] snap-start shrink-0 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-violet-50 border-violet-500 text-violet-900 dark:bg-[#A78BFA]/20 dark:border-[#A78BFA]/70 dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-[#0B0F19] dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>
      </div>

      {/* Region, Rate, UPI ID & Live QR Preview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="therapist-region"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            City / Region
          </label>
          <input
            id="therapist-region"
            type="text"
            required
            maxLength={80}
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="e.g., Bengaluru / South India / Online Worldwide"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          />
        </div>
        <div>
          <label
            htmlFor="therapist-fee"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Full Session Fee (INR, 0 = Free / Sliding Scale)
          </label>
          <input
            id="therapist-fee"
            type="number"
            min={0}
            max={25000}
            value={sessionFeeInr}
            onChange={(e) => setSessionFeeInr(Number(e.target.value))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
          />
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 font-mono tabular-nums">
            {sessionFeeInr > 0
              ? `You keep ₹${sessionFeeInr - Math.round((sessionFeeInr * STILLMIND_PLATFORM_FEE_PERCENT) / 100)} (85%) · StillMind fee ₹${Math.round((sessionFeeInr * STILLMIND_PLATFORM_FEE_PERCENT) / 100)} (${STILLMIND_PLATFORM_FEE_PERCENT}%)`
              : 'You set your own rate anytime later in Therapist Desk (0 = free/sliding).'}
          </p>
        </div>
      </div>

      {/* Required UPI ID & Live Payment QR Preview */}
      <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0C111E] p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <label
              htmlFor="therapist-upi-id"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              <QrCode className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
              <span>Your UPI ID for Session Payments (Required)</span>
            </label>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              Clients scan your live UPI QR code before paid video or voice sessions start. You can update this anytime in Therapist Desk.
            </p>
          </div>
        </div>

        <input
          id="therapist-upi-id"
          type="text"
          required
          maxLength={100}
          value={upiId}
          onChange={(e) => setUpiId(e.target.value)}
          placeholder="e.g., ananya@okaxis or name@upi"
          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
        />

        <UpiQrCard
          upiId={upiId}
          payeeName={fullName || 'StillMind Practitioner'}
          amountInr={sessionFeeInr}
          transactionNote="StillMind Therapy Session"
          title="Live UPI QR Code Preview"
          subtitle="Updates automatically from your UPI ID and session fee above."
          compact
        />
      </div>

      <div>
        <label
          htmlFor="therapist-bio"
          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
        >
          Therapeutic Approach &amp; Introduction
        </label>
        <textarea
          id="therapist-bio"
          rows={3}
          required
          maxLength={600}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Describe your training, therapeutic style (e.g., CBT, person-centered, trauma-informed), and how you support recurring continuity..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
        />
      </div>

      {/* Call Modes & Availability */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={supportsVideo}
            onChange={(e) => setSupportsVideo(e.target.checked)}
            className="h-4 w-4 accent-violet-700 dark:accent-[#A78BFA]"
          />
          <span>Accept live Video Calls</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={supportsVoice}
            onChange={(e) => setSupportsVoice(e.target.checked)}
            className="h-4 w-4 accent-violet-700 dark:accent-[#A78BFA]"
          />
          <span>Accept live Voice Calls</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={offersDiscoveryCall}
            onChange={(e) => setOffersDiscoveryCall(e.target.checked)}
            className="h-4 w-4 accent-teal-700 dark:accent-[#5EEAD4]"
          />
          <span>Offer 15-min introductory discovery call</span>
        </label>
        <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={isAvailableNow}
            onChange={(e) => setIsAvailableNow(e.target.checked)}
            className="h-4 w-4 accent-teal-700 dark:accent-[#5EEAD4]"
          />
          <span>Mark me Available Now upon certification</span>
        </label>
      </div>

      {/* Therapist Terms & Conditions */}
      <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800/90 p-4 space-y-3">
        <label
          htmlFor="therapist-terms-checkbox"
          className="flex items-start gap-3 cursor-pointer select-none"
        >
          <input
            id="therapist-terms-checkbox"
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-[#0B0F19] accent-violet-700 dark:accent-[#A78BFA] cursor-pointer shrink-0"
          />
          <span className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            I confirm my licensing/credentials are accurate and accept the{' '}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowTerms((v) => !v);
              }}
              className="font-medium text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] underline underline-offset-4 cursor-pointer"
            >
              Therapist Ethics, Licensing &amp; Privacy Terms
            </button>
            .
          </span>
        </label>

        {showTerms && (
          <ul className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
            <li>
              • Verified Standing: You represent that your stated degree,
              RCI/board registration, and supervised clinical hours are active
              and truthful.
            </li>
            <li>
              • Strict Confidentiality: Client reflection memories shared
              automatically with you at call start are strictly confidential
              clinical context and must never be exported or shared outside care.
            </li>
            <li>
              • Continuity &amp; Duty of Care: Uphold non-abandonment ethics by
              providing appropriate notice, referrals, and crisis escalation
              guidance when needed.
            </li>
          </ul>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
        <span className="text-[11px] text-slate-600 dark:text-slate-400">
          Instant automated credential screening upon submission.
        </span>
        <button
          type="submit"
          disabled={submitting}
          className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-60 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>
            {submitting
              ? 'Verifying Credentials...'
              : 'Verify Credentials & Apply'}
          </span>
        </button>
      </div>
    </form>
  );
}
