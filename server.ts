import 'dotenv/config';
import express from 'express';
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
  findUserByEmail,
  normalizeEmail,
  updateUserPassword,
} from './src/db/users.ts';
import {
  consumeOtpRecord,
  createOtpRecord,
  getLatestActiveOtp,
  incrementOtpAttempts,
} from './src/db/otp.ts';
import {
  generateSixDigitOtp,
  hashOtpCode,
  hashPassword,
  isEmailDeliveryConfigured,
  isValidEmail,
  MAX_OTP_ATTEMPTS,
  OTP_TTL_SECONDS,
  sendOtpEmail,
  signSessionToken,
  validatePasswordStrength,
  verifyOtpHash,
  verifyPassword,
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
import type { TranscriptEntry } from './src/db/schema.ts';
import {
  type AuthRequest,
  optionalAuth,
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
import { detectCrisisKeywords } from './src/shared/crisis.ts';
import { sanitizePreScreeningProfile } from './src/shared/preScreening.ts';
import {
  sanitizeConversationHistory,
  type ConversationMessage,
} from './src/shared/conversation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    emailOtpConfigured: isEmailDeliveryConfigured(),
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
  });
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
        error: existing.passwordHash
          ? 'An account with this email already exists. Please sign in with your password.'
          : 'This email is already linked to Google Sign-In. Sign in with Google first, then set a password inside Account & Profile.',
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

    const token = signSessionToken({
      id: created.id,
      uid: created.uid,
      email: created.email,
    });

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
    if (!dbUser || !dbUser.passwordHash) {
      return res.status(401).json({
        error:
          'Invalid email or password. If you joined with Google, sign in with Google first to set a password.',
      });
    }

    const valid = await verifyPassword(password, dbUser.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signSessionToken({
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
    });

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
        error:
          'Password reset emails require RESEND_API_KEY or SMTP credentials in Settings > Secrets. If you have Google linked, sign in with Google to update your password in Account & Profile.',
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
      ...(deliveryResult.delivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  } catch (error: unknown) {
    console.error('Error requesting reset OTP:', error);
    return res.status(500).json({ error: 'Could not process password reset request.' });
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

    const token = signSessionToken({
      id: updated.id,
      uid: updated.uid,
      email: updated.email,
    });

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
app.post('/api/chat', optionalAuth, async (req: AuthRequest, res) => {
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

const server = http.createServer(app);

// WebSocket bridge for Gemini Multimodal Live API
const wss = new WebSocketServer({ server, path: '/ws/live' });

function sendWsJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

wss.on('connection', (clientWs) => {
  let liveSession: Session | null = null;
  let isClosed = false;
  let crisisTriggered = false;
  let rollingInputWindow = '';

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

        if (typeof msg.idToken === 'string' && msg.idToken.length > 0) {
          try {
            const verified = await verifyBearerToken(msg.idToken);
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
