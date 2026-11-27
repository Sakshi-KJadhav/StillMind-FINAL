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
}

export interface OtpRequestResult {
  sent: boolean;
  delivery: 'email' | 'preview';
  expiresInSeconds: number;
  previewOtp?: string;
}

interface AuthContextValue {
  user: AppAuthUser | null;
  loading: boolean;
  authError: string | null;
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
    throw new Error('Unexpected server response.');
  }
  if (!res.ok) {
    throw new Error(
      typeof parsed.error === 'string'
        ? parsed.error
        : 'Request failed. Please try again.'
    );
  }
  return parsed as T;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [passwordUser, setPasswordUser] = useState<AppAuthUser | null>(null);
  const [accountMeta, setAccountMeta] = useState<{
    emailVerified: boolean;
    hasPassword: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Custom non-Firebase Bearer token is kept strictly in React memory (never localStorage/sessionStorage)
  const customTokenRef = useRef<string | null>(null);

  const fetchAccountMeta = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        user?: { emailVerified?: boolean; hasPassword?: boolean };
      };
      if (data.user) {
        setAccountMeta({
          emailVerified: Boolean(data.user.emailVerified),
          hasPassword: Boolean(data.user.hasPassword),
        });
      }
    } catch {
      // Non-fatal metadata fetch
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setFirebaseUser(nextUser);
      if (nextUser) {
        customTokenRef.current = null;
        setPasswordUser(null);
        try {
          const token = await nextUser.getIdToken();
          await fetchAccountMeta(token);
        } catch {
          // Non-fatal
        }
      } else if (!customTokenRef.current) {
        setAccountMeta(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [fetchAccountMeta]);

  const user: AppAuthUser | null = firebaseUser
    ? {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        provider: 'google',
        emailVerified: accountMeta?.emailVerified ?? firebaseUser.emailVerified,
        hasPassword: accountMeta?.hasPassword ?? false,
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
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      customTokenRef.current = null;
      setPasswordUser(null);
      const token = await cred.user.getIdToken();
      await fetchAccountMeta(token);
      return {
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
        provider: 'google',
        emailVerified: cred.user.emailVerified,
        hasPassword: accountMeta?.hasPassword ?? false,
      };
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
      return null;
    }
  };

  const signInWithEmail = async (
    email: string,
    password: string
  ): Promise<AppAuthUser | null> => {
    setAuthError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
      };
    }>(res);

    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    customTokenRef.current = data.token;
    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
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
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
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
      };
    }>(res);

    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    customTokenRef.current = data.token;
    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
    });
    return nextUser;
  };

  const requestResetOtp = async (email: string): Promise<OtpRequestResult> => {
    setAuthError(null);
    const res = await fetch('/api/auth/reset/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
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
      };
    }>(res);

    if (auth.currentUser) {
      await signOut(auth).catch(() => undefined);
    }

    customTokenRef.current = data.token;
    const nextUser: AppAuthUser = {
      uid: data.user.uid,
      email: data.user.email,
      displayName: data.user.displayName,
      provider: 'password',
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
    };
    setPasswordUser(nextUser);
    setAccountMeta({
      emailVerified: data.user.emailVerified,
      hasPassword: data.user.hasPassword,
    });
    return nextUser;
  };

  const requestAccountPasswordOtp = async (): Promise<OtpRequestResult> => {
    const token = await getIdToken();
    if (!token) {
      throw new Error('Please sign in first.');
    }
    const res = await fetch('/api/auth/password/request-otp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
    return await parseJsonResponse<OtpRequestResult>(res);
  };

  const verifyAccountSetPassword = async (params: {
    otp: string;
    newPassword: string;
  }): Promise<void> => {
    const token = await getIdToken();
    if (!token) {
      throw new Error('Please sign in first.');
    }
    const res = await fetch('/api/auth/password/set', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    await parseJsonResponse<{ updated: boolean }>(res);
    setAccountMeta({ emailVerified: true, hasPassword: true });
    setPasswordUser((prev) =>
      prev ? { ...prev, emailVerified: true, hasPassword: true } : prev
    );
  };

  const signOutUser = async () => {
    setAuthError(null);
    customTokenRef.current = null;
    setPasswordUser(null);
    setAccountMeta(null);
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
