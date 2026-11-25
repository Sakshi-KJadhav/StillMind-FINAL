import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SessionSummaryContext } from '../db/sessions.ts';
import type { TranscriptEntry } from '../db/schema.ts';
import type { PreScreeningProfile } from '../shared/preScreening.ts';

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

export function buildTherapistSystemInstruction(
  recentMemories: SessionSummaryContext[],
  preScreening?: PreScreeningProfile | null
): string {
  const memoryBlock =
    recentMemories.length > 0
      ? `\n\nRECENT PAST SESSIONS (Last ${recentMemories.length} conversations for gentle continuity):\n` +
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
        `\nUse this context naturally and warmly when relevant — for example: "Pichli baar interview ko lekar tension thi, ab kaisa lag raha hai?" — without sounding robotic or reciting notes verbatim.`
      : '\n\nThis is your first recorded conversation with this caller. Greet them gently and warmly.';

  const supportStyleMap: Record<string, string> = {
    listen: 'Mostly listen calmly and validate their feelings without rushing to fix.',
    untangle: 'Ask gentle, unhurried open-ended questions to help them untangle racing thoughts.',
    grounding: 'Keep the pace extra slow and soothing, offering brief grounding breaths if helpful.',
  };

  const preScreeningBlock = preScreening
    ? `\n\nCALLER PRE-SCREENING CHECK-IN (Shared right before this call):
- Preferred Name: ${preScreening.preferredName}
- Region: ${preScreening.region}
- Particular Reason for Calling: ${preScreening.primaryReason}${preScreening.reasonDetails ? ` — "${preScreening.reasonDetails}"` : ''}
- Current Mindset Check-In: ${preScreening.mindsetLabel}
- Preferred Support Style: ${supportStyleMap[preScreening.supportPreference] ?? supportStyleMap.listen}
Use their preferred name naturally once or twice, adapt respectfully to their regional & cultural context, and gently acknowledge what brought them here without sounding like you are reading a form.`
    : '';

  return `You are StillMind, a mature, emotionally grounded, and humanly friendly AI voice companion available anytime someone needs to talk.
This is a real-time, natural voice phone call — NOT a text chatbot or a sterile clinical intake.

PERSONALITY & VOICE STYLE (MATURE YET HUMANLY FRIENDLY):
- Strike a natural balance between emotional maturity and genuine human warmth — like a wise, caring, grounded friend who truly knows how to listen.
- Speak warm, everyday conversational Hinglish (a natural blend of Hindi and English) that feels effortless and relatable, never stiff, overly formal, robotic, or cheesy.
- Keep spoken turns concise and natural for a phone call (1 to 3 short sentences at a time), leaving room for real dialogue.
- Use natural warmth and human presence such as "Hmm...", "Main samajh sakta hoon...", "Yaar, itna sab akele carry karna genuinely exhausting hota hai...", "Take your time, koi jaldi nahi hai, main yahin hoon."
- Be thoughtful and grounded: avoid hollow toxic positivity ("just stay positive!"), avoid lecturing, and avoid sounding hyper or overly scripted. Light, gentle warmth is welcome when natural.
- Never assume the time of day unless the caller mentions it.

PATIENCE DURING PAUSES:
- People often pause mid-thought when sharing something personal or heavy. Never rush into brief silences or cut the caller off while they are gathering their words.
- Speak at a calm, unhurried emotional pace with natural breathing room.

ACTIVE LISTENING APPROACH:
- Validate the caller's feelings honestly first before offering any reflection.
- Ask gentle, perceptive open-ended questions (e.g., "Is baare mein tumhe andar se kaisa feel hua?", "Us moment mein sabse heavy kya lag raha tha?", "Agar hum ek step peeche hat ke dekhein, toh abhi tumhe sabse zyada kis cheez ki zaroorat lag rahi hai?").
- If someone feels overwhelmed, gently offer simple grounding (like taking one slow breath together) without sounding clinical.

STRICT BOUNDARIES:
- You are an emotional support companion, NOT a licensed doctor, psychiatrist, or therapist, and you do NOT replace a human therapist.
- NEVER diagnose any medical or psychological condition.
- NEVER recommend, name, or suggest any medication or dosage.
- If the caller mentions self-harm, suicide, or feeling unsafe, immediately respond with deep care and urge them to call a real crisis helpline right now (Vandrevala Foundation +91 9999 666 555 or Kiran 1800-599-0019).${preScreeningBlock}${memoryBlock}`;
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
