import crypto from 'crypto';
import type { OtpPurpose } from '../db/otp.ts';
import { normalizeEmail } from '../db/users.ts';

const RUNTIME_AUTH_SECRET =
  process.env.AUTH_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const SESSION_TOKEN_PREFIX = 'sm1';
export const SESSION_COOKIE_NAME = 'sm_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const MAX_OTP_ATTEMPTS = 5;
export const OTP_TTL_SECONDS = 600;

export interface SessionTokenPayload {
  sub: number;
  uid: string;
  email: string;
  exp: number;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return 'Password must include at least one letter and one number or symbol.';
  }
  return null;
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt);
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;

  const expected = Buffer.from(hexDigest, 'hex');
  const actual = await scryptAsync(password, salt);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtpCode(
  email: string,
  purpose: OtpPurpose,
  code: string
): string {
  const normalized = normalizeEmail(email);
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto
    .createHash('sha256')
    .update(`${salt}:${purpose}:${normalized}:${code.trim()}`)
    .digest('hex');
  return `${salt}:${digest}`;
}

export function verifyOtpHash(
  email: string,
  purpose: OtpPurpose,
  code: string,
  expectedHash: string
): boolean {
  const normalized = normalizeEmail(email);
  if (expectedHash.includes(':')) {
    const [salt, storedDigest] = expectedHash.split(':');
    if (!salt || !storedDigest) return false;
    const actualDigest = crypto
      .createHash('sha256')
      .update(`${salt}:${purpose}:${normalized}:${code.trim()}`)
      .digest('hex');
    const expectedBuf = Buffer.from(storedDigest, 'hex');
    const actualBuf = Buffer.from(actualDigest, 'hex');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  const actualHash = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`${purpose}:${normalized}:${code.trim()}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const actualBuf = Buffer.from(actualHash, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function generateOpaqueSessionToken(): {
  token: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const token = `sm2.${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  return { token, tokenHash, expiresAt };
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signSessionToken(params: {
  id: number;
  uid: string;
  email: string;
}): string {
  const payload: SessionTokenPayload = {
    sub: params.id,
    uid: params.uid,
    email: normalizeEmail(params.email),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`${SESSION_TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');
  return `${SESSION_TOKEN_PREFIX}.${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith(`${SESSION_TOKEN_PREFIX}.`)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`${SESSION_TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionTokenPayload;
    if (
      typeof parsed.sub !== 'number' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function signRoomClientToken(roomCode: string): string {
  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ roomCode, exp }), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`smr1.${payload}`)
    .digest('base64url');
  return `smr1.${payload}.${sig}`;
}

export function verifyRoomClientToken(
  roomCode: string,
  token: string | null | undefined
): boolean {
  if (!token || !token.startsWith('smr1.')) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [, payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`smr1.${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { roomCode?: string; exp?: number };
    return (
      parsed.roomCode === roomCode &&
      typeof parsed.exp === 'number' &&
      Date.now() <= parsed.exp
    );
  } catch {
    return false;
  }
}

export interface QrPaymentTokenPayload {
  therapistId: number;
  upiId: string;
  amountInr: number;
  tr: string;
  exp: number;
}

export function signQrPaymentToken(params: {
  therapistId: number;
  upiId: string;
  amountInr: number;
  transactionRef: string;
  ttlSeconds?: number;
}): { qrToken: string; expiresAtMs: number } {
  const ttlMs = Math.max(30, params.ttlSeconds ?? 180) * 1000;
  const expiresAtMs = Date.now() + ttlMs;
  const payload: QrPaymentTokenPayload = {
    therapistId: params.therapistId,
    upiId: params.upiId,
    amountInr: params.amountInr,
    tr: params.transactionRef,
    exp: expiresAtMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`smqr1.${encoded}`)
    .digest('base64url');
  return {
    qrToken: `smqr1.${encoded}.${sig}`,
    expiresAtMs,
  };
}

export function verifyQrPaymentToken(
  token: string | null | undefined
): { valid: true; payload: QrPaymentTokenPayload } | { valid: false; reason: 'expired' | 'invalid' } {
  if (!token || !token.startsWith('smqr1.')) {
    return { valid: false, reason: 'invalid' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, reason: 'invalid' };
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return { valid: false, reason: 'invalid' };
  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(`smqr1.${encoded}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'invalid' };
  }
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid' };
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<QrPaymentTokenPayload>;
    if (
      typeof parsed.therapistId !== 'number' ||
      typeof parsed.upiId !== 'string' ||
      typeof parsed.amountInr !== 'number' ||
      typeof parsed.tr !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return { valid: false, reason: 'invalid' };
    }
    if (Date.now() > parsed.exp) {
      return { valid: false, reason: 'expired' };
    }
    return { valid: true, payload: parsed as QrPaymentTokenPayload };
  } catch {
    return { valid: false, reason: 'invalid' };
  }
}

function isRealEnvValue(val: string | undefined): val is string {
  const trimmed = val?.trim();
  if (!trimmed) return false;
  if (/^(MY_|YOUR_|REPLACE_|PLACEHOLDER)/i.test(trimmed)) return false;
  return true;
}

export function getEmailDeliveryProvider(): 'smtp' | 'resend' | 'none' {
  const hasSmtp =
    isRealEnvValue(process.env.SMTP_USER) &&
    isRealEnvValue(process.env.SMTP_PASS);
  if (hasSmtp) return 'smtp';
  const resendKey = process.env.RESEND_API_KEY;
  if (isRealEnvValue(resendKey) && resendKey.trim().startsWith('re_')) {
    return 'resend';
  }
  return 'none';
}

export function isEmailDeliveryConfigured(): boolean {
  return getEmailDeliveryProvider() !== 'none';
}

function formatEmailSendError(rawMessage: string, provider: 'smtp' | 'resend'): string {
  const msg = rawMessage.trim();
  if (provider === 'resend') {
    if (
      msg.includes('only send testing emails to your own email address') ||
      msg.includes('verify a domain')
    ) {
      return 'Resend sandbox restriction: your RESEND_API_KEY can only email your own Resend account email until you verify a custom domain in Resend and set RESEND_FROM_EMAIL (e.g. StillMind <noreply@yourdomain.com>).';
    }
    if (msg.toLowerCase().includes('api key is invalid')) {
      return 'Resend rejected RESEND_API_KEY as invalid. Check Settings > Secrets.';
    }
    return `Resend email error: ${msg}`;
  }

  if (msg.includes('ENOTFOUND') || msg.includes('EAI_AGAIN')) {
    return 'Invalid SMTP_HOST hostname: enter only a mail server hostname such as smtp.gmail.com (without https://), or clear SMTP_* secrets and use RESEND_API_KEY.';
  }
  if (
    msg.includes('535') ||
    msg.toLowerCase().includes('invalid login') ||
    msg.toLowerCase().includes('username and password not accepted')
  ) {
    return 'SMTP login rejected: verify SMTP_USER and use a 16-character Google App Password (not your regular Gmail password) in SMTP_PASS.';
  }
  return `SMTP email error: ${msg}`;
}

export async function sendOtpEmail(params: {
  to: string;
  code: string;
  purpose: OtpPurpose;
}): Promise<{ delivery: 'email' | 'preview'; warning?: string }> {
  const subjectMap: Record<OtpPurpose, string> = {
    signup: 'Your StillMind verification code',
    set_password: 'Confirm your StillMind password update',
    reset_password: 'Reset your StillMind password',
  };

  const actionLabelMap: Record<OtpPurpose, string> = {
    signup: 'verify your email and finish creating your StillMind account',
    set_password: 'verify your email and set your StillMind account password',
    reset_password: 'reset your StillMind account password',
  };

  const emailText = `Your StillMind 6-digit verification code is: ${params.code}\n\nUse this code within 10 minutes to ${actionLabelMap[params.purpose]}.\n\nIf you did not request this code, you can safely ignore this email.`;

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (isRealEnvValue(smtpUser) && isRealEnvValue(smtpPass)) {
    try {
      const nodemailer = await import('nodemailer');
      const smtpHost = isRealEnvValue(process.env.SMTP_HOST)
        ? process.env.SMTP_HOST.trim()
        : 'smtp.gmail.com';
      const smtpPort = Number(process.env.SMTP_PORT) || 465;
      const rawPass = smtpPass.trim();
      const normalizedPass =
        smtpHost.includes('gmail') && /^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(rawPass)
          ? rawPass.replace(/\s+/g, '')
          : rawPass;
      const transporter = nodemailer.default.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser.trim(), pass: normalizedPass },
      });
      const fromAddr = isRealEnvValue(process.env.SMTP_FROM)
        ? process.env.SMTP_FROM.trim()
        : `StillMind <${smtpUser.trim()}>`;
      await transporter.sendMail({
        from: fromAddr,
        to: params.to,
        subject: subjectMap[params.purpose],
        text: emailText,
      });
      return { delivery: 'email' };
    } catch (smtpErr) {
      const friendly = formatEmailSendError(
        smtpErr instanceof Error ? smtpErr.message : String(smtpErr),
        'smtp'
      );
      if (process.env.NODE_ENV !== 'production') {
        console.warn('SMTP email delivery failed in preview:', friendly);
        return { delivery: 'preview', warning: friendly };
      }
      throw new Error(friendly);
    }
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!isRealEnvValue(apiKey) || !apiKey.trim().startsWith('re_')) {
    return { delivery: 'preview' };
  }

  const fromEmail = isRealEnvValue(process.env.RESEND_FROM_EMAIL)
    ? process.env.RESEND_FROM_EMAIL.trim()
    : 'StillMind <onboarding@resend.dev>';

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [params.to],
      subject: subjectMap[params.purpose],
      text: emailText,
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    let parsedMessage = bodyText;
    try {
      const parsed = JSON.parse(bodyText) as { message?: string };
      if (typeof parsed.message === 'string' && parsed.message) {
        parsedMessage = parsed.message;
      }
    } catch {
      // Keep raw body text
    }
    const friendly = formatEmailSendError(
      parsedMessage || `HTTP ${response.status}`,
      'resend'
    );
    if (process.env.NODE_ENV !== 'production') {
      console.warn('Resend email delivery failed in preview:', friendly);
      return { delivery: 'preview', warning: friendly };
    }
    throw new Error(friendly);
  }

  return { delivery: 'email' };
}
