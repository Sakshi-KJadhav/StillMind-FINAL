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
import { adminAuth } from './src/lib/firebase-admin.ts';
import { getOrCreateUser } from './src/db/users.ts';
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
  getUserConversationMessages,
} from './src/db/messages.ts';
import type { TranscriptEntry } from './src/db/schema.ts';
import { type AuthRequest, optionalAuth, requireAuth } from './src/middleware/auth.ts';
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
  });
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

// Load unified chat + voice call thread for authenticated user
app.get('/api/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const messages = await getUserConversationMessages(req.dbUser!.id, 60);
    res.json({ messages });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load messages.';
    res.status(500).json({ error: msg });
  }
});

// Sync finalized voice-call turns into the persistent WhatsApp-style thread
app.post('/api/messages/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawEntries = sanitizeConversationHistory(req.body?.messages, 60);
    if (rawEntries.length === 0) {
      return res.json({ synced: 0 });
    }
    const inserted = await appendConversationMessages(
      req.dbUser!.id,
      rawEntries.map((item) => ({
        role: item.role,
        text: item.text,
        channel: item.channel,
        createdAt: new Date(item.timestamp),
      }))
    );
    res.json({ synced: inserted.length, messages: inserted });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to sync call messages.';
    res.status(500).json({ error: msg });
  }
});

// WhatsApp-style text chat endpoint sharing context with voice calls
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
    let recentThread = sanitizeConversationHistory(req.body?.history, 30);
    let recentMemories: Awaited<ReturnType<typeof getRecentSessionSummaries>> = [];

    if (req.dbUser) {
      try {
        recentMemories = await getRecentSessionSummaries(req.dbUser.id, 3);
        if (recentThread.length === 0) {
          recentThread = await getUserConversationMessages(req.dbUser.id, 30);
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

    if (req.dbUser) {
      try {
        await appendConversationMessages(req.dbUser.id, [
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
        ]);
        savedToMemory = true;
      } catch (dbErr) {
        console.warn('Non-fatal chat message save error:', dbErr);
      }
    }

    return res.json({
      reply,
      timestamp: now.toISOString(),
      savedToMemory,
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

// Delete all memories and synced conversation history for the authenticated user
app.delete('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    await deleteAllUserSessions(req.dbUser!.id);
    await deleteAllUserMessages(req.dbUser!.id);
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

        if (typeof msg.idToken === 'string' && msg.idToken.length > 0) {
          try {
            const decoded = await adminAuth.verifyIdToken(msg.idToken);
            const dbUser = await getOrCreateUser(
              decoded.uid,
              decoded.email ?? '',
              typeof decoded.name === 'string' ? decoded.name : null
            );
            recentMemories = await getRecentSessionSummaries(dbUser.id, 3);
            if (recentThread.length === 0) {
              recentThread = await getUserConversationMessages(dbUser.id, 24);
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
            ? `The caller (${nameHint ?? 'user'}) just switched into this live voice call from your ongoing text/call thread (last message was from ${lastMessage.role === 'user' ? 'the caller' : 'you'}: "${lastMessage.text.slice(0, 120)}"). Speak as ${companionName}. Greet ${nameHint ?? 'them'} warmly in 1-2 short sentences, matching the exact language (English, Hinglish, or Hindi), formality, and emotional tone from the thread, and continue right where your conversation left off so they don't have to repeat what they just texted.`
            : recentMemories.length > 0
              ? `The phone call just connected. Speak as ${companionName}. Greet ${nameHint ? nameHint : 'the returning caller'} warmly in 1-2 short soothing sentences, gently referencing past context or today's check-in focus if natural, and mirror their language and tone as soon as they speak.`
              : preScreening
                ? `The phone call just connected. Speak as ${companionName}. Greet ${nameHint ? nameHint : 'the caller'} warmly in 1-2 short soothing sentences, gently acknowledging what brought them here today (${preScreening.primaryReason}), and mirror their language and tone as soon as they speak.`
                : `The phone call just connected. Speak as ${companionName}. Greet the caller warmly in 1-2 short soothing sentences, invite them to share what's on their mind, and mirror their language and tone as they speak.`;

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
