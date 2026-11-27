import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { findUserByIdAndUid, getOrCreateUser } from '../db/users.ts';
import { verifySessionToken } from '../server/authCrypto.ts';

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

export async function verifyBearerToken(
  token: string
): Promise<{ dbUser: DbUserRecord; firebaseUser?: DecodedIdToken } | null> {
  if (!token) return null;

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
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const verified = await verifyBearerToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'Unauthorized: Invalid token' });
    }
    req.user = verified.firebaseUser;
    req.dbUser = verified.dbUser;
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
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const verified = await verifyBearerToken(token);
      if (verified) {
        req.user = verified.firebaseUser;
        req.dbUser = verified.dbUser;
      }
    } catch {
      // Leave unauthenticated for guest preview mode
    }
  }
  next();
};
