import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  provider: 'google' | 'password';
  emailVerified: boolean;
  hasPassword: boolean;
  isPlatformAdmin?: boolean;
}

export interface OtpRequestResult {
  sent: boolean;
  delivery: 'email' | 'preview';
  expiresInSeconds: number;
  deliveryWarning?: string;
  previewOtp?: string;
}

export class AuthRequestError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AuthRequestError';
    this.code = code;
  }
}

interface AuthContextValue {
  user: AppAuthUser | null;
  loading: boolean;
  authError: string | null;
  emailOtpConfigured: boolean;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<AppAuthUser | null>;
  signInWithEmail: (
    email: string,
    password: string
  ) => Promise<AppAuthUser | null>;
  requestSignupOtp: (
    email: string,
    password: string
  ) => Promise<OtpRequestResult>;
  verifySignupOtp: (params: {
    email: string;
    otp: string;
    password: string;
    displayName?: string;
  }) => Promise<AppAuthUser>;
  requestResetOtp: (email: string) => Promise<OtpRequestResult>;
  verifyResetOtp: (params: {
    email: string;
    otp: string;
    newPassword: string;
  }) => Promise<AppAuthUser>;
  requestAccountPasswordOtp: () => Promise<OtpRequestResult>;
  verifyAccountSetPassword: (params: {
    otp: string;
    newPassword: string;
  }) => Promise<void>;
  refreshAccountStatus: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    if (res.status === 404) {
      throw new AuthRequestError(
        'Backend server not found on this host (404). StillMind requires its full-stack Node/Cloud Run server (not static-only hosting like Vercel) for login, database storage, and live calls.',
        'API_UNAVAILABLE'
      );
    }
    throw new AuthRequestError('Unexpected server response.');
  }
  if (!res.ok) {
    const code = typeof parsed.code === 'string' ? parsed.code : undefined;
    throw new AuthRequestError(
      typeof parsed.error === 'string'
        ? parsed.error
        : 'Request failed. Please try again.',
      code
    );
  }
  return parsed as T;
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : '';

  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'Google sign-in pop-up was blocked by your browser. Please allow pop-ups, open the app in a new tab, or use Login with Password / OTP.';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    msg.includes('popup-closed-by-user') ||
    msg.includes('cancelled-popup-request')
  ) {
    return 'Google sign-in pop-up was closed before finishing. If your browser blocked the pop-up window, allow pop-ups or sign in with Email & Password below.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    msg.includes('unauthorized-domain')
  ) {
    return 'Google Sign-In is not authorized on this preview domain. Please use Email & Password or OTP login.';
  }
  if (
    code === 'auth/operation-not-allowed' ||
    msg.includes('operation-not-allowed')
  ) {
    return 'Google Sign-In is not enabled right now. Please sign in with Email & Password or OTP.';
  }
  if (
    code === 'auth/network-request-failed' ||
    msg.includes('network-request-failed')
  ) {
    return 'Network error while connecting to Google Sign-In. Please check your connection and try again.';
  }
  if (
    code === 'auth/account-exists-with-different-credential' ||
    msg.includes('account-exists-with-different-credential')
  ) {
    return 'An account already exists with this email. Sign in with your password or reset it via OTP.';
  }
  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('operation-not-supported-in-this-environment')
  ) {
    return 'Google Sign-In pop-up is restricted in this embedded browser view. Please open the site in a full browser tab or log in with Email & Password below.';
  }
  if (code === 'auth/internal-error' || msg.includes('internal-error')) {
    return 'Google Sign-In encountered a temporary browser/popup error. Allow pop-ups for this site or sign in with Email & Password below.';
  }
  return msg || 'Unable to sign in with Google. Please try again or use Email & Password.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [passwordUser, setPasswordUser] = useState<AppAuthUser | null>(null);
  const [accountMeta, setAccountMeta] = useState<{
    emailVerified: boolean;
    hasPassword: boolean;
    isPlatformAdmin: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [emailOtpConfigured, setEmailOtpConfigured] = useState(true);

  // Bearer token kept strictly in React memory (never localStorage/sessionStorage), backed by HttpOnly session cookie
  const customTokenRef = useRef<string | null>(null);
  const googleInFlightRef = useRef<Promise<AppAuthUser | null> | null>(null);

  const fetchAccountMeta = useCallback(
    async (token: string, surfaceErrors = false) => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'include',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          if (surfaceErrors) {
            const errBody = await res.json().catch(() => ({}));
            const msg =
              typeof errBody?.error === 'string'
                ? errBody.error
                : 'Could not verify your session with the server. Please try again.';
            setAuthError(msg);
          }
          return null;
        }
        const data = (await res.json()) as {
          user?: {
            emailVerified?: boolean;
            hasPassword?: boolean;
            isPlatformAdmin?: boolean;
          };
        };
        if (data.user) {
          const meta = {
            emailVerified: Boolean(data.user.emailVerified),
            hasPassword: Boolean(data.user.hasPassword),
            isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
          };
          setAccountMeta(meta);
          return meta;
        }
        return null;
      } catch {
        if (surfaceErrors) {
          setAuthError(
            'Unable to reach StillMind server right now. Please check your connection and try again.'
          );
        }
        return null;
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    let firebaseResolved = false;
    let cookieResolved = false;

    const maybeFinishLoading = () => {
      if (mounted && firebaseResolved && cookieResolved) {
        setLoading(false);
      }
    };

    // Check health/capabilities (email OTP availability) quietly
    fetch('/api/health', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data && typeof data.emailOtpConfigured === 'boolean') {
          setEmailOtpConfigured(data.emailOtpConfigured);
        }
      })
      .catch(() => {
        // Non-fatal capability check
      });

    // Hydrate persistent HttpOnly cookie session on page load/reload without triggering 401 errors
    (async () => {
      try {
        const res = await fetch('/api/auth/session', {
          credentials: 'include',
        });
        if (res.ok && mounted && !auth.currentUser) {
          const data = (await res.json()) as {
            authenticated?: boolean;
            token?: string;
            user?: {
              uid: string;
              email: string;
              displayName: string | null;
              emailVerified: boolean;
              hasPassword: boolean;
              isPlatformAdmin?: boolean;
            } | null;
          };
          if (data.authenticated && data.user) {
            if (typeof data.token === 'string' && data.token) {
              customTokenRef.current = data.token;
            }
            setPasswordUser({
              uid: data.user.uid,
              email: data.user.email,
              displayName: data.user.displayName,
              provider: 'password',
              emailVerified: Boolean(data.user.emailVerified),
              hasPassword: Boolean(data.user.hasPassword),
              isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
            });
            setAccountMeta({
              emailVerified: Boolean(data.user.emailVerified),
              hasPassword: Boolean(data.user.hasPassword),
              isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
            });
          }
        }
      } catch {
        // Non-fatal session hydration check
      } finally {
        cookieResolved = true;
        maybeFinishLoading();
      }
    })();

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!mounted) return;
      setFirebaseUser(nextUser);
      if (nextUser) {
        customTokenRef.current = null;
        setPasswordUser(null);
      } else if (!customTokenRef.current) {
        setAccountMeta(null);
      }
      firebaseResolved = true;
      maybeFinishLoading();

      if (nextUser) {
        void nextUser
          .getIdToken()
          .then((token) => (mounted ? fetchAccountMeta(token) : null))
          .catch(() => {
            // Non-fatal
          });
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [fetchAccountMeta]);

  const user: AppAuthUser | null = firebaseUser
    ? {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        provider: 'google',
        emailVerified: accountMeta?.emailVerified ?? firebaseUser.emailVerified,
        hasPassword: accountMeta?.hasPassword ?? false,
        isPlatformAdmin: accountMeta?.isPlatformAdmin ?? false,
      }
    : passwordUser;

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const getIdToken = useCallback(async () => {
    if (customTokenRef.current) {
      return customTokenRef.current;
    }
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  }, []);

  const refreshAccountStatus = useCallback(async () => {
    const token = await getIdToken();
    if (token) {
      await fetchAccountMeta(token);
    }
  }, [fetchAccountMeta, getIdToken]);

  const signInWithGoogle = async (): Promise<AppAuthUser | null> => {
    if (googleInFlightRef.current) {
      return googleInFlightRef.current;
    }
    setAuthError(null);
    const run = (async () => {
      try {
        const cred = await signInWithPopup(auth, googleAuthProvider);
        customTokenRef.current = null;
        setPasswordUser(null);
        const token = await cred.user.getIdToken();
        const meta = await fetchAccountMeta(token, true);
        return {
          uid: cred.user.uid,
          email: cred.user.email,
          displayName: cred.user.displayName,
          provider: 'google' as const,
          emailVerified: meta?.emailVerified ?? cred.user.emailVerified,
          hasPassword: meta?.hasPassword ?? false,
          isPlatformAdmin: meta?.isPlatformAdmin ?? false,
        };
      } catch (err: unknown) {
        setAuthError(formatFirebaseAuthError(err));
        return null;
      } finally {
        googleInFlightRef.current = null;
      }
    })();
    googleInFlightRef.current = run;
    return run;
  };

  const signInWithEmail = async (
    email: string,
    password: string
  ): Promise<AppAuthUser | null> => {
    setAuthError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email, password }),
    });
    const data = await parseJsonResponse<{
      token: string;
      user: {
        uid: string;
        email: string;
        displayName: string | null;
        emailVerified: boolean;
        hasPassword: boolean;
        isPlatformAdmin?: boolean;
      };
    }>(res);

    customTokenRef.current = data.token;
    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    });
    return nextUser;
  };

  const requestSignupOtp = async (
    email: string,
    password: string
  ): Promise<OtpRequestResult> => {
    setAuthError(null);
    const res = await fetch('/api/auth/register/request-otp', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email, password }),
    });
    return await parseJsonResponse<OtpRequestResult>(res);
  };

  const verifySignupOtp = async (params: {
    email: string;
    otp: string;
    password: string;
    displayName?: string;
  }): Promise<AppAuthUser> => {
    setAuthError(null);
    const res = await fetch('/api/auth/register/verify', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });
    const data = await parseJsonResponse<{
      token: string;
      user: {
        uid: string;
        email: string;
        displayName: string | null;
        emailVerified: boolean;
        hasPassword: boolean;
        isPlatformAdmin?: boolean;
      };
    }>(res);

    customTokenRef.current = data.token;
    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    });
    return nextUser;
  };

  const requestResetOtp = async (email: string): Promise<OtpRequestResult> => {
    setAuthError(null);
    const res = await fetch('/api/auth/reset/request-otp', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email }),
    });
    return await parseJsonResponse<OtpRequestResult>(res);
  };

  const verifyResetOtp = async (params: {
    email: string;
    otp: string;
    newPassword: string;
  }): Promise<AppAuthUser> => {
    setAuthError(null);
    const res = await fetch('/api/auth/reset/verify', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });
    const data = await parseJsonResponse<{
      token: string;
      user: {
        uid: string;
        email: string;
        displayName: string | null;
        emailVerified: boolean;
        hasPassword: boolean;
        isPlatformAdmin?: boolean;
      };
    }>(res);

    customTokenRef.current = data.token;
    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
      isPlatformAdmin: Boolean(data.user.isPlatformAdmin),
    });
    return nextUser;
  };

  const requestAccountPasswordOtp = async (): Promise<OtpRequestResult> => {
    const token = await getIdToken();
    const res = await fetch('/api/auth/password/request-otp', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    return await parseJsonResponse<OtpRequestResult>(res);
  };

  const verifyAccountSetPassword = async (params: {
    otp: string;
    newPassword: string;
  }): Promise<void> => {
    const token = await getIdToken();
    const res = await fetch('/api/auth/password/set', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });
    await parseJsonResponse<{ updated: boolean }>(res);
    setAccountMeta((prev) => ({
      emailVerified: true,
      hasPassword: true,
      isPlatformAdmin: prev?.isPlatformAdmin ?? false,
    }));
    setPasswordUser((prev) =>
      prev ? { ...prev, emailVerified: true, hasPassword: true } : prev
    );
  };

  const signOutUser = async () => {
    setAuthError(null);
    const token = customTokenRef.current;
    customTokenRef.current = null;
    setPasswordUser(null);
    setAccountMeta(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
    } catch {
      // Non-fatal logout cleanup
    }
    if (auth.currentUser) {
      await signOut(auth);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        emailOtpConfigured,
        clearAuthError,
        signInWithGoogle,
        signInWithEmail,
        requestSignupOtp,
        verifySignupOtp,
        requestResetOtp,
        verifyResetOtp,
        requestAccountPasswordOtp,
        verifyAccountSetPassword,
        refreshAccountStatus,
        signOutUser,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
