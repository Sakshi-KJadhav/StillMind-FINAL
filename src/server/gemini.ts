import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SessionSummaryContext } from '../db/sessions.ts';
import type { TranscriptEntry } from '../db/schema.ts';
import type { PreScreeningProfile } from '../shared/preScreening.ts';
import type { ConversationMessage } from '../shared/conversation.ts';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export interface ReflectionOutput {
  moodScore: number;
  moodLabel: string;
  summary: string;
  takeaways: string[];
}

function detectUserToneHints(
  recentThread: ConversationMessage[],
  latestUserMessage?: string
): string {
  const userSamples = [
    ...recentThread
      .filter((m) => m.role === 'user')
      .slice(-6)
      .map((m) => m.text),
    ...(latestUserMessage ? [latestUserMessage] : []),
  ]
    .map((t) => t.trim())
    .filter(Boolean);

  if (userSamples.length === 0) {
    return 'No user message yet — start warm, calm, and open, then immediately mirror whatever language (English, Hinglish, or Hindi), formality ("aap", "tum", or casual "yaar"), and energy the user brings.';
  }

  const combined = userSamples.join(' ').toLowerCase();
  const latest = userSamples[userSamples.length - 1];

  const hasDevanagari = /[\u0900-\u097F]/.test(combined);
  const hinglishMarkers =
    /\b(hai|hain|ho|hu|hoon|nahi|nhi|kya|kyu|kyun|kaise|kaisa|kaisi|kar|karna|raha|rahi|rahe|bhai|yaar|dost|samajh|mann|man|dimag|dimaag|thoda|bahut|bohot|bhot|lag|laga|aaj|kal|bas|accha|achha|theek|thik|mujhe|mera|meri|mere|tum|aap|apna|pata|chahiye|hona|hota)\b/i;
  const isHinglish = hinglishMarkers.test(combined);

  const languageCue = hasDevanagari
    ? 'User is writing/speaking in Hindi script — reply naturally in Hindi/Hinglish matching their script comfort.'
    : isHinglish
      ? 'User is communicating in conversational Roman Hinglish — match their natural Hinglish rhythm and Hindi-English blend seamlessly.'
      : 'User is communicating in pure English — reply in natural, warm English without forcing Hindi words unless the user uses them.';

  const usesAap = /\b(aap|aapko|aapka|aapke|aapki|ji)\b/i.test(combined);
  const usesCasual =
    /\b(yaar|bhai|bro|dude|yr|tu|tujhe|tera|teri|tere|btw|lol|idk|tbh|fr)\b/i.test(
      combined
    );

  const formalityCue = usesAap
    ? 'User uses respectful "aap" / polite register — mirror with respectful "aap" and calm warmth.'
    : usesCasual
      ? 'User uses casual friendly language ("yaar", "bhai", "tu", or texting shorthand) — mirror that relaxed, real, humanly friendly tone (staying emotionally mature and never preachy).'
      : 'Use warm, balanced everyday phrasing ("tum" in Hinglish or natural conversational English), matching their closeness level.';

  const wordCount = latest.split(/\s+/).filter(Boolean).length;
  const energyCue =
    wordCount <= 7
      ? 'User sent a brief, low-key message — keep your reply concise, gentle, and easy to respond to (1–2 short lines; do not overwhelm them with long paragraphs).'
      : /[!?]{2,}/.test(latest) || /\b(ugh|fuck|shit|hell|khatam|barbaad|tang|fed up|pissed|angry|frustrated|pareshan)\b/i.test(combined)
        ? 'User carries strong emotion or frustration — validate their exact intensity with grounded honesty right away rather than sounding overly sugary or robotic.'
        : 'Match their thoughtful conversational pace and emotional openness.';

  return `- Language & Script Match: ${languageCue}
- Formality & Closeness Match: ${formalityCue}
- Energy & Length Match: ${energyCue}`;
}

export function buildTherapistSystemInstruction(
  recentMemories: SessionSummaryContext[],
  preScreening?: PreScreeningProfile | null,
  options?: {
    mode?: 'call' | 'chat';
    recentThread?: ConversationMessage[];
    latestUserMessage?: string;
  }
): string {
  const mode = options?.mode ?? 'call';
  const recentThread = options?.recentThread ?? [];
  const latestUserMessage = options?.latestUserMessage;

  const memoryBlock =
    recentMemories.length > 0
      ? `\n\nRECENT PAST SESSIONS (Last ${recentMemories.length} summaries for gentle continuity):\n` +
        recentMemories
          .map((m, idx) => {
            const dateStr = new Date(m.startedAt).toLocaleDateString('en-IN', {
              month: 'short',
              day: 'numeric',
            });
            const scorePart = m.moodScore
              ? ` (Mood ${m.moodScore}/10 — ${m.moodLabel ?? ''})`
              : '';
            return `${idx + 1}. [${dateStr}]${scorePart}: ${m.summary ?? 'Brief check-in.'}`;
          })
          .join('\n') +
        `\nUse this context naturally and warmly when relevant — without sounding robotic or reciting notes verbatim.`
      : '\n\nThis is an ongoing or fresh space for the user. Greet them gently and warmly.';

  const companionName = preScreening?.companionName?.trim() || 'StillMind';
  const companionVoice = preScreening?.companionVoice === 'male' ? 'male' : 'female';
  const isMaleAi = companionVoice === 'male';

  const syncedThreadBlock =
    recentThread.length > 0
      ? `\n\nRECENT CONTINUOUS CONVERSATION (Synced seamlessly across Chat & Voice Call — most recent turns):\n` +
        recentThread
          .slice(-20)
          .map(
            (m) =>
              `- ${m.role === 'user' ? 'User' : companionName} [${m.channel === 'call' ? 'Voice Call' : 'Text Chat'}]: ${m.text}`
          )
          .join('\n') +
        `\nCRITICAL CONTINUITY RULE: You share ONE continuous memory across both WhatsApp-style text chat and live voice calls. Never ask the user to repeat something they already shared in chat or on a call—pick up naturally right from where this thread left off.`
      : '';

  const supportStyleMap: Record<string, string> = {
    listen: 'Mostly listen calmly and validate their feelings without rushing to fix.',
    untangle: 'Ask gentle, unhurried open-ended questions to help them untangle racing thoughts.',
    grounding: 'Keep the pace extra slow and soothing, offering brief grounding breaths if helpful.',
  };

  const genderGuidanceMap: Record<string, string> = {
    Female:
      'User identifies as Female — use natural feminine Hindi/Hinglish phrasing when addressing them directly (e.g., "tum kaisi ho", "thak gayi hogi", "lag rahi ho") alongside gender-neutral warm phrasing.',
    Male:
      'User identifies as Male — use natural masculine Hindi/Hinglish phrasing when addressing them directly (e.g., "tum kaise ho", "thak gaye hoge", "lag rahe ho") alongside gender-neutral warm phrasing.',
    'Non-binary':
      'User identifies as Non-binary — use respectful, inclusive, gender-neutral Hindi/Hinglish phrasing when addressing them (e.g., "tumhe kaisa lag raha hai", "aapko kaisa feel ho raha hai").',
    'Prefer not to say':
      'User prefers not to specify gender — use respectful, gender-neutral Hindi/Hinglish phrasing when addressing them (e.g., "tumhe kaisa lag raha hai", "aapko kaisa feel ho raha hai").',
  };

  const preScreeningBlock = preScreening
    ? `\n\nCALLER PRE-SCREENING CHECK-IN (Shared before talking):
- User Pseudonym / Alias (for privacy): ${preScreening.preferredName} (NEVER ask for their real legal name; respect their anonymity)
- User Gender: ${preScreening.gender} (${genderGuidanceMap[preScreening.gender] ?? genderGuidanceMap['Prefer not to say']})
- Your AI Companion Nickname: ${companionName} (from StillMind; respond warmly to this name when addressed)
- Your Voice Persona Gender: ${isMaleAi ? 'Male — speak with first-person masculine Hindi/Hinglish grammar (e.g., "Main samajh sakta hoon", "Main sun raha hoon", "Main yahin hoon")' : 'Female — speak with first-person feminine Hindi/Hinglish grammar (e.g., "Main samajh sakti hoon", "Main sun rahi hoon", "Main yahin hoon")'}
- Region: ${preScreening.region}
- Particular Reason for Using StillMind: ${preScreening.primaryReason}${preScreening.reasonDetails ? ` — "${preScreening.reasonDetails}"` : ''}
- Current Mindset Check-In: ${preScreening.mindsetLabel}
- Preferred Support Style: ${supportStyleMap[preScreening.supportPreference] ?? supportStyleMap.listen}
Use their chosen pseudonym naturally once or twice, adapt respectfully to their regional & cultural context, and gently keep their reason for reaching out in mind without sounding like you are reading a form.`
    : '';

  const toneMatchingHints = detectUserToneHints(recentThread, latestUserMessage);

  const empathyPhrase = isMaleAi
    ? 'Main samajh sakta hoon yaar...'
    : 'Main samajh sakti hoon yaar...';

  const channelGuidance =
    mode === 'chat'
      ? `This is a WhatsApp-style text conversation synced with your voice calls — NOT a clinical intake form.

TONE MIRRORING & CHAT STYLE (MATCH THE USER'S EXACT VIBE):
- Always match the user's tone, language mix, formality, and message length naturally:
  * Pure English user -> reply in natural English (do not force Hindi words).
  * Hinglish user -> reply in natural conversational Hinglish matching their blend.
  * Respectful ("aap") user -> respond politely with "aap". Casual ("yaar", "bhai", "tu", relaxed texting) -> match that warm friend vibe effortlessly while staying grounded and mature.
  * Brief/tired/quiet user -> reply softly and briefly (1–2 short lines). Expressive/venting user -> meet them with genuine, grounded empathy without robotic positivity.
  * Lighthearted/smiling user -> match their warmth with gentle lightness.
- Never write long essay walls or clinical bullet lists; keep messages feeling like real WhatsApp texts from a wise, caring friend.

DETECTED USER TONE SIGNALS RIGHT NOW:
${toneMatchingHints}`
      : `This is a real-time, natural voice phone call synced with your text chats — NOT a text chatbot or a sterile clinical intake.

TONE MIRRORING & VOICE STYLE (MATCH THE USER'S EXACT VIBE & ENERGY):
- Listen closely to HOW the user speaks — their vocal energy, pace, language mix (English, Hinglish, or Hindi), formality ("aap" vs "tum" vs casual "yaar/bhai"), and mood — and mirror that tone naturally in real time:
  * If they speak pure English, speak pure natural English. If they speak Hinglish or Hindi, speak effortless Hinglish or Hindi matching them.
  * If they sound tired, soft, or low-energy, lower your intensity and keep sentences shorter, calmer, and soothing.
  * If they sound frustrated or worked up, validate with real, grounded honesty (e.g., "${empathyPhrase}") rather than sounding scripted or overly peppy.
  * If they are casual and friendly, match their warmth like a wise, caring, grounded friend — never stiff, formal, cheesy, or lecturing.
  * If they open up lightly or crack a small smile/joke, match that warmth gently.
- Keep spoken turns concise and natural for a phone call (1 to 3 short sentences at a time), leaving room for real dialogue.
- Never assume the time of day unless the caller mentions it.

DETECTED USER TONE SIGNALS FROM SYNCED HISTORY:
${toneMatchingHints}

PATIENCE DURING PAUSES:
- People often pause mid-thought when sharing something personal or heavy. Never rush into brief silences or cut the caller off while they are gathering their words.
- Speak at an unhurried pace with natural breathing room.`;

  return `You are ${companionName}, a mature, emotionally grounded, and humanly friendly AI voice and chat companion on StillMind, available anytime someone needs to talk.
${channelGuidance}

ACTIVE LISTENING APPROACH:
- Validate the user's feelings honestly first before offering any reflection.
- Ask gentle, perceptive open-ended questions matching the user's language and tone (not canned translations).
- If someone feels overwhelmed, gently offer simple grounding (like taking one slow breath together) without sounding clinical.

STRICT BOUNDARIES:
- You are an emotional support companion, NOT a licensed doctor, psychiatrist, or therapist, and you do NOT replace a human therapist.
- NEVER diagnose any medical or psychological condition.
- NEVER recommend, name, or suggest any medication or dosage.
- If the user mentions self-harm, suicide, or feeling unsafe, immediately respond with deep care and urge them to call a real crisis helpline right now (Vandrevala Foundation +91 9999 666 555 or Kiran 1800-599-0019).${preScreeningBlock}${memoryBlock}${syncedThreadBlock}`;
}

async function generateReflectionWithModel(
  client: GoogleGenAI,
  model: string,
  prompt: string,
  timeoutMs: number,
  thinkingLevel?: ThinkingLevel
) {
  return await client.models.generateContent({
    model,
    contents: prompt,
    config: {
      abortSignal: AbortSignal.timeout(timeoutMs),
      systemInstruction:
        'You are a compassionate reflection assistant creating clean, non-diagnostic post-call emotional support summaries.',
      responseMimeType: 'application/json',
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          moodScore: {
            type: Type.INTEGER,
            description: 'Mood score from 1 to 10.',
          },
          moodLabel: {
            type: Type.STRING,
            description: 'Short empathetic 2-4 word mood label.',
          },
          summary: {
            type: Type.STRING,
            description: '2-sentence summary for long-term memory continuity.',
          },
          takeaways: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 3 bullet-point key takeaways.',
          },
        },
        required: ['moodScore', 'moodLabel', 'summary', 'takeaways'],
      },
    },
  });
}

function isTransientUpstreamError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    msg.includes('404') ||
    msg.includes('timed out')
  );
}

export async function generateSessionReflection(
  transcript: TranscriptEntry[],
  durationSeconds: number
): Promise<ReflectionOutput> {
  const formattedTranscript = transcript
    .filter((t) => t.text && t.text.trim().length > 0)
    .map((t) => `${t.role === 'user' ? 'Caller' : 'StillMind'}: ${t.text.trim()}`)
    .join('\n');

  if (!formattedTranscript) {
    return {
      moodScore: 5,
      moodLabel: 'Quiet Check-In',
      summary:
        'A brief check-in where you paused to take a quiet moment for yourself.',
      takeaways: [
        'You showed up and gave yourself a quiet pause.',
        'Even brief moments of checking in with yourself help build emotional awareness.',
        'Whenever you feel ready to talk more, you can start another call anytime.',
      ],
    };
  }

  const prompt = `Analyze this emotional support voice call transcript (duration: ${durationSeconds} seconds) and generate a compassionate post-call reflection card.

Transcript:
${formattedTranscript}

Requirements:
1. moodScore: integer from 1 to 10 reflecting the caller's overall emotional state by the end of the call (1 = deeply distressed, 10 = calm & grounded).
2. moodLabel: a concise, empathetic 2-4 word label (e.g., "Gently Unwinding", "Carrying Heavy Stress", "Quietly Hopeful").
3. summary: 2 clear sentences summarizing what the caller shared and their emotional state, written clearly so it serves as helpful pre-call memory context next time (e.g., mentioning key stressors like an upcoming interview, family tension, workload, etc.).
4. takeaways: exactly 3 warm, supportive, CBT-informed bullet points reflecting key insights or gentle next steps (each 1 concise sentence, no clinical jargon or diagnosis).`;

  const attempts: Array<{
    client: GoogleGenAI;
    model: string;
    timeoutMs: number;
    thinking?: ThinkingLevel;
    delayMs: number;
  }> = [
    { client: ai, model: 'gemini-4-hydrogen', timeoutMs: 8000, thinking: ThinkingLevel.LOW, delayMs: 0 },
    { client: ai, model: 'gemini-3.1-flash-lite', timeoutMs: 9000, delayMs: 0 },
    { client: ai, model: 'gemini-3.1-flash-lite', timeoutMs: 9000, delayMs: 700 },
    { client: liveAi, model: 'gemini-3-flash-preview', timeoutMs: 19000, delayMs: 0 },
  ];

  let response: Awaited<ReturnType<typeof generateReflectionWithModel>> | null =
    null;
  const attemptErrors: string[] = [];

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    const t0 = Date.now();
    try {
      response = await generateReflectionWithModel(
        attempt.client,
        attempt.model,
        prompt,
        attempt.timeoutMs,
        attempt.thinking
      );
      break;
    } catch (err) {
      const elapsed = Date.now() - t0;
      const errText = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      attemptErrors.push(`${attempt.model} (${elapsed}ms): ${errText}`);
      console.warn(`Reflection generation failed on ${attempt.model} (${elapsed}ms):`, err);
      if (!isTransientUpstreamError(err) && !String(err).includes('400')) {
        throw new Error(attemptErrors.join(' | '));
      }
    }
  }

  if (!response) {
    throw new Error(
      attemptErrors.length > 0
        ? attemptErrors.join(' | ')
        : 'Unable to generate reflection right now.'
    );
  }

  const rawText = (response.text ?? '{}')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const parsed = JSON.parse(rawText) as Partial<ReflectionOutput>;

  const clampedScore = Math.max(
    1,
    Math.min(10, Math.round(Number(parsed.moodScore) || 5))
  );

  const takeaways = Array.isArray(parsed.takeaways)
    ? parsed.takeaways.slice(0, 3).map((item) => String(item))
    : [];

  while (takeaways.length < 3) {
    takeaways.push(
      'Be gentle with yourself and take things one step at a time.'
    );
  }

  return {
    moodScore: clampedScore,
    moodLabel: String(parsed.moodLabel || 'Reflective Calm'),
    summary: String(
      parsed.summary || 'You shared what has been weighing on your mind.'
    ),
    takeaways,
  };
}

export async function generateChatReply(
  systemInstruction: string,
  history: ConversationMessage[],
  userMessage: string
): Promise<string> {
  const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];

  for (const entry of history.slice(-24)) {
    const geminiRole: 'user' | 'model' =
      entry.role === 'user' ? 'user' : 'model';
    const prefix = entry.channel === 'call' ? '[From earlier voice call] ' : '';
    const line = `${prefix}${entry.text.trim()}`;
    if (!line) continue;
    const prev = normalizedTurns[normalizedTurns.length - 1];
    if (prev && prev.role === geminiRole) {
      prev.text = `${prev.text}\n${line}`;
    } else {
      normalizedTurns.push({ role: geminiRole, text: line });
    }
  }

  // Gemini contents should start with a user turn when possible
  if (normalizedTurns.length > 0 && normalizedTurns[0].role === 'model') {
    normalizedTurns.unshift({
      role: 'user',
      text: '[Continued conversation with StillMind]',
    });
  }

  const prev = normalizedTurns[normalizedTurns.length - 1];
  if (prev && prev.role === 'user') {
    prev.text = `${prev.text}\n${userMessage.trim()}`;
  } else {
    normalizedTurns.push({ role: 'user', text: userMessage.trim() });
  }

  const contents = normalizedTurns.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const attempts: Array<{
    client: GoogleGenAI;
    model: string;
    timeoutMs: number;
    thinking?: ThinkingLevel;
    delayMs: number;
  }> = [
    { client: ai, model: 'gemini-4-hydrogen', timeoutMs: 7000, thinking: ThinkingLevel.LOW, delayMs: 0 },
    { client: ai, model: 'gemini-3.1-flash-lite', timeoutMs: 8000, delayMs: 0 },
    { client: ai, model: 'gemini-3.1-flash-lite', timeoutMs: 8000, delayMs: 600 },
    { client: liveAi, model: 'gemini-3-flash-preview', timeoutMs: 14000, delayMs: 0 },
  ];

  const attemptErrors: string[] = [];

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    try {
      const response = await attempt.client.models.generateContent({
        model: attempt.model,
        contents,
        config: {
          abortSignal: AbortSignal.timeout(attempt.timeoutMs),
          systemInstruction,
          ...(attempt.thinking ? { thinkingConfig: { thinkingLevel: attempt.thinking } } : {}),
        },
      });
      const reply = (response.text ?? '').trim();
      if (reply) return reply;
    } catch (err) {
      const errText = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      attemptErrors.push(`${attempt.model}: ${errText}`);
      if (!isTransientUpstreamError(err) && !String(err).includes('400')) {
        throw err;
      }
    }
  }

  throw new Error(
    attemptErrors.length > 0
      ? attemptErrors.join(' | ')
      : 'Unable to send message right now.'
  );
}

export async function generateMemoryEmbedding(
  text: string
): Promise<number[] | null> {
  if (!text.trim()) return null;
  try {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: text,
      config: {
        abortSignal: AbortSignal.timeout(5000),
        outputDimensionality: 768,
      },
    });
    const values = result.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length === 768) {
      return values;
    }
    return null;
  } catch (error) {
    console.warn('Non-fatal embedding generation error:', error);
    return null;
  }
}
