import crypto from 'crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users, userSessions } from './schema.ts';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  emailVerified = false
) {
  const normalized = normalizeEmail(email);

  try {
    const [byUid] = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    if (byUid) {
      const [updated] = await db
        .update(users)
        .set({
          email: normalized || byUid.email,
          displayName: displayName ?? byUid.displayName,
          emailVerified: byUid.emailVerified || emailVerified,
        })
        .where(eq(users.id, byUid.id))
        .returning();
      return updated;
    }

    if (normalized && emailVerified) {
      const [byEmail] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${normalized}`)
        .limit(1);

      if (byEmail) {
        const [linked] = await db
          .update(users)
          .set({
            uid,
            email: normalized,
            displayName: displayName ?? byEmail.displayName,
            emailVerified: true,
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        return linked;
      }
    }

    const [inserted] = await db
      .insert(users)
      .values({
        uid,
        email: normalized,
        displayName: displayName ?? null,
        emailVerified,
      })
      .returning();

    return inserted;
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function findUserByEmail(email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalized}`)
    .limit(1);
  return row ?? null;
}

export async function findUserByIdAndUid(id: number, uid: string) {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  if (!row || row.uid !== uid) return null;
  return row;
}

export async function createPasswordUser(params: {
  email: string;
  passwordHash: string;
  displayName?: string | null;
}) {
  const normalized = normalizeEmail(params.email);
  const uid = `sm_${crypto.randomUUID()}`;

  const [inserted] = await db
    .insert(users)
    .values({
      uid,
      email: normalized,
      displayName: params.displayName?.trim() || null,
      passwordHash: params.passwordHash,
      emailVerified: true,
    })
    .returning();

  return inserted;
}

export async function updateUserPassword(userId: number, passwordHash: string) {
  const [updated] = await db
    .update(users)
    .set({
      passwordHash,
      emailVerified: true,
    })
    .where(eq(users.id, userId))
    .returning();

  return updated ?? null;
}

export async function setUserReflectionConsent(userId: number, accepted: boolean) {
  const [updated] = await db
    .update(users)
    .set({
      reflectionShareConsent: accepted,
      reflectionShareConsentAt: accepted ? new Date() : null,
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      reflectionShareConsent: users.reflectionShareConsent,
    });

  return updated ?? null;
}

export async function createUserSession(params: {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
}) {
  const [inserted] = await db
    .insert(userSessions)
    .values({
      userId: params.userId,
      tokenHash: params.tokenHash,
      expiresAt: params.expiresAt,
    })
    .returning();
  return inserted;
}

export async function findUserBySessionTokenHash(tokenHash: string) {
  const now = new Date();
  const [row] = await db
    .select({
      user: users,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        gt(userSessions.expiresAt, now)
      )
    )
    .limit(1);
  return row?.user ?? null;
}

export async function deleteUserSessionByTokenHash(tokenHash: string) {
  await db.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
}
