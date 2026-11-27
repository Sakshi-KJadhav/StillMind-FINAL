import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import { otpVerifications } from './schema.ts';
import { normalizeEmail } from './users.ts';

export type OtpPurpose = 'signup' | 'set_password' | 'reset_password';

export async function createOtpRecord(params: {
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  expiresAt: Date;
}) {
  const normalized = normalizeEmail(params.email);

  await db
    .update(otpVerifications)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(otpVerifications.email, normalized),
        eq(otpVerifications.purpose, params.purpose),
        isNull(otpVerifications.consumedAt)
      )
    );

  const [inserted] = await db
    .insert(otpVerifications)
    .values({
      email: normalized,
      purpose: params.purpose,
      codeHash: params.codeHash,
      attempts: 0,
      expiresAt: params.expiresAt,
    })
    .returning();

  return inserted;
}

export async function getLatestActiveOtp(email: string, purpose: OtpPurpose) {
  const normalized = normalizeEmail(email);
  const [row] = await db
    .select()
    .from(otpVerifications)
    .where(
      and(
        eq(otpVerifications.email, normalized),
        eq(otpVerifications.purpose, purpose),
        isNull(otpVerifications.consumedAt)
      )
    )
    .orderBy(desc(otpVerifications.createdAt))
    .limit(1);

  return row ?? null;
}

export async function incrementOtpAttempts(id: number, currentAttempts: number) {
  await db
    .update(otpVerifications)
    .set({ attempts: currentAttempts + 1 })
    .where(eq(otpVerifications.id, id));
}

export async function consumeOtpRecord(id: number) {
  await db
    .update(otpVerifications)
    .set({ consumedAt: new Date() })
    .where(eq(otpVerifications.id, id));
}
