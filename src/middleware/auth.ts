import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  findUserByIdAndUid,
  findUserBySessionTokenHash,
  getOrCreateUser,
} from '../db/users.ts';
import {
  hashSessionToken,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../server/authCrypto.ts';

export interface DbUserRecord {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  hasPassword: boolean;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
  authSource?: 'bearer' | 'cookie';
  sessionToken?: string;
}

function toDbUserRecord(row: {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  passwordHash?: string | null;
}): DbUserRecord {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    emailVerified: row.emailVerified,
    hasPassword: Boolean(row.passwordHash),
  };
}

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIndex + 1).trim());
      } catch {
        return part.slice(eqIndex + 1).trim();
      }
    }
  }
  return null;
}

export function extractRequestAuthToken(req: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      return { token, source: 'bearer' };
    }
  }

  const cookieToken = parseCookieValue(
    req.headers.cookie,
    SESSION_COOKIE_NAME
  );
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }

  return { token: null, source: null };
}

function isCsrfSafeForCookieAuth(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const requestedWith = req.headers['x-requested-with'];
  if (typeof requestedWith === 'string' && requestedWith === 'XMLHttpRequest') {
    return true;
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : null;
  const expectedHost = forwardedHost || req.headers.host || null;
  const originHeader =
    typeof req.headers.origin === 'string' ? req.headers.origin : null;

  if (originHeader && expectedHost) {
    try {
      const originHost = new URL(originHeader).host;
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }

  return false;
}

export async function verifyBearerToken(
  token: string
): Promise<{ dbUser: DbUserRecord; firebaseUser?: DecodedIdToken } | null> {
  if (!token) return null;

  if (token.startsWith('sm2.')) {
    const row = await findUserBySessionTokenHash(hashSessionToken(token));
    if (!row) return null;
    return { dbUser: toDbUserRecord(row) };
  }

  if (token.startsWith('sm1.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const row = await findUserByIdAndUid(payload.sub, payload.uid);
    if (!row) return null;
    return { dbUser: toDbUserRecord(row) };
  }

  const decodedToken = await adminAuth.verifyIdToken(token);
  const row = await getOrCreateUser(
    decodedToken.uid,
    decodedToken.email ?? '',
    typeof decodedToken.name === 'string' ? decodedToken.name : null,
    Boolean(decodedToken.email_verified)
  );
  return { dbUser: toDbUserRecord(row), firebaseUser: decodedToken };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const { token, source } = extractRequestAuthToken(req);
  if (!token || !source) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  if (source === 'cookie' && !isCsrfSafeForCookieAuth(req)) {
    return res.status(403).json({ error: 'Forbidden: Cross-origin check failed' });
  }

  try {
    const verified = await verifyBearerToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'Unauthorized: Invalid token' });
    }
    req.user = verified.firebaseUser;
    req.dbUser = verified.dbUser;
    req.authSource = source;
    req.sessionToken = token;
    next();
  } catch (error) {
    console.error('Error verifying auth token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const { token, source } = extractRequestAuthToken(req);
  if (token && source) {
    if (source === 'bearer' || isCsrfSafeForCookieAuth(req)) {
      try {
        const verified = await verifyBearerToken(token);
        if (verified) {
          req.user = verified.firebaseUser;
          req.dbUser = verified.dbUser;
          req.authSource = source;
          req.sessionToken = token;
        }
      } catch {
        // Leave unauthenticated for guest preview mode
      }
    }
  }
  next();
};
