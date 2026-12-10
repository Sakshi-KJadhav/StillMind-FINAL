import 'dotenv/config';
import express, { type CookieOptions, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  EndSensitivity,
  type LiveServerMessage,
  Modality,
  type Session,
  StartSensitivity,
} from '@google/genai';
import {
  createPasswordUser,
  createUserSession,
  deleteUserSessionByTokenHash,
  findUserByEmail,
  normalizeEmail,
  setUserReflectionConsent,
  updateUserPassword,
} from './src/db/users.ts';
import {
  consumeOtpRecord,
  createOtpRecord,
  getLatestActiveOtp,
  incrementOtpAttempts,
} from './src/db/otp.ts';
import {
  generateOpaqueSessionToken,
  generateSixDigitOtp,
  getEmailDeliveryProvider,
  hashOtpCode,
  hashPassword,
  hashSessionToken,
  isEmailDeliveryConfigured,
  isValidEmail,
  MAX_OTP_ATTEMPTS,
  OTP_TTL_SECONDS,
  sendOtpEmail,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  signRoomClientToken,
  validatePasswordStrength,
  verifyOtpHash,
  verifyPassword,
  verifyRoomClientToken,
} from './src/server/authCrypto.ts';
import {
  deleteAllUserSessions,
  deleteUserSessionById,
  findRelevantMemoriesByEmbedding,
  getRecentSessionSummaries,
  getUserSessions,
  saveTherapySession,
} from './src/db/sessions.ts';
import {
  appendConversationMessages,
  deleteAllUserMessages,
  deleteChatThreadById,
  getThreadMessagesForUser,
  getUserConversationMessages,
  listUserChatThreads,
  parseDbThreadId,
} from './src/db/messages.ts';
import {
  appendReflectionToConnection,
  applyAsFreelanceTherapist,
  createTherapistConnection,
  endTherapistConnection,
  findTherapistForActor,
  getConnectionByRoomCode,
  getIncomingConnectionsForTherapist,
  getRecommendedTherapists,
  getTherapistReviews,
  markConnectionActive,
  submitTherapistReview,
  updateTherapistAvailability,
  upsertSandboxTestTherapist,
} from './src/db/therapists.ts';
import type { TranscriptEntry } from './src/db/schema.ts';
import {
  type AuthRequest,
  extractRequestAuthToken,
  optionalAuth,
  parseCookieValue,
  requireAuth,
  verifyBearerToken,
} from './src/middleware/auth.ts';
import {
  buildTherapistSystemInstruction,
  generateChatReply,
  generateMemoryEmbedding,
  generateSessionReflection,
  liveAi,
} from './src/server/gemini.ts';
import { isTestTherapistModeEnabled } from './src/server/testTherapistMode.ts';
import { detectCrisisKeywords } from './src/shared/crisis.ts';
import { sanitizePreScreeningProfile } from './src/shared/preScreening.ts';
import {
  sanitizeConversationHistory,
  type ConversationMessage,
} from './src/shared/conversation.ts';
import {
  THERAPIST_REVIEW_TAGS,
  type PracticeType,
  type SharedReflectionItem,
  type TherapistCallMode,
  type TherapistRoomMessage,
} from './src/shared/therapists.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

type PartitionedCookieOptions = CookieOptions & { partitioned?: boolean };

const SESSION_COOKIE_OPTIONS: PartitionedCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  partitioned: true,
  path: '/',
  maxAge: SESSION_TTL_MS,
};

function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
}

function clearSessionCookie(res: Response) {
  const { maxAge: _maxAge, ...clearOpts } = SESSION_COOKIE_OPTIONS;
  res.clearCookie(SESSION_COOKIE_NAME, clearOpts);
}

async function issuePersistentSession(res: Response, userId: number): Promise<string> {
  const { token, tokenHash, expiresAt } = generateOpaqueSessionToken();
  await createUserSession({ userId, tokenHash, expiresAt });
  setSessionCookie(res, token);
  return token;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    emailOtpConfigured: isEmailDeliveryConfigured(),
    emailProvider: getEmailDeliveryProvider(),
    allowTestTherapistMode: isTestTherapistModeEnabled(),
  });
});

// Current authenticated user status (safe fields only)
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  res.json({
    user: {
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      emailVerified: dbUser.emailVerified,
      hasPassword: dbUser.hasPassword,
    },
    ...(req.authSource === 'cookie' && req.sessionToken?.startsWith('sm2.')
      ? { token: req.sessionToken }
      : {}),
  });
});

// Quiet session hydration check (returns 200 even when logged out)
app.get('/api/auth/session', optionalAuth, (req: AuthRequest, res) => {
  if (!req.dbUser) {
    return res.json({ authenticated: false, user: null });
  }
  const dbUser = req.dbUser;
  return res.json({
    authenticated: true,
    user: {
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      emailVerified: dbUser.emailVerified,
      hasPassword: dbUser.hasPassword,
    },
    ...(req.authSource === 'cookie' && req.sessionToken?.startsWith('sm2.')
      ? { token: req.sessionToken }
      : {}),
  });
});

// Sign out and revoke persistent DB session + HttpOnly cookie
app.post('/api/auth/logout', async (req, res) => {
  try {
    const { token } = extractRequestAuthToken(req);
    if (token && token.startsWith('sm2.')) {
      await deleteUserSessionByTokenHash(hashSessionToken(token));
    }
  } catch (err) {
    console.warn('Non-fatal error revoking session during logout:', err);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// Request 6-digit OTP to verify email before creating a password account
app.post('/api/auth/register/request-otp', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const email = normalizeEmail(rawEmail);

    const passwordErr = validatePasswordStrength(password);
    if (passwordErr) {
      return res.status(400).json({ error: passwordErr });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(409).json({
        code: existing.passwordHash
          ? 'ACCOUNT_EXISTS_PASSWORD'
          : 'ACCOUNT_EXISTS_GOOGLE',
        error: existing.passwordHash
          ? 'An account with this email already exists. Please sign in with your password or reset it via OTP.'
          : 'This email is already linked to Google Sign-In. Sign in with Google, or set a password via OTP right now.',
      });
    }

    const otpCode = generateSixDigitOtp();
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    await createOtpRecord({
      email,
      purpose: 'signup',
      codeHash: hashOtpCode(email, 'signup', otpCode),
      expiresAt,
    });

    const deliveryResult = await sendOtpEmail({
      to: email,
      code: otpCode,
      purpose: 'signup',
    });

    return res.json({
      sent: true,
      delivery: deliveryResult.delivery,
      expiresInSeconds: OTP_TTL_SECONDS,
      ...(deliveryResult.warning ? { deliveryWarning: deliveryResult.warning } : {}),
      ...(deliveryResult.delivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  } catch (error: unknown) {
    console.error('Error requesting signup OTP:', error);
    const msg =
      error instanceof Error ? error.message : 'Could not send verification code.';
    return res.status(500).json({ error: msg });
  }
});

// Verify 6-digit OTP and create password-protected account
app.post('/api/auth/register/verify', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName =
      typeof req.body?.displayName === 'string'
        ? req.body.displayName.trim().slice(0, 60)
        : null;

    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const email = normalizeEmail(rawEmail);

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
    }

    const passwordErr = validatePasswordStrength(password);
    if (passwordErr) {
      return res.status(400).json({ error: passwordErr });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in.',
      });
    }

    const otpRecord = await getLatestActiveOtp(email, 'signup');
    if (!otpRecord) {
      return res.status(400).json({
        error: 'No active verification code found. Please request a new OTP.',
      });
    }
    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(429).json({
        error: 'Too many incorrect attempts. Please request a fresh OTP code.',
      });
    }
    if (otpRecord.expiresAt.getTime() < Date.now()) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(400).json({
        error: 'This verification code has expired. Please request a new code.',
      });
    }

    const isMatch = verifyOtpHash(email, 'signup', otp, otpRecord.codeHash);
    if (!isMatch) {
      await incrementOtpAttempts(otpRecord.id, otpRecord.attempts);
      return res.status(400).json({ error: 'Invalid 6-digit verification code.' });
    }

    await consumeOtpRecord(otpRecord.id);
    const passwordHash = await hashPassword(password);
    const created = await createPasswordUser({
      email,
      passwordHash,
      displayName,
    });

    const token = await issuePersistentSession(res, created.id);

    return res.json({
      token,
      user: {
        uid: created.uid,
        email: created.email,
        displayName: created.displayName,
        emailVerified: created.emailVerified,
        hasPassword: true,
      },
    });
  } catch (error: unknown) {
    console.error('Error verifying signup OTP:', error);
    return res.status(500).json({ error: 'Failed to create account. Please try again.' });
  }
});

// Sign in with email and password
app.post('/api/auth/login', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(rawEmail) || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const email = normalizeEmail(rawEmail);

    const dbUser = await findUserByEmail(email);
    if (!dbUser) {
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password. New to StillMind? Create an account below.',
      });
    }
    if (!dbUser.passwordHash) {
      return res.status(401).json({
        code: 'NO_PASSWORD_SET',
        error:
          'This email uses Google Sign-In and has no password yet. Sign in with Google or set a password via OTP.',
      });
    }

    const valid = await verifyPassword(password, dbUser.passwordHash);
    if (!valid) {
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password.',
      });
    }

    const token = await issuePersistentSession(res, dbUser.id);

    return res.json({
      token,
      user: {
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        emailVerified: dbUser.emailVerified,
        hasPassword: true,
      },
    });
  } catch (error: unknown) {
    console.error('Error signing in with password:', error);
    return res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

// Authenticated: request 6-digit OTP to set or update password in Account
app.post('/api/auth/password/request-otp', requireAuth, async (req: AuthRequest, res) => {
  try {
    const email = normalizeEmail(req.dbUser!.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'No verified email found on this account.' });
    }

    const otpCode = generateSixDigitOtp();
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    await createOtpRecord({
      email,
      purpose: 'set_password',
      codeHash: hashOtpCode(email, 'set_password', otpCode),
      expiresAt,
    });

    const deliveryResult = await sendOtpEmail({
      to: email,
      code: otpCode,
      purpose: 'set_password',
    });

    return res.json({
      sent: true,
      delivery: deliveryResult.delivery,
      expiresInSeconds: OTP_TTL_SECONDS,
      ...(deliveryResult.warning ? { deliveryWarning: deliveryResult.warning } : {}),
      ...(deliveryResult.delivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  } catch (error: unknown) {
    console.error('Error requesting account password OTP:', error);
    const msg =
      error instanceof Error ? error.message : 'Could not send verification OTP.';
    return res.status(500).json({ error: msg });
  }
});

// Authenticated: verify 6-digit OTP and set or update account password
app.post('/api/auth/password/set', requireAuth, async (req: AuthRequest, res) => {
  try {
    const email = normalizeEmail(req.dbUser!.email);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Please enter the 6-digit OTP code.' });
    }

    const passwordErr = validatePasswordStrength(newPassword);
    if (passwordErr) {
      return res.status(400).json({ error: passwordErr });
    }

    const otpRecord = await getLatestActiveOtp(email, 'set_password');
    if (!otpRecord) {
      return res.status(400).json({
        error: 'No active OTP found. Request a fresh verification code first.',
      });
    }
    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(429).json({
        error: 'Too many incorrect OTP attempts. Please request a new code.',
      });
    }
    if (otpRecord.expiresAt.getTime() < Date.now()) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(400).json({
        error: 'This OTP has expired. Please request a new verification code.',
      });
    }

    const isMatch = verifyOtpHash(email, 'set_password', otp, otpRecord.codeHash);
    if (!isMatch) {
      await incrementOtpAttempts(otpRecord.id, otpRecord.attempts);
      return res.status(400).json({ error: 'Incorrect 6-digit OTP code.' });
    }

    await consumeOtpRecord(otpRecord.id);
    const passwordHash = await hashPassword(newPassword);
    const updated = await updateUserPassword(req.dbUser!.id, passwordHash);

    return res.json({
      updated: Boolean(updated),
      hasPassword: true,
      emailVerified: true,
    });
  } catch (error: unknown) {
    console.error('Error setting account password:', error);
    return res.status(500).json({ error: 'Failed to update password. Please try again.' });
  }
});

// Forgot password: send 6-digit OTP to the respective email account
app.post('/api/auth/reset/request-otp', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const emailConfigured = isEmailDeliveryConfigured();
    if (!emailConfigured && process.env.NODE_ENV === 'production') {
      return res.status(400).json({
        code: 'EMAIL_DELIVERY_UNCONFIGURED',
        error:
          'Password reset emails are not configured on this server yet (add RESEND_API_KEY or SMTP credentials in Settings > Secrets). If your email is linked to Google, click Sign in with Google to access your account and update your password inside Account.',
      });
    }

    const email = normalizeEmail(rawEmail);
    const existing = await findUserByEmail(email);

    if (!existing) {
      if (!emailConfigured) {
        return res.status(404).json({
          error:
            'No StillMind account found for that email yet. Create an account first or sign in with Google.',
        });
      }
      return res.json({
        sent: true,
        delivery: 'email',
        expiresInSeconds: OTP_TTL_SECONDS,
      });
    }

    const otpCode = generateSixDigitOtp();
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    await createOtpRecord({
      email,
      purpose: 'reset_password',
      codeHash: hashOtpCode(email, 'reset_password', otpCode),
      expiresAt,
    });
    const deliveryResult = await sendOtpEmail({
      to: email,
      code: otpCode,
      purpose: 'reset_password',
    });

    return res.json({
      sent: true,
      delivery: deliveryResult.delivery,
      expiresInSeconds: OTP_TTL_SECONDS,
      ...(deliveryResult.warning ? { deliveryWarning: deliveryResult.warning } : {}),
      ...(deliveryResult.delivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  } catch (error: unknown) {
    console.error('Error requesting reset OTP:', error);
    const msg =
      error instanceof Error
        ? error.message
        : 'Could not process password reset request.';
    return res.status(500).json({ error: msg });
  }
});

app.post('/api/auth/reset/verify', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const email = normalizeEmail(rawEmail);

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Please enter the 6-digit OTP code.' });
    }

    const passwordErr = validatePasswordStrength(newPassword);
    if (passwordErr) {
      return res.status(400).json({ error: passwordErr });
    }

    const existing = await findUserByEmail(email);
    if (!existing) {
      return res.status(400).json({ error: 'Invalid or expired verification code.' });
    }

    const otpRecord = await getLatestActiveOtp(email, 'reset_password');
    if (!otpRecord) {
      return res.status(400).json({ error: 'Invalid or expired verification code.' });
    }
    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(429).json({
        error: 'Too many incorrect OTP attempts. Please request a new code.',
      });
    }
    if (otpRecord.expiresAt.getTime() < Date.now()) {
      await consumeOtpRecord(otpRecord.id);
      return res.status(400).json({
        error: 'This OTP has expired. Please request a new verification code.',
      });
    }

    const isMatch = verifyOtpHash(email, 'reset_password', otp, otpRecord.codeHash);
    if (!isMatch) {
      await incrementOtpAttempts(otpRecord.id, otpRecord.attempts);
      return res.status(400).json({ error: 'Incorrect 6-digit OTP code.' });
    }

    await consumeOtpRecord(otpRecord.id);
    const passwordHash = await hashPassword(newPassword);
    const updated = await updateUserPassword(existing.id, passwordHash);
    if (!updated) {
      return res.status(500).json({ error: 'Failed to update password.' });
    }

    const token = await issuePersistentSession(res, updated.id);

    return res.json({
      token,
      user: {
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        emailVerified: updated.emailVerified,
        hasPassword: true,
      },
    });
  } catch (error: unknown) {
    console.error('Error resetting password:', error);
    return res.status(500).json({ error: 'Unable to reset password right now.' });
  }
});

// List authenticated user's saved session memories
app.get('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sessions = await getUserSessions(req.dbUser!.id);
    res.json({ sessions });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch sessions.';
    res.status(500).json({ error: msg });
  }
});

// Semantic memory search via pgvector
app.post('/api/sessions/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query) {
      return res.status(400).json({ error: 'Search query is required.' });
    }
    const embedding = await generateMemoryEmbedding(query);
    if (!embedding) {
      return res.json({ matches: [] });
    }
    const matches = await findRelevantMemoriesByEmbedding(
      req.dbUser!.id,
      embedding,
      3
    );
    res.json({ matches });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to search memories.';
    res.status(500).json({ error: msg });
  }
});

// Generate post-call reflection card & optionally persist with pgvector embedding
app.post('/api/sessions/reflect', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rawTranscript = Array.isArray(req.body?.transcript)
      ? req.body.transcript
      : [];
    const transcript: TranscriptEntry[] = rawTranscript
      .filter(
        (item: unknown): item is TranscriptEntry =>
          typeof item === 'object' &&
          item !== null &&
          ((item as TranscriptEntry).role === 'user' ||
            (item as TranscriptEntry).role === 'assistant') &&
          typeof (item as TranscriptEntry).text === 'string'
      )
      .slice(-200);

    const durationSeconds = Math.max(
      0,
      Math.min(86400, Math.round(Number(req.body?.durationSeconds) || 0))
    );
    const crisisFlagged = Boolean(req.body?.crisisFlagged);

    const reflection = await generateSessionReflection(transcript, durationSeconds);

    const fallbackSession = {
      id: Date.now(),
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationSeconds,
      moodScore: reflection.moodScore,
      moodLabel: reflection.moodLabel,
      summary: reflection.summary,
      takeaways: reflection.takeaways,
      crisisFlagged,
    };

    if (req.dbUser) {
      try {
        const memoryText = `${reflection.moodLabel}. ${reflection.summary} Takeaways: ${reflection.takeaways.join(' ')}`;
        const embedding = await generateMemoryEmbedding(memoryText);
        const saved = await saveTherapySession({
          userId: req.dbUser.id,
          durationSeconds,
          moodScore: reflection.moodScore,
          moodLabel: reflection.moodLabel,
          summary: reflection.summary,
          takeaways: reflection.takeaways,
          transcript,
          crisisFlagged,
          embedding,
        });

        if (saved) {
          return res.json({
            session: { ...fallbackSession, ...saved },
            savedToMemory: true,
          });
        }
      } catch (dbErr) {
        console.error('Non-fatal DB save error during reflection:', dbErr);
      }
    }

    return res.json({
      session: fallbackSession,
      savedToMemory: false,
    });
  } catch (error: unknown) {
    console.error('Error generating reflection:', error);
    const rawMsg =
      error instanceof Error ? error.message : 'Failed to generate reflection.';
    const isQuota =
      rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isBusy =
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('high demand') ||
      rawMsg.includes('AbortError');
    if (isQuota && !rawMsg.includes('503')) {
      return res.status(429).json({
        error:
          'Daily free-tier AI quota reached. Please select a billing-enabled API key in Settings > Secrets or try again later.',
      });
    }
    res.status(isBusy || isQuota ? 503 : 500).json({
      error:
        isBusy || isQuota
          ? 'The AI reflection service is temporarily busy due to high demand or free-tier rate limits. Please tap Retry Reflection in a few seconds.'
          : 'Could not generate session reflection right now. Please tap Retry Reflection.',
    });
  }
});

// List previous chat threads for the authenticated user
app.get('/api/chats', requireAuth, async (req: AuthRequest, res) => {
  try {
    const threads = await listUserChatThreads(req.dbUser!.id);
    res.json({ threads });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load chat history.';
    res.status(500).json({ error: msg });
  }
});

// Load messages for a specific chat thread owned by the authenticated user
app.get('/api/chats/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const threadNumericId = parseDbThreadId(req.params.id);
  if (!threadNumericId) {
    return res.status(400).json({ error: 'Invalid chat thread ID.' });
  }

  try {
    const messages = await getThreadMessagesForUser(
      req.dbUser!.id,
      threadNumericId,
      100
    );
    if (messages === null) {
      return res.status(404).json({ error: 'Chat conversation not found.' });
    }
    return res.json({ threadId: `db-${threadNumericId}`, messages });
  } catch (error: unknown) {
    const msg =
      error instanceof Error ? error.message : 'Failed to load chat messages.';
    return res.status(500).json({ error: msg });
  }
});

// Delete a single chat thread owned by the authenticated user (preserves saved reflections)
app.delete('/api/chats/:id', requireAuth, async (req: AuthRequest, res) => {
  const threadNumericId = parseDbThreadId(req.params.id);
  if (!threadNumericId) {
    return res.status(400).json({ error: 'Invalid chat thread ID.' });
  }

  try {
    const deleted = await deleteChatThreadById(req.dbUser!.id, threadNumericId);
    if (!deleted) {
      return res.status(404).json({ error: 'Chat conversation not found.' });
    }
    return res.json({ deleted: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to delete chat.';
    return res.status(500).json({ error: msg });
  }
});

// Delete all previous chat threads for the authenticated user (preserves saved reflections)
app.delete('/api/chats', requireAuth, async (req: AuthRequest, res) => {
  try {
    await deleteAllUserMessages(req.dbUser!.id);
    res.json({ cleared: true });
  } catch (error: unknown) {
    const msg =
      error instanceof Error ? error.message : 'Failed to clear chat history.';
    res.status(500).json({ error: msg });
  }
});

// Load active chat + voice call thread for authenticated user
app.get('/api/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const requestedThreadId = parseDbThreadId(req.query?.threadId);
    const result = await getUserConversationMessages(
      req.dbUser!.id,
      60,
      requestedThreadId
    );
    res.json(result);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load messages.';
    res.status(500).json({ error: msg });
  }
});

// Clear chat threads to reset conversation history (preserves saved session memories)
app.delete('/api/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    await deleteAllUserMessages(req.dbUser!.id);
    res.json({ cleared: true });
  } catch (error: unknown) {
    const msg =
      error instanceof Error ? error.message : 'Failed to clear chat history.';
    res.status(500).json({ error: msg });
  }
});

// Sync finalized voice-call turns into the active StillMind chat thread
app.post('/api/messages/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawEntries = sanitizeConversationHistory(req.body?.messages, 60);
    if (rawEntries.length === 0) {
      return res.json({ synced: 0 });
    }
    const threadNumericId = parseDbThreadId(req.body?.threadId);
    const saved = await appendConversationMessages(
      req.dbUser!.id,
      rawEntries.map((item) => ({
        role: item.role,
        text: item.text,
        channel: item.channel,
        createdAt: new Date(item.timestamp),
      })),
      {
        threadNumericId,
        fallbackTitle: 'Voice Call Conversation',
      }
    );
    res.json({
      synced: saved.messages.length,
      messages: saved.messages,
      thread: saved.thread,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to sync call messages.';
    res.status(500).json({ error: msg });
  }
});

// Synced StillMind text chat endpoint sharing context with voice calls
app.post('/api/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error:
          'Gemini API key is not set. Please select or add GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const userMessage =
      typeof req.body?.message === 'string'
        ? req.body.message.replace(/\r\n/g, '\n').trim().slice(0, 2000)
        : '';

    if (!userMessage) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const crisisCheck = detectCrisisKeywords(userMessage);
    if (crisisCheck.triggered) {
      return res.json({
        crisis: true,
        matchedTerm: crisisCheck.matchedTerm,
      });
    }

    const preScreening = sanitizePreScreeningProfile(req.body?.preScreening);
    const requestedThreadId = parseDbThreadId(req.body?.threadId);
    let recentThread = sanitizeConversationHistory(req.body?.history, 30);
    let recentMemories: Awaited<ReturnType<typeof getRecentSessionSummaries>> = [];

    if (req.dbUser) {
      try {
        recentMemories = await getRecentSessionSummaries(req.dbUser.id, 3);
        if (recentThread.length === 0 && requestedThreadId) {
          const loaded = await getThreadMessagesForUser(
            req.dbUser.id,
            requestedThreadId,
            30
          );
          if (loaded) {
            recentThread = loaded;
          }
        }
      } catch (dbErr) {
        console.warn('Non-fatal chat context load error:', dbErr);
      }
    }

    const systemInstruction = buildTherapistSystemInstruction(
      recentMemories,
      preScreening,
      { mode: 'chat', recentThread, latestUserMessage: userMessage }
    );

    const reply = await generateChatReply(
      systemInstruction,
      recentThread,
      userMessage
    );

    const now = new Date();
    let savedToMemory = false;
    let savedThread = null;

    if (req.dbUser) {
      try {
        const appended = await appendConversationMessages(
          req.dbUser.id,
          [
            {
              role: 'user',
              text: userMessage,
              channel: 'chat',
              createdAt: now,
            },
            {
              role: 'assistant',
              text: reply,
              channel: 'chat',
              createdAt: new Date(now.getTime() + 1),
            },
          ],
          { threadNumericId: requestedThreadId }
        );
        savedThread = appended.thread;
        savedToMemory = true;
      } catch (dbErr) {
        console.warn('Non-fatal chat message save error:', dbErr);
      }
    }

    return res.json({
      reply,
      timestamp: now.toISOString(),
      savedToMemory,
      thread: savedThread,
    });
  } catch (error: unknown) {
    console.error('Error generating chat reply:', error);
    const rawMsg = error instanceof Error ? error.message : 'Failed to send message.';
    const isQuota =
      rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isBusy =
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('high demand') ||
      rawMsg.includes('AbortError');
    if (isQuota && !rawMsg.includes('503')) {
      return res.status(429).json({
        error:
          'Daily free-tier AI quota reached. Please select a billing-enabled API key in Settings > Secrets or try again later.',
      });
    }
    return res.status(isBusy || isQuota ? 503 : 500).json({
      error:
        isBusy || isQuota
          ? 'StillMind is taking a quick moment due to high demand. Please resend your message in a few seconds.'
          : 'Unable to send your message right now. Please try again.',
    });
  }
});

// Delete all saved reflection memories for the authenticated user (chat history remains separate)
app.delete('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    await deleteAllUserSessions(req.dbUser!.id);
    res.json({ deleted: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to delete memories.';
    res.status(500).json({ error: msg });
  }
});

// Delete a single session memory owned by the authenticated user
app.delete('/api/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  const sessionId = Number(req.params.id);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }

  try {
    const deleted = await deleteUserSessionById(req.dbUser!.id, sessionId);
    if (!deleted) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    res.json({ deleted: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to delete session.';
    res.status(500).json({ error: msg });
  }
});

// Save authenticated user's consent for automatic reflection memory sharing with therapists
app.post('/api/users/reflection-consent', requireAuth, async (req: AuthRequest, res) => {
  try {
    const accepted = Boolean(req.body?.accepted);
    const updated = await setUserReflectionConsent(req.dbUser!.id, accepted);
    res.json({ reflectionShareConsent: Boolean(updated?.reflectionShareConsent) });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to save consent.';
    res.status(500).json({ error: msg });
  }
});

// Apply as a freelance therapist & validate licensing/certification credentials
app.post('/api/therapists/apply', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const fullName =
      typeof req.body?.fullName === 'string'
        ? req.body.fullName.trim().slice(0, 80)
        : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const practiceType: PracticeType =
      req.body?.practiceType === 'clinical_psychologist' ||
      req.body?.practiceType === 'counseling_psychologist' ||
      req.body?.practiceType === 'wellness_therapist'
        ? req.body.practiceType
        : 'counseling_psychologist';
    const qualification =
      typeof req.body?.qualification === 'string'
        ? req.body.qualification.trim().slice(0, 120)
        : '';
    const licenseBody =
      typeof req.body?.licenseBody === 'string'
        ? req.body.licenseBody.trim().slice(0, 120)
        : '';
    const licenseNumber =
      typeof req.body?.licenseNumber === 'string'
        ? req.body.licenseNumber.trim().slice(0, 60)
        : '';
    const yearsExperience = Math.max(
      0,
      Math.min(60, Math.round(Number(req.body?.yearsExperience) || 0))
    );
    const supervisedHours = Math.max(
      0,
      Math.min(20000, Math.round(Number(req.body?.supervisedHours) || 0))
    );
    const specializations = Array.isArray(req.body?.specializations)
      ? req.body.specializations
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim().slice(0, 80))
          .slice(0, 8)
      : [];
    const languages = Array.isArray(req.body?.languages)
      ? req.body.languages
          .filter((l: unknown): l is string => typeof l === 'string' && l.trim().length > 0)
          .map((l: string) => l.trim().slice(0, 40))
          .slice(0, 10)
      : [];
    const region =
      typeof req.body?.region === 'string'
        ? req.body.region.trim().slice(0, 80)
        : '';
    const bio =
      typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 600) : '';
    const sessionFeeInr = Math.max(
      0,
      Math.min(25000, Math.round(Number(req.body?.sessionFeeInr) || 0))
    );
    const offersDiscoveryCall = req.body?.offersDiscoveryCall !== false;
    const isAvailableNow = req.body?.isAvailableNow !== false;
    const supportsVideo = req.body?.supportsVideo !== false;
    const supportsVoice = req.body?.supportsVoice !== false;
    const termsAccepted = Boolean(req.body?.termsAccepted);

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full professional name.' });
    }
    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid professional email.' });
    }
    if (!qualification) {
      return res.status(400).json({ error: 'Please enter your degree or qualification.' });
    }
    if (!licenseBody || !licenseNumber) {
      return res.status(400).json({
        error: 'Please enter your licensing body and registration / certificate ID.',
      });
    }
    if (specializations.length === 0) {
      return res.status(400).json({ error: 'Select at least one specialization.' });
    }
    if (languages.length === 0) {
      return res.status(400).json({ error: 'Select at least one spoken language.' });
    }
    if (!region) {
      return res.status(400).json({ error: 'Please enter your region or time zone.' });
    }
    if (!bio || bio.length < 15) {
      return res.status(400).json({
        error: 'Please add a short professional introduction (at least 15 characters).',
      });
    }
    if (!supportsVideo && !supportsVoice) {
      return res.status(400).json({
        error: 'Please enable at least Video or Voice calls so clients can connect.',
      });
    }
    if (!termsAccepted) {
      return res.status(400).json({
        error:
          'You must accept the Therapist Clinical Ethics, Confidentiality & Licensing Terms.',
      });
    }

    if (req.dbUser) {
      return res.status(403).json({
        error:
          'User accounts cannot apply as therapists. Please apply on the dedicated Freelance Therapist portal without signing in as a client.',
      });
    }

    const result = await applyAsFreelanceTherapist({
      userId: null,
      fullName,
      email: rawEmail,
      practiceType,
      qualification,
      licenseBody,
      licenseNumber,
      yearsExperience,
      supervisedHours,
      specializations,
      languages,
      region,
      bio,
      sessionFeeInr,
      offersDiscoveryCall,
      isAvailableNow,
      supportsVideo,
      supportsVoice,
      termsAccepted,
    });

    return res.json(result);
  } catch (error: unknown) {
    console.error('Error applying as therapist:', error);
    return res.status(500).json({
      error: 'Unable to submit therapist application right now. Please try again.',
    });
  }
});

// Get the authenticated or token-verified therapist's own profile
app.get('/api/therapists/me', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const therapistToken =
      typeof req.headers['x-therapist-token'] === 'string'
        ? req.headers['x-therapist-token']
        : null;
    const therapist = await findTherapistForActor({
      userId: req.dbUser?.id ?? null,
      email: req.dbUser?.email ?? null,
      therapistToken,
    });
    res.json({ therapist });
  } catch (error: unknown) {
    console.error('Error loading therapist profile:', error);
    res.status(500).json({ error: 'Failed to load therapist profile.' });
  }
});

// Toggle therapist online availability or call modes
app.patch('/api/therapists/me/availability', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const therapistToken =
      typeof req.headers['x-therapist-token'] === 'string'
        ? req.headers['x-therapist-token']
        : null;
    const actor = await findTherapistForActor({
      userId: req.dbUser?.id ?? null,
      email: req.dbUser?.email ?? null,
      therapistToken,
    });
    if (!actor) {
      return res.status(401).json({ error: 'Therapist authorization required.' });
    }
    const updated = await updateTherapistAvailability({
      therapistId: actor.id,
      isAvailableNow:
        typeof req.body?.isAvailableNow === 'boolean'
          ? req.body.isAvailableNow
          : undefined,
      supportsVideo:
        typeof req.body?.supportsVideo === 'boolean'
          ? req.body.supportsVideo
          : undefined,
      supportsVoice:
        typeof req.body?.supportsVoice === 'boolean'
          ? req.body.supportsVoice
          : undefined,
    });
    res.json({ therapist: updated });
  } catch (error: unknown) {
    console.error('Error updating availability:', error);
    res.status(500).json({ error: 'Failed to update availability.' });
  }
});

// Get incoming client video/voice calls for the authenticated therapist
app.get('/api/therapists/me/incoming', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const therapistToken =
      typeof req.headers['x-therapist-token'] === 'string'
        ? req.headers['x-therapist-token']
        : null;
    const actor = await findTherapistForActor({
      userId: req.dbUser?.id ?? null,
      email: req.dbUser?.email ?? null,
      therapistToken,
    });
    if (!actor) {
      return res.status(401).json({ error: 'Therapist authorization required.' });
    }
    const connections = await getIncomingConnectionsForTherapist(actor.id);
    res.json({ connections });
  } catch (error: unknown) {
    console.error('Error loading incoming therapist calls:', error);
    res.status(500).json({ error: 'Failed to load incoming calls.' });
  }
});

// Recommended & available certified freelance therapists (GET + POST)
app.get('/api/therapists/recommended', async (req, res) => {
  try {
    const availableOnly = req.query?.availableOnly === 'true';
    const callMode: TherapistCallMode | null =
      req.query?.callMode === 'video' || req.query?.callMode === 'voice'
        ? req.query.callMode
        : null;
    const language =
      typeof req.query?.language === 'string' ? req.query.language : null;
    const specialization =
      typeof req.query?.specialization === 'string'
        ? req.query.specialization
        : null;

    const includeTestMode = req.query?.includeTestMode === 'true';

    const list = await getRecommendedTherapists({
      availableOnly,
      callMode,
      language,
      specialization,
      includeTestMode,
    });
    res.json({
      therapists: list,
      allowTestTherapistMode: isTestTherapistModeEnabled(),
    });
  } catch (error: unknown) {
    console.error('Error listing therapists:', error);
    res.status(500).json({ error: 'Failed to load recommended therapists.' });
  }
});

app.post('/api/therapists/recommended', async (req, res) => {
  try {
    const preScreening = sanitizePreScreeningProfile(req.body?.preScreening);
    const availableOnly = Boolean(req.body?.availableOnly);
    const callMode: TherapistCallMode | null =
      req.body?.callMode === 'video' || req.body?.callMode === 'voice'
        ? req.body.callMode
        : null;
    const language =
      typeof req.body?.language === 'string' ? req.body.language : null;
    const specialization =
      typeof req.body?.specialization === 'string'
        ? req.body.specialization
        : null;
    const includeTestMode = Boolean(req.body?.includeTestMode);

    const list = await getRecommendedTherapists({
      preScreening,
      availableOnly,
      callMode,
      language,
      specialization,
      includeTestMode,
    });
    res.json({
      therapists: list,
      allowTestTherapistMode: isTestTherapistModeEnabled(),
    });
  } catch (error: unknown) {
    console.error('Error recommending therapists:', error);
    res.status(500).json({ error: 'Failed to load recommended therapists.' });
  }
});

// Temporary Sandbox Test Therapist endpoint (strictly gated by ALLOW_TEST_THERAPIST_MODE)
app.post('/api/therapists/sandbox/session', async (req, res) => {
  try {
    if (!isTestTherapistModeEnabled()) {
      return res.status(403).json({
        error: 'Test Therapist Mode is disabled in this environment.',
      });
    }
    const fullName =
      typeof req.body?.fullName === 'string'
        ? req.body.fullName.trim().slice(0, 80)
        : undefined;
    const supportsVideo =
      typeof req.body?.supportsVideo === 'boolean' ? req.body.supportsVideo : true;
    const supportsVoice =
      typeof req.body?.supportsVoice === 'boolean' ? req.body.supportsVoice : true;

    const result = await upsertSandboxTestTherapist({
      fullName,
      supportsVideo,
      supportsVoice,
    });
    return res.json(result);
  } catch (error: unknown) {
    console.error('Error activating sandbox test therapist:', error);
    return res.status(500).json({ error: 'Failed to start sandbox therapist session.' });
  }
});

// Get public ratings & reviews for a listed therapist
app.get('/api/therapists/:id/reviews', async (req, res) => {
  const therapistId = Number(req.params.id);
  if (!Number.isInteger(therapistId) || therapistId <= 0) {
    return res.status(400).json({ error: 'Invalid therapist ID.' });
  }

  try {
    const data = await getTherapistReviews(therapistId, 30);
    if (!data) {
      return res.status(404).json({ error: 'Therapist not found.' });
    }
    return res.json(data);
  } catch (error: unknown) {
    console.error('Error loading therapist reviews:', error);
    return res.status(500).json({ error: 'Failed to load reviews.' });
  }
});

// Submit a rating & review for a therapist (requires authenticated user or valid session room token)
app.post('/api/therapists/:id/reviews', optionalAuth, async (req: AuthRequest, res) => {
  const therapistId = Number(req.params.id);
  if (!Number.isInteger(therapistId) || therapistId <= 0) {
    return res.status(400).json({ error: 'Invalid therapist ID.' });
  }

  try {
    const rawRating = Number(req.body?.rating);
    if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
      return res.status(400).json({ error: 'Please select a star rating from 1 to 5.' });
    }

    const roomCode =
      typeof req.body?.roomCode === 'string' && req.body.roomCode.trim()
        ? req.body.roomCode.trim().slice(0, 80)
        : null;
    const headerRoomToken =
      typeof req.headers['x-room-client-token'] === 'string'
        ? req.headers['x-room-client-token']
        : null;
    const bodyRoomToken =
      typeof req.body?.clientRoomToken === 'string' ? req.body.clientRoomToken : null;
    const clientRoomToken = headerRoomToken || bodyRoomToken;

    let roomAuthorized = false;
    if (roomCode && clientRoomToken && verifyRoomClientToken(roomCode, clientRoomToken)) {
      const conn = await getConnectionByRoomCode(roomCode);
      if (conn && conn.therapistId === therapistId) {
        roomAuthorized = true;
      }
    }

    if (!req.dbUser && !roomAuthorized) {
      return res.status(401).json({
        error: 'Please sign in or complete a session with this therapist to leave a review.',
      });
    }

    const allowedTagSet = new Set<string>(THERAPIST_REVIEW_TAGS);
    const tags = Array.isArray(req.body?.tags)
      ? req.body.tags
          .filter((t: unknown): t is string => typeof t === 'string' && allowedTagSet.has(t.trim()))
          .map((t: string) => t.trim())
          .slice(0, 5)
      : [];

    const commentRaw =
      typeof req.body?.comment === 'string'
        ? req.body.comment.replace(/\r\n/g, '\n').trim().slice(0, 600)
        : '';
    const comment = commentRaw.length > 0 ? commentRaw : null;

    const rawAlias =
      typeof req.body?.reviewerAlias === 'string' ? req.body.reviewerAlias.trim().slice(0, 60) : '';
    const reviewerAlias =
      rawAlias || req.dbUser?.displayName?.trim() || 'Calm Client';

    const result = await submitTherapistReview({
      therapistId,
      clientUserId: req.dbUser?.id ?? null,
      roomCode: roomAuthorized ? roomCode : null,
      reviewerAlias,
      rating: rawRating,
      tags,
      comment,
    });

    if ('error' in result) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.status(201).json(result);
  } catch (error: unknown) {
    console.error('Error submitting therapist review:', error);
    return res.status(500).json({ error: 'Unable to save review right now.' });
  }
});

const server = http.createServer(app);

// WebSocket servers routed explicitly by URL path so /ws/live and /ws/therapist-call never collide
const wss = new WebSocketServer({ noServer: true });
const therapistWss = new WebSocketServer({ noServer: true });

const therapistDeskSockets = new Map<number, Set<WebSocket>>();
const callRooms = new Map<
  string,
  {
    client?: WebSocket;
    therapist?: WebSocket;
    clientAlias: string;
    therapistName: string;
    messages: TherapistRoomMessage[];
    instanceIds?: {
      client?: string;
      therapist?: string;
    };
    leaveTimers?: {
      client?: ReturnType<typeof setTimeout>;
      therapist?: ReturnType<typeof setTimeout>;
    };
  }
>();

const WS_LEAVE_GRACE_MS = 8000;

function clearRoomLeaveTimers(room: {
  leaveTimers?: {
    client?: ReturnType<typeof setTimeout>;
    therapist?: ReturnType<typeof setTimeout>;
  };
}) {
  if (room.leaveTimers?.client) {
    clearTimeout(room.leaveTimers.client);
    delete room.leaveTimers.client;
  }
  if (room.leaveTimers?.therapist) {
    clearTimeout(room.leaveTimers.therapist);
    delete room.leaveTimers.therapist;
  }
}

function sendWsJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function notifyTherapistIncomingCall(therapistId: number, connection: unknown) {
  const sockets = therapistDeskSockets.get(therapistId);
  if (!sockets) return;
  for (const sock of sockets) {
    sendWsJson(sock, { type: 'incoming_call', connection });
  }
}

// Create a live 1-to-1 video/voice therapist session & automatically share reflection memory
app.post('/api/therapist-connections', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const therapistId = Number(req.body?.therapistId);
    if (!Number.isInteger(therapistId) || therapistId <= 0) {
      return res.status(400).json({ error: 'Valid therapist selection is required.' });
    }
    const callMode: TherapistCallMode =
      req.body?.callMode === 'voice' ? 'voice' : 'video';
    const preScreening = sanitizePreScreeningProfile(req.body?.preScreening);
    const clientAlias =
      typeof req.body?.clientAlias === 'string' && req.body.clientAlias.trim()
        ? req.body.clientAlias.trim().slice(0, 60)
        : preScreening?.preferredName || 'Guest';
    const clientReflectionConsent = Boolean(req.body?.clientReflectionConsent);
    const quickReflectionNote =
      typeof req.body?.quickReflectionNote === 'string'
        ? req.body.quickReflectionNote.trim().slice(0, 800)
        : null;
    const fallbackTestReflections: SharedReflectionItem[] | null = Array.isArray(
      req.body?.fallbackTestReflections
    )
      ? req.body.fallbackTestReflections
          .filter(
            (item: unknown): item is Record<string, unknown> =>
              typeof item === 'object' && item !== null
          )
          .slice(0, 5)
          .map((item: Record<string, unknown>, idx: number) => ({
            id: typeof item.id === 'number' ? item.id : idx + 1,
            startedAt:
              typeof item.startedAt === 'string'
                ? item.startedAt
                : new Date().toISOString(),
            moodScore:
              typeof item.moodScore === 'number' ? item.moodScore : null,
            moodLabel:
              typeof item.moodLabel === 'string' ? item.moodLabel.slice(0, 120) : null,
            summary:
              typeof item.summary === 'string' ? item.summary.slice(0, 800) : null,
            takeaways: Array.isArray(item.takeaways)
              ? item.takeaways.map((t) => String(t).slice(0, 200)).slice(0, 5)
              : [],
          }))
      : null;

    if (req.dbUser && clientReflectionConsent) {
      await setUserReflectionConsent(req.dbUser.id, true);
    }

    const created = await createTherapistConnection({
      therapistId,
      clientUserId: req.dbUser?.id ?? null,
      clientAlias,
      callMode,
      clientReflectionConsent,
      preScreening,
      quickReflectionNote,
      fallbackTestReflections,
    });

    if ('error' in created) {
      return res.status(created.status).json({ error: created.error });
    }

    const clientRoomToken = signRoomClientToken(created.roomCode);
    notifyTherapistIncomingCall(created.therapistId, created);

    return res.json({
      connection: created,
      clientRoomToken,
    });
  } catch (error: unknown) {
    console.error('Error creating therapist connection:', error);
    return res.status(500).json({ error: 'Unable to connect to therapist right now.' });
  }
});

// Get room connection details (authorized client or matched therapist only)
app.get('/api/therapist-connections/:roomCode', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const roomCode = typeof req.params.roomCode === 'string' ? req.params.roomCode.trim() : '';
    const conn = await getConnectionByRoomCode(roomCode);
    if (!conn) {
      return res.status(404).json({ error: 'Call session not found.' });
    }

    const therapistToken =
      typeof req.headers['x-therapist-token'] === 'string'
        ? req.headers['x-therapist-token']
        : null;
    const clientRoomToken =
      typeof req.headers['x-room-client-token'] === 'string'
        ? req.headers['x-room-client-token']
        : null;

    const therapistActor = await findTherapistForActor({
      userId: req.dbUser?.id ?? null,
      email: req.dbUser?.email ?? null,
      therapistToken,
    });

    const isMatchedTherapist = therapistActor?.id === conn.therapistId;
    const isMatchedClient =
      verifyRoomClientToken(roomCode, clientRoomToken);

    if (!isMatchedTherapist && !isMatchedClient) {
      return res.status(403).json({ error: 'Not authorized for this call session.' });
    }

    return res.json({ connection: conn });
  } catch (error: unknown) {
    console.error('Error loading therapist connection:', error);
    return res.status(500).json({ error: 'Failed to load call session.' });
  }
});

// End a therapist video/voice connection
app.post('/api/therapist-connections/:roomCode/end', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const roomCode = typeof req.params.roomCode === 'string' ? req.params.roomCode.trim() : '';
    const conn = await getConnectionByRoomCode(roomCode);
    if (!conn) {
      return res.status(404).json({ error: 'Call session not found.' });
    }

    const therapistToken =
      typeof req.headers['x-therapist-token'] === 'string'
        ? req.headers['x-therapist-token']
        : null;
    const clientRoomToken =
      typeof req.headers['x-room-client-token'] === 'string'
        ? req.headers['x-room-client-token']
        : null;
    const therapistActor = await findTherapistForActor({
      userId: req.dbUser?.id ?? null,
      email: req.dbUser?.email ?? null,
      therapistToken,
    });

    const isMatchedTherapist = therapistActor?.id === conn.therapistId;
    const isMatchedClient = verifyRoomClientToken(roomCode, clientRoomToken);

    if (!isMatchedTherapist && !isMatchedClient) {
      return res.status(403).json({ error: 'Not authorized to end this call session.' });
    }

    const durationSeconds =
      typeof req.body?.durationSeconds === 'number' ? req.body.durationSeconds : undefined;
    await endTherapistConnection(roomCode, durationSeconds);

    const room = callRooms.get(roomCode);
    if (room) {
      clearRoomLeaveTimers(room);
      if (room.client) sendWsJson(room.client, { type: 'call_ended', roomCode });
      if (room.therapist) sendWsJson(room.therapist, { type: 'call_ended', roomCode });
      callRooms.delete(roomCode);
    }

    return res.json({ ended: true });
  } catch (error: unknown) {
    console.error('Error ending therapist connection:', error);
    return res.status(500).json({ error: 'Failed to end call session.' });
  }
});

const therapistWssHeartbeat = setInterval(() => {
  for (const sock of therapistWss.clients) {
    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.ping();
      } catch {
        // Ignore transient ping errors
      }
    }
  }
}, 25000);

server.on('close', () => {
  clearInterval(therapistWssHeartbeat);
});

therapistWss.on('connection', (ws) => {
  let registeredTherapistId: number | null = null;
  let joinedRoomCode: string | null = null;
  let joinedRole: 'client' | 'therapist' | null = null;

  const cleanupSocket = () => {
    if (registeredTherapistId !== null) {
      const set = therapistDeskSockets.get(registeredTherapistId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          therapistDeskSockets.delete(registeredTherapistId);
        }
      }
      registeredTherapistId = null;
    }

    if (joinedRoomCode && joinedRole) {
      const roomCodeSnapshot = joinedRoomCode;
      const roleSnapshot = joinedRole;
      const room = callRooms.get(roomCodeSnapshot);
      if (room && room[roleSnapshot] === ws) {
        delete room[roleSnapshot];
        room.leaveTimers = room.leaveTimers ?? {};
        if (room.leaveTimers[roleSnapshot]) {
          clearTimeout(room.leaveTimers[roleSnapshot]);
        }
        // Grace period prevents false 'left the call' alerts on transient proxy/network reconnects
        room.leaveTimers[roleSnapshot] = setTimeout(() => {
          const currentRoom = callRooms.get(roomCodeSnapshot);
          if (!currentRoom) return;
          if (currentRoom[roleSnapshot]) return; // Reconnected cleanly within grace period
          const other =
            roleSnapshot === 'client' ? currentRoom.therapist : currentRoom.client;
          if (other && other.readyState === WebSocket.OPEN) {
            sendWsJson(other, { type: 'peer_left', peerRole: roleSnapshot });
          }
          if (!currentRoom.client && !currentRoom.therapist) {
            clearRoomLeaveTimers(currentRoom);
            callRooms.delete(roomCodeSnapshot);
          }
        }, WS_LEAVE_GRACE_MS);
      }
      joinedRoomCode = null;
      joinedRole = null;
    }
  };

  ws.on('close', cleanupSocket);
  ws.on('error', cleanupSocket);

  ws.on('message', async (raw) => {
    let msg: {
      type?: string;
      roomCode?: string;
      role?: 'client' | 'therapist';
      clientInstanceId?: string;
      idToken?: string;
      therapistToken?: string;
      clientRoomToken?: string;
      payload?: unknown;
      durationSeconds?: number;
      id?: string;
      text?: string;
      reflection?: {
        moodScore?: number | null;
        moodLabel?: string | null;
        summary?: string;
        takeaways?: string[];
      };
    };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      sendWsJson(ws, { type: 'pong' });
      return;
    }

    if (msg.type === 'therapist_listen') {
      try {
        let userId: number | null = null;
        let email: string | null = null;
        if (typeof msg.idToken === 'string' && msg.idToken.length > 0) {
          const verified = await verifyBearerToken(msg.idToken);
          if (verified) {
            userId = verified.dbUser.id;
            email = verified.dbUser.email;
          }
        }
        const actor = await findTherapistForActor({
          userId,
          email,
          therapistToken:
            typeof msg.therapistToken === 'string' ? msg.therapistToken : null,
        });
        if (!actor) {
          sendWsJson(ws, { type: 'error', message: 'Therapist authorization required.' });
          return;
        }
        registeredTherapistId = actor.id;
        const existingSet = therapistDeskSockets.get(actor.id) ?? new Set<WebSocket>();
        existingSet.add(ws);
        therapistDeskSockets.set(actor.id, existingSet);

        const incoming = await getIncomingConnectionsForTherapist(actor.id);
        sendWsJson(ws, { type: 'incoming_snapshot', connections: incoming });
      } catch (err) {
        console.warn('Therapist desk WS listen failed:', err);
      }
      return;
    }

    if (msg.type === 'join') {
      const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim() : '';
      const role = msg.role === 'therapist' ? 'therapist' : 'client';
      if (!roomCode) {
        sendWsJson(ws, { type: 'error', message: 'Missing call room code.' });
        return;
      }

      const conn = await getConnectionByRoomCode(roomCode);
      if (!conn || conn.status === 'ended') {
        sendWsJson(ws, { type: 'error', message: 'This call session has ended.' });
        return;
      }

      let authorized = false;
      if (role === 'therapist') {
        let userId: number | null = null;
        let email: string | null = null;
        if (typeof msg.idToken === 'string' && msg.idToken.length > 0) {
          const verified = await verifyBearerToken(msg.idToken);
          if (verified) {
            userId = verified.dbUser.id;
            email = verified.dbUser.email;
          }
        }
        const actor = await findTherapistForActor({
          userId,
          email,
          therapistToken:
            typeof msg.therapistToken === 'string' ? msg.therapistToken : null,
        });
        authorized = actor?.id === conn.therapistId;
      } else {
        authorized = verifyRoomClientToken(
          roomCode,
          typeof msg.clientRoomToken === 'string' ? msg.clientRoomToken : null
        );
      }

      if (!authorized) {
        sendWsJson(ws, { type: 'error', message: 'Unauthorized for this call room.' });
        return;
      }

      const room = callRooms.get(roomCode) ?? {
        clientAlias: conn.clientAlias,
        therapistName: conn.therapistName,
        messages: [],
      };
      let hadPendingLeaveTimer = false;
      if (room.leaveTimers?.[role]) {
        clearTimeout(room.leaveTimers[role]);
        delete room.leaveTimers[role];
        hadPendingLeaveTimer = true;
      }

      const incomingInstanceId =
        typeof msg.clientInstanceId === 'string' && msg.clientInstanceId.trim()
          ? msg.clientInstanceId.trim().slice(0, 80)
          : undefined;
      const prevInstanceId = room.instanceIds?.[role];
      const isSameInstanceReconnect = Boolean(
        incomingInstanceId &&
          prevInstanceId &&
          prevInstanceId === incomingInstanceId &&
          (room[role] !== undefined || hadPendingLeaveTimer)
      );
      const hadPriorConnection =
        room[role] !== undefined || hadPendingLeaveTimer || Boolean(prevInstanceId);
      const peerRestarted = hadPriorConnection && !isSameInstanceReconnect;

      room.instanceIds = room.instanceIds ?? {};
      if (incomingInstanceId) {
        room.instanceIds[role] = incomingInstanceId;
      } else {
        delete room.instanceIds[role];
      }

      room.clientAlias = conn.clientAlias;
      room.therapistName = conn.therapistName;
      room[role] = ws;
      callRooms.set(roomCode, room);
      joinedRoomCode = roomCode;
      joinedRole = role;

      const otherRole = role === 'client' ? 'therapist' : 'client';
      const otherSocket = room[otherRole];

      sendWsJson(ws, {
        type: 'joined',
        roomCode,
        role,
        peerPresent: Boolean(otherSocket && otherSocket.readyState === WebSocket.OPEN),
        messages: room.messages,
        sharedMemorySnapshot: conn.sharedMemorySnapshot,
      });

      if (otherSocket && otherSocket.readyState === WebSocket.OPEN) {
        await markConnectionActive(roomCode);
        if (!isSameInstanceReconnect) {
          sendWsJson(otherSocket, {
            type: 'peer_joined',
            peerRole: role,
            peerRestarted,
          });
        }
      }
      return;
    }

    if (msg.type === 'share_reflection' && joinedRoomCode && msg.reflection) {
      const room = callRooms.get(joinedRoomCode);
      if (!room) return;
      const summary =
        typeof msg.reflection.summary === 'string'
          ? msg.reflection.summary.trim().slice(0, 1000)
          : '';
      if (!summary) return;
      const moodLabel =
        typeof msg.reflection.moodLabel === 'string' && msg.reflection.moodLabel.trim()
          ? msg.reflection.moodLabel.trim().slice(0, 120)
          : 'Live Shared Reflection';
      const moodScore =
        typeof msg.reflection.moodScore === 'number' &&
        Number.isFinite(msg.reflection.moodScore)
          ? Math.max(1, Math.min(10, Math.round(msg.reflection.moodScore)))
          : null;
      const takeaways = Array.isArray(msg.reflection.takeaways)
        ? msg.reflection.takeaways
            .map((t) => String(t).trim().slice(0, 240))
            .filter(Boolean)
            .slice(0, 5)
        : [];

      const updatedSnapshot = await appendReflectionToConnection(joinedRoomCode, {
        moodScore,
        moodLabel,
        summary,
        takeaways,
      });
      if (updatedSnapshot) {
        if (room.client && room.client.readyState === WebSocket.OPEN) {
          sendWsJson(room.client, {
            type: 'reflection_updated',
            roomCode: joinedRoomCode,
            sharedMemorySnapshot: updatedSnapshot,
          });
        }
        if (room.therapist && room.therapist.readyState === WebSocket.OPEN) {
          sendWsJson(room.therapist, {
            type: 'reflection_updated',
            roomCode: joinedRoomCode,
            sharedMemorySnapshot: updatedSnapshot,
          });
        }
      }
      return;
    }

    if (msg.type === 'media_state' && joinedRoomCode && joinedRole && msg.payload) {
      const room = callRooms.get(joinedRoomCode);
      if (!room) return;
      const target = joinedRole === 'client' ? room.therapist : room.client;
      if (target && target.readyState === WebSocket.OPEN) {
        sendWsJson(target, {
          type: 'media_state',
          from: joinedRole,
          payload: msg.payload,
        });
      }
      return;
    }

    if (msg.type === 'chat_message' && joinedRoomCode && joinedRole) {
      const room = callRooms.get(joinedRoomCode);
      if (!room) return;
      const cleanText =
        typeof msg.text === 'string' ? msg.text.replace(/\r\n/g, '\n').trim().slice(0, 2000) : '';
      if (!cleanText) return;
      const msgId =
        typeof msg.id === 'string' && msg.id.trim().length > 0
          ? msg.id.trim().slice(0, 80)
          : `rm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      if (room.messages.some((m) => m.id === msgId)) return;

      const entry: TherapistRoomMessage = {
        id: msgId,
        senderRole: joinedRole,
        senderName: joinedRole === 'client' ? room.clientAlias : room.therapistName,
        text: cleanText,
        timestamp: new Date().toISOString(),
      };
      room.messages = [...room.messages, entry].slice(-200);

      if (room.client && room.client.readyState === WebSocket.OPEN) {
        sendWsJson(room.client, {
          type: 'chat_message',
          roomCode: joinedRoomCode,
          message: entry,
        });
      }
      if (room.therapist && room.therapist.readyState === WebSocket.OPEN) {
        sendWsJson(room.therapist, {
          type: 'chat_message',
          roomCode: joinedRoomCode,
          message: entry,
        });
      }
      return;
    }

    if (msg.type === 'signal' && joinedRoomCode && joinedRole && msg.payload) {
      const room = callRooms.get(joinedRoomCode);
      if (!room) return;
      const target = joinedRole === 'client' ? room.therapist : room.client;
      if (target && target.readyState === WebSocket.OPEN) {
        sendWsJson(target, {
          type: 'signal',
          from: joinedRole,
          payload: msg.payload,
        });
      }
      return;
    }

    if (msg.type === 'end_call' && joinedRoomCode) {
      const roomCode = joinedRoomCode;
      await endTherapistConnection(roomCode, msg.durationSeconds);
      const room = callRooms.get(roomCode);
      if (room) {
        clearRoomLeaveTimers(room);
        if (room.client) sendWsJson(room.client, { type: 'call_ended', roomCode });
        if (room.therapist) sendWsJson(room.therapist, { type: 'call_ended', roomCode });
        callRooms.delete(roomCode);
      }
    }
  });
});

server.on('upgrade', (request, socket, head) => {
  try {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
      return;
    }
    if (pathname === '/ws/therapist-call') {
      therapistWss.handleUpgrade(request, socket, head, (ws) => {
        therapistWss.emit('connection', ws, request);
      });
      return;
    }
    socket.destroy();
  } catch {
    socket.destroy();
  }
});

wss.on('connection', (clientWs, upgradeReq) => {
  let liveSession: Session | null = null;
  let isClosed = false;
  let crisisTriggered = false;
  let rollingInputWindow = '';
  const upgradeCookieToken = parseCookieValue(
    upgradeReq?.headers?.cookie,
    SESSION_COOKIE_NAME
  );

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    if (liveSession) {
      try {
        liveSession.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
    }
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);

  clientWs.on('message', async (raw) => {
    if (isClosed) return;

    let msg: {
      type?: string;
      idToken?: string;
      data?: string;
      preScreening?: unknown;
      recentThread?: unknown;
      threadId?: string | number | null;
    };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'start' && !liveSession) {
      try {
        if (!process.env.GEMINI_API_KEY) {
          sendWsJson(clientWs, {
            type: 'error',
            message:
              'Gemini API key is not set. Please select or add GEMINI_API_KEY in Settings > Secrets.',
          });
          cleanup();
          return;
        }

        let recentMemories: Awaited<ReturnType<typeof getRecentSessionSummaries>> = [];
        let recentThread: ConversationMessage[] = sanitizeConversationHistory(
          msg.recentThread,
          24
        );
        const wsThreadNumericId = parseDbThreadId(msg.threadId);

        const wsAuthToken =
          typeof msg.idToken === 'string' && msg.idToken.length > 0
            ? msg.idToken
            : upgradeCookieToken;

        if (wsAuthToken) {
          try {
            const verified = await verifyBearerToken(wsAuthToken);
            if (verified) {
              recentMemories = await getRecentSessionSummaries(verified.dbUser.id, 3);
              if (recentThread.length === 0 && wsThreadNumericId) {
                const loaded = await getThreadMessagesForUser(
                  verified.dbUser.id,
                  wsThreadNumericId,
                  24
                );
                if (loaded) {
                  recentThread = loaded;
                }
              }
            }
          } catch (authErr) {
            console.warn('Live call auth verification skipped:', authErr);
          }
        }

        const preScreening = sanitizePreScreeningProfile(msg.preScreening);
        const companionName = preScreening?.companionName?.trim() || 'StillMind';
        const voiceName =
          preScreening?.companionVoice === 'male' ? 'Charon' : 'Kore';
        const systemInstruction = buildTherapistSystemInstruction(
          recentMemories,
          preScreening,
          { mode: 'call', recentThread }
        );

        const session = await liveAi.live.connect({
          model: 'gemini-3.8-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            realtimeInputConfig: {
              automaticActivityDetection: {
                startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
                endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
                prefixPaddingMs: 250,
                silenceDurationMs: 1900,
              },
            },
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              sendWsJson(clientWs, {
                type: 'ready',
                memoryCount: recentMemories.length,
              });
            },
            onmessage: (message: LiveServerMessage) => {
              if (isClosed || crisisTriggered) return;

              const content = message.serverContent;

              if (content?.interrupted) {
                sendWsJson(clientWs, { type: 'interrupted' });
              }

              if (content?.inputTranscription?.text) {
                const chunk = content.inputTranscription.text;
                rollingInputWindow = `${rollingInputWindow} ${chunk}`.slice(-280);

                const crisisCheck = detectCrisisKeywords(rollingInputWindow);
                if (crisisCheck.triggered) {
                  crisisTriggered = true;
                  sendWsJson(clientWs, {
                    type: 'inputTranscript',
                    text: chunk,
                  });
                  sendWsJson(clientWs, {
                    type: 'crisis',
                    matchedTerm: crisisCheck.matchedTerm,
                  });
                  cleanup();
                  return;
                }

                sendWsJson(clientWs, {
                  type: 'inputTranscript',
                  text: chunk,
                });
              }

              if (content?.outputTranscription?.text) {
                sendWsJson(clientWs, {
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                });
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendWsJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }

              if (content?.turnComplete) {
                sendWsJson(clientWs, { type: 'turnComplete' });
              }
            },
            onerror: (err) => {
              console.error('Gemini Live error:', err);
              sendWsJson(clientWs, {
                type: 'error',
                message: 'Voice connection interrupted. Please try again.',
              });
            },
            onclose: () => {
              if (!isClosed && !crisisTriggered) {
                sendWsJson(clientWs, { type: 'closed' });
              }
              cleanup();
            },
          },
        });

        if (isClosed) {
          session.close();
          return;
        }

        liveSession = session;

        // Warm opening greeting on call answer (continuing seamlessly if there's synced chat/call history)
        const nameHint =
          preScreening?.preferredName && preScreening.preferredName !== 'Friend'
            ? preScreening.preferredName
            : null;
        const lastMessage = recentThread[recentThread.length - 1];
        const greetingPrompt =
          recentThread.length > 0
            ? `The caller (${nameHint ?? 'user'}) just switched into this live voice call from your ongoing text/call thread (last message was from ${lastMessage.role === 'user' ? 'the caller' : 'you'}: "${lastMessage.text.slice(0, 120)}"). Speak as ${companionName}. Greet ${nameHint ?? 'them'} warmly in 1-2 short sentences, matching their exact regional or global language, way of talking, formality, and emotional tone from the thread, and seamlessly ask one gentle, curious follow-up that goes one layer deeper without making them repeat anything.`
            : recentMemories.length > 0
              ? `The phone call just connected. Speak as ${companionName}. Greet ${nameHint ? nameHint : 'the returning caller'} warmly in 1-2 short soothing sentences, gently referencing past context or today's check-in focus if natural, and mirror their language, way of talking, and curiosity as soon as they speak.`
              : preScreening
                ? `The phone call just connected. Speak as ${companionName}. Greet ${nameHint ? nameHint : 'the caller'} warmly in 1-2 short soothing sentences, gently acknowledging what brought them here today (${preScreening.primaryReason}), and mirror their language and way of talking to invite deeper self-exploration.`
                : `The phone call just connected. Speak as ${companionName}. Greet the caller warmly in 1-2 short soothing sentences, invite them to share what's sitting on their mind, and mirror their exact language and way of talking as they speak.`;

        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: greetingPrompt }] }],
          turnComplete: true,
        });
      } catch (err: unknown) {
        console.error('Failed to initialize Gemini Live session:', err);
        const errMsg =
          err instanceof Error ? err.message : 'Unable to connect voice session.';
        sendWsJson(clientWs, { type: 'error', message: errMsg });
        cleanup();
      }
      return;
    }

    if (msg.type === 'audio' && liveSession && !crisisTriggered && msg.data) {
      try {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch (err) {
        console.warn('Error forwarding audio frame:', err);
      }
      return;
    }

    if (msg.type === 'stop') {
      cleanup();
    }
  });
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`StillMind voice server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
