import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  MailCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import {
  AuthRequestError,
  type AppAuthUser,
  type OtpRequestResult,
} from '../context/AuthContext';

export type AuthModalTab = 'signin' | 'signup' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialTab?: AuthModalTab;
  googleAuthError?: string | null;
  emailOtpConfigured?: boolean;
  onClearAuthError?: () => void;
  onClose: () => void;
  onGoogleSignIn: () => Promise<AppAuthUser | null>;
  onSignInWithEmail: (
    email: string,
    password: string
  ) => Promise<AppAuthUser | null>;
  onRequestSignupOtp: (
    email: string,
    password: string
  ) => Promise<OtpRequestResult>;
  onVerifySignupOtp: (params: {
    email: string;
    otp: string;
    password: string;
  }) => Promise<AppAuthUser>;
  onRequestResetOtp: (email: string) => Promise<OtpRequestResult>;
  onVerifyResetOtp: (params: {
    email: string;
    otp: string;
    newPassword: string;
  }) => Promise<AppAuthUser>;
  onSuccess: () => void;
}

export function AuthModal({
  open,
  initialTab = 'signin',
  googleAuthError = null,
  emailOtpConfigured = true,
  onClearAuthError,
  onClose,
  onGoogleSignIn,
  onSignInWithEmail,
  onRequestSignupOtp,
  onVerifySignupOtp,
  onRequestResetOtp,
  onVerifyResetOtp,
  onSuccess,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpRequested, setOtpRequested] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<'email' | 'preview' | null>(
    null
  );
  const [deliveryWarning, setDeliveryWarning] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setErrorCode(null);
      setOtp('');
      setOtpRequested(false);
      setPreviewOtp(null);
      setDeliveryMode(null);
      setDeliveryWarning(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => {
      setResendCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  if (!open) return null;

  const hasMinLength = password.length >= 8;
  const hasLetterAndSymbolOrNum =
    /[a-zA-Z]/.test(password) &&
    /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  const switchTab = (next: AuthModalTab) => {
    setTab(next);
    setError(null);
    setErrorCode(null);
    onClearAuthError?.();
    setPassword('');
    setConfirmPassword('');
    setOtp('');
    setOtpRequested(false);
    setPreviewOtp(null);
    setDeliveryMode(null);
    setDeliveryWarning(null);
  };

  const handleGoogleClick = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setErrorCode(null);
    onClearAuthError?.();
    try {
      const signedUser = await onGoogleSignIn();
      if (signedUser) {
        onSuccess();
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to sign in with Google.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setErrorCode(null);
    onClearAuthError?.();
    setBusy(true);
    try {
      const signed = await onSignInWithEmail(email, password);
      if (signed) {
        onSuccess();
      }
    } catch (err: unknown) {
      setErrorCode(err instanceof AuthRequestError ? (err.code ?? null) : null);
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestSignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setErrorCode(null);
    onClearAuthError?.();
    if (!hasMinLength || !hasLetterAndSymbolOrNum) {
      setError(
        'Password must be at least 8 characters with a letter and a number or symbol.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await onRequestSignupOtp(email, password);
      setOtpRequested(true);
      setDeliveryMode(res.delivery);
      setDeliveryWarning(res.deliveryWarning ?? null);
      setPreviewOtp(res.previewOtp ?? null);
      setResendCooldown(30);
    } catch (err: unknown) {
      setErrorCode(err instanceof AuthRequestError ? (err.code ?? null) : null);
      setError(
        err instanceof Error ? err.message : 'Could not send verification OTP.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit OTP verification code.');
      return;
    }

    setBusy(true);
    try {
      await onVerifySignupOtp({
        email,
        otp: otp.trim(),
        password,
      });
      onSuccess();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not verify OTP code.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRequestResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setErrorCode(null);
    setBusy(true);
    try {
      const res = await onRequestResetOtp(email);
      setOtpRequested(true);
      setDeliveryMode(res.delivery);
      setDeliveryWarning(res.deliveryWarning ?? null);
      setPreviewOtp(res.previewOtp ?? null);
      setResendCooldown(30);
    } catch (err: unknown) {
      setErrorCode(err instanceof AuthRequestError ? (err.code ?? null) : null);
      setError(
        err instanceof Error ? err.message : 'Could not send reset OTP.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit OTP verification code.');
      return;
    }
    if (!hasMinLength || !hasLetterAndSymbolOrNum) {
      setError(
        'Password must be at least 8 characters with a letter and a number or symbol.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await onVerifyResetOtp({
        email,
        otp: otp.trim(),
        newPassword: password,
      });
      onSuccess();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not reset password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 dark:bg-[#070A12]/85 backdrop-blur-md overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800/90 shadow-2xl p-6 sm:p-7 relative my-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-4 right-4 w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-5">
          <StillMindLogo size="sm" />
          <h2
            id="auth-modal-title"
            className="font-display text-2xl font-medium text-slate-900 dark:text-slate-100 mt-4 tracking-tight"
          >
            {tab === 'signin'
              ? 'Login to StillMind'
              : tab === 'signup'
                ? 'Set your password & verify OTP'
                : 'Set or reset password via OTP'}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {tab === 'signin'
              ? 'Enter your email & password below, or sign in directly with Google.'
              : tab === 'signup'
                ? 'Set your password during sign-up and verify your email with a 6-digit OTP.'
                : 'We will send a 6-digit OTP to your registered email so you can set or update your password.'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800/90 mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signin' || tab === 'reset'}
            onClick={() => switchTab('signin')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'signin' || tab === 'reset'
                ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] shadow-sm'
                : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signup'}
            onClick={() => switchTab('signup')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'signup'
                ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] shadow-sm'
                : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Login Tab: Direct Google OR Email + Password + Forgot Password */}
        {tab === 'signin' && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleClick}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-teal-300 bg-teal-50/70 hover:bg-teal-100/70 text-slate-900 dark:border-[#5EEAD4]/40 dark:bg-[#0D1322] dark:hover:bg-slate-800/70 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
              <span>Directly Sign in with Google</span>
            </button>

            {googleAuthError && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
              >
                {googleAuthError}
              </p>
            )}

            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] text-slate-500">
                or login with password
              </span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

            <form onSubmit={handleSignInSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-signin-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Email address
                </label>
                <input
                  id="auth-signin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="auth-signin-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchTab('reset')}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="auth-signin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div role="alert" className="space-y-2">
                  <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                    {error}
                  </p>
                  {errorCode === 'NO_PASSWORD_SET' &&
                    (emailOtpConfigured ? (
                      <button
                        type="button"
                        onClick={() => switchTab('reset')}
                        className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                      >
                        Set a password via 6-digit OTP →
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGoogleClick()}
                        className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                      >
                        Sign in with Google now →
                      </button>
                    ))}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-60 font-semibold text-sm transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{busy ? 'Signing in...' : 'Login with Password'}</span>
              </button>
            </form>
          </div>
        )}

        {/* Create Account (Enter Password during Sign-Up + 6-Digit OTP) */}
        {tab === 'signup' && !otpRequested && (
          <div className="space-y-4">
            <form onSubmit={handleRequestSignupOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-signup-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Email address
                </label>
                <input
                  id="auth-signup-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-signup-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Enter Password
                </label>
                <div className="relative">
                  <input
                    id="auth-signup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="At least 8 characters"
                    className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  <div
                    className={`flex items-center gap-1.5 ${
                      hasMinLength
                        ? 'text-teal-700 dark:text-[#5EEAD4]'
                        : 'text-slate-500'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>At least 8 characters</span>
                  </div>
                  <div
                    className={`flex items-center gap-1.5 ${
                      hasLetterAndSymbolOrNum
                        ? 'text-teal-700 dark:text-[#5EEAD4]'
                        : 'text-slate-500'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Includes a letter plus a number or symbol</span>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-signup-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="auth-signup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Re-enter your password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                />
                {confirmPassword.length > 0 && !passwordsMatch && (
                  <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                    Passwords do not match yet.
                  </p>
                )}
              </div>

              {error && (
                <div role="alert" className="space-y-2">
                  <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                    {error}
                  </p>
                  {errorCode === 'ACCOUNT_EXISTS_GOOGLE' &&
                    (emailOtpConfigured ? (
                      <button
                        type="button"
                        onClick={() => switchTab('reset')}
                        className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                      >
                        Set password via 6-digit OTP →
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGoogleClick()}
                        className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                      >
                        Sign in with Google now →
                      </button>
                    ))}
                  {errorCode === 'ACCOUNT_EXISTS_PASSWORD' && (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => switchTab('signin')}
                        className="font-semibold text-violet-700 dark:text-[#A78BFA] underline underline-offset-4 cursor-pointer"
                      >
                        Go to Login
                      </button>
                      {emailOtpConfigured ? (
                        <button
                          type="button"
                          onClick={() => switchTab('reset')}
                          className="font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                        >
                          Reset Password via OTP
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGoogleClick()}
                          className="font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                        >
                          Sign in with Google
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {googleAuthError && (
                <p
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
                >
                  {googleAuthError}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-60 font-semibold text-sm transition-colors cursor-pointer"
              >
                <MailCheck className="w-4 h-4" />
                <span>
                  {busy
                    ? emailOtpConfigured
                      ? 'Sending OTP...'
                      : 'Generating code...'
                    : emailOtpConfigured
                      ? 'Send 6-Digit Verification OTP'
                      : 'Generate 6-Digit Verification Code'}
                </span>
              </button>
            </form>
          </div>
        )}

        {/* Verify Signup OTP Step */}
        {tab === 'signup' && otpRequested && (
          <form onSubmit={handleVerifySignupSubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-2">
              <div className="flex items-center gap-2 font-medium text-teal-700 dark:text-[#5EEAD4]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {deliveryMode === 'email'
                    ? `Verification OTP sent to ${email}`
                    : `On-screen verification code ready for ${email}`}
                </span>
              </div>
              {deliveryMode !== 'email' && (
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {deliveryWarning
                    ? deliveryWarning
                    : "Email sending isn't configured on this server yet, so no email was sent to your inbox. Use the code below to verify:"}
                </p>
              )}
              {previewOtp && (
                <div className="pt-1 flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800 px-3 py-2">
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      6-Digit Verification Code
                    </span>
                    <span className="font-mono text-base font-bold text-slate-950 dark:text-white tracking-[0.28em]">
                      {previewOtp}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtp(previewOtp);
                      setError(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#7CF2DF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Fill code
                  </button>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="auth-signup-otp"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Enter 6-Digit OTP Code
              </label>
              <input
                id="auth-signup-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="123456"
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-center font-mono text-lg tracking-[0.35em] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || otp.trim().length !== 6}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-600 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#7CF2DF] dark:text-[#0B0F19] disabled:opacity-50 font-semibold text-sm transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{busy ? 'Verifying...' : 'Verify OTP & Sign In'}</span>
            </button>

            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
              <button
                type="button"
                onClick={() => {
                  setOtpRequested(false);
                  setOtp('');
                  setError(null);
                }}
                className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                Change email / password
              </button>
              <button
                type="button"
                disabled={busy || resendCooldown > 0}
                onClick={(e) => void handleRequestSignupOtp(e)}
                className="text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] disabled:text-slate-400 dark:disabled:text-slate-500 transition-colors cursor-pointer"
              >
                {resendCooldown > 0
                  ? `Resend in ${resendCooldown}s`
                  : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* Forgot Password Tab (Sends 6-Digit OTP to Email Account or Directs Google Accounts) */}
        {tab === 'reset' && (
          <div className="space-y-4">
            {!emailOtpConfigured && !otpRequested && (
              <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <p>
                  Email delivery for password-reset OTPs is not enabled on this
                  live server yet. If your account is linked to Google, sign in
                  with Google below—then set or change your password anytime in{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Account → Profile &amp; Security
                  </span>
                  .
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleClick}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-teal-300 bg-teal-50/70 hover:bg-teal-100/70 text-slate-900 dark:border-[#5EEAD4]/40 dark:bg-[#0D1322] dark:hover:bg-slate-800/70 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>Sign in with Google directly</span>
                </button>
              </div>
            )}

            {googleAuthError && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
              >
                {googleAuthError}
              </p>
            )}

            {(emailOtpConfigured || otpRequested) && (
              <form
                onSubmit={
                  otpRequested ? handleVerifyResetSubmit : handleRequestResetOtp
                }
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor="auth-reset-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Registered Email Address
                  </label>
                  <input
                    id="auth-reset-email"
                    type="email"
                    required
                    disabled={otpRequested}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:opacity-60 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                  />
                </div>

                {otpRequested && (
                  <>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-2">
                      <div className="flex items-center gap-2 font-medium text-teal-700 dark:text-[#5EEAD4]">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>
                          {deliveryMode === 'email'
                            ? `6-digit OTP sent to ${email}`
                            : `On-screen reset code ready for ${email}`}
                        </span>
                      </div>
                      {deliveryMode !== 'email' && deliveryWarning && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                          {deliveryWarning}
                        </p>
                      )}
                      {previewOtp && (
                        <div className="pt-1 flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800 px-3 py-2">
                          <span className="font-mono text-base font-bold text-slate-950 dark:text-white tracking-[0.28em]">
                            {previewOtp}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setOtp(previewOtp);
                              setError(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#7CF2DF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                          >
                            Fill code
                          </button>
                        </div>
                      )}
                    </div>

                  <div>
                    <label
                      htmlFor="auth-reset-otp"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Enter 6-Digit OTP Code
                    </label>
                    <input
                      id="auth-reset-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otp}
                      onChange={(e) => {
                        setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                        setError(null);
                      }}
                      placeholder="123456"
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-center font-mono text-lg tracking-[0.35em] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-reset-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="auth-reset-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setError(null);
                        }}
                        placeholder="At least 8 characters"
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={
                          showPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    <div className="mt-2 space-y-1 text-[11px]">
                      <div
                        className={`flex items-center gap-1.5 ${
                          hasMinLength
                            ? 'text-teal-700 dark:text-[#5EEAD4]'
                            : 'text-slate-500'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>At least 8 characters</span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 ${
                          hasLetterAndSymbolOrNum
                            ? 'text-teal-700 dark:text-[#5EEAD4]'
                            : 'text-slate-500'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Includes a letter plus a number or symbol</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-reset-confirm"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="auth-reset-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setError(null);
                      }}
                      placeholder="Re-enter new password"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                    />
                  </div>
                </>
              )}

              {error && (
                <div role="alert" className="space-y-2">
                  <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                    {error}
                  </p>
                  {errorCode === 'EMAIL_DELIVERY_UNCONFIGURED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleClick}
                      className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                    >
                      Sign in with Google instead →
                    </button>
                  )}
                </div>
              )}

              {emailOtpConfigured || otpRequested ? (
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-60 font-semibold text-sm transition-colors cursor-pointer"
                >
                  <MailCheck className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Please wait...'
                      : otpRequested
                        ? 'Verify OTP & Reset Password'
                        : 'Send Reset OTP to Email'}
                  </span>
                </button>
              ) : null}

                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
                  <button
                    type="button"
                    onClick={() => switchTab('signin')}
                    className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    Back to Login
                  </button>
                  {otpRequested && (
                    <button
                      type="button"
                      disabled={busy || resendCooldown > 0}
                      onClick={(e) => void handleRequestResetOtp(e)}
                      className="text-teal-700 hover:text-teal-900 dark:text-[#5EEAD4] dark:hover:text-[#99F6E4] disabled:text-slate-400 dark:disabled:text-slate-500 transition-colors cursor-pointer"
                    >
                      {resendCooldown > 0
                        ? `Resend in ${resendCooldown}s`
                        : 'Resend OTP'}
                    </button>
                  )}
                </div>
              </form>
            )}

            {!emailOtpConfigured && !otpRequested && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => switchTab('signin')}
                  className="text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Back to Login
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
