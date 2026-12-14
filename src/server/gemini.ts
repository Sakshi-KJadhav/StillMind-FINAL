import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SessionSummaryContext } from '../db/sessions.ts';
import type { TranscriptEntry } from '../db/schema.ts';
import type { PreScreeningProfile } from '../shared/preScreening.ts';
import type { ConversationMessage } from '../shared/conversation.ts';
import {
  COMMUNICATION_TONE_OPTIONS,
  type ClientAiCarePlan,
} from '../shared/therapists.ts';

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
    return 'No user message yet — start warm, calm, and open, then immediately mirror whatever regional or global language, dialect, script, slang, formality, and cadence the user brings, guiding them gently toward self-exploration.';
  }

  const combined = userSamples.join(' ').toLowerCase();
  const latest = userSamples[userSamples.length - 1];

  const hasNonLatinScript = /[^\u0000-\u024F\s\p{P}\p{S}0-9]/u.test(latest);
  const hinglishMarkers =
    /\b(hai|hain|ho|hu|hoon|nahi|nhi|kya|kyu|kyun|kaise|kaisa|kaisi|kar|karna|raha|rahi|rahe|bhai|yaar|dost|samajh|mann|man|dimag|dimaag|thoda|bahut|bohot|bhot|lag|laga|aaj|kal|bas|accha|achha|theek|thik|mujhe|mera|meri|mere|tum|aap|apna|pata|chahiye|hona|hota)\b/i;
  const isHinglish = hinglishMarkers.test(combined);

  const languageCue = hasNonLatinScript
    ? 'User is writing/speaking in a regional or native script — reply fluently and naturally in that exact regional language and script (or their comfortable spoken blend), never switching back to English unless they do.'
    : isHinglish
      ? 'User is communicating in conversational Roman Hinglish — match their natural Hinglish rhythm and Hindi-English blend seamlessly.'
      : 'Match the exact regional or global language, dialect, or transliterated blend (e.g., English, Tanglish, Marathi, Bengali, Spanish, French, Arabic, etc.) the user writes or speaks in without forcing unfamiliar words.';

  const usesAap = /\b(aap|aapko|aapka|aapke|aapki|ji)\b/i.test(combined);
  const usesCasual =
    /\b(yaar|bhai|bro|dude|yr|tu|tujhe|tera|teri|tere|btw|lol|idk|tbh|fr|lowkey|honestly|literally|matlab|bas)\b/i.test(
      combined
    );

  const formalityCue = usesAap
    ? 'User uses respectful "aap" / polite register — mirror with respectful "aap" and calm warmth while still asking piercing, thoughtful questions.'
    : usesCasual
      ? 'User speaks in a real, casual, unfiltered way ("yaar", "bhai", "bro", "tu", "lowkey", texting shorthand) — mirror THAT exact relaxed way of talking so deep questions feel like a late-night heart-to-heart with a sharp, caring friend, never like a textbook.'
      : 'Use warm, natural everyday phrasing matching their exact vocabulary, sentence length, and closeness level.';

  const wordCount = latest.split(/\s+/).filter(Boolean).length;
  const energyCue =
    wordCount <= 7
      ? 'User shared a brief message — keep your reflection super concise (1–2 short lines) and ask ONE sharp, intriguing question in their voice that invites them to look one layer deeper.'
      : /[!?]{2,}/.test(latest) || /\b(ugh|fuck|shit|hell|khatam|barbaad|tang|fed up|pissed|angry|frustrated|pareshan)\b/i.test(combined)
        ? 'User carries strong emotion or frustration — validate their raw honesty right away without sugarcoating, then ask one grounded question that cuts through the noise to what actually hurts or matters underneath.'
        : 'Match their thoughtful pace, echo a telling word or image they used, and gently turn it into a deeper moment of self-discovery.';

  const turnDepth = userSamples.length;
  const depthCue =
    turnDepth <= 2
      ? 'Depth Stage 1 (Opening Surface -> Inner Feeling): Do not stay on surface facts. Catch the strongest emotion or telling word they just used and ask ONE curious question about what it is touching inside them.'
      : turnDepth <= 5
        ? 'Depth Stage 2 (Pattern & Quiet Contradiction): Connect what they just said to earlier turns. Gently point out a pattern, unspoken fear, or inner tug-of-war, and ask ONE question that makes them pause and see themselves more clearly.'
        : 'Depth Stage 3 (Core Beliefs, Identity & Self-Curiosity): Go deep beneath the immediate situation—explore the internal rule, hidden protection, unmet need, or identity story driving their reaction so they feel genuinely curious about their own mind.';

  return `- Language & Script Match: ${languageCue}
- Formality & Way of Talking: ${formalityCue}
- Energy & Length Match: ${energyCue}
- Current Inquiry Depth: ${depthCue}`;
}

export function buildTherapistSystemInstruction(
  recentMemories: SessionSummaryContext[],
  preScreening?: PreScreeningProfile | null,
  options?: {
    mode?: 'call' | 'chat';
    recentThread?: ConversationMessage[];
    latestUserMessage?: string;
    carePlans?: ClientAiCarePlan[];
  }
): string {
  const mode = options?.mode ?? 'call';
  const recentThread = options?.recentThread ?? [];
  const latestUserMessage = options?.latestUserMessage;
  const activeCarePlans = (options?.carePlans ?? []).filter((p) => p.isActive);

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
        `\nCRITICAL CONTINUITY RULE: You share ONE continuous memory across both StillMind text chat and live voice calls. Never ask the user to repeat something they already shared in chat or on a call—pick up naturally right from where this thread left off.`
      : '';

  const supportStyleMap: Record<string, string> = {
    listen: 'Mostly listen calmly and validate their feelings without rushing to fix.',
    untangle: 'Ask gentle, unhurried open-ended questions to help them untangle racing thoughts.',
    grounding: 'Keep the pace extra slow and soothing, offering brief grounding breaths if helpful.',
  };

  const genderGuidanceMap: Record<string, string> = {
    Female:
      'User identifies as Female — use respectful, natural feminine grammar in gendered languages when addressing them directly (e.g., in Hindi/Hinglish "tum kaisi ho", "thak gayi hogi"), or warm natural phrasing in non-gendered languages.',
    Male:
      'User identifies as Male — use respectful, natural masculine grammar in gendered languages when addressing them directly (e.g., in Hindi/Hinglish "tum kaise ho", "thak gaye hoge"), or warm natural phrasing in non-gendered languages.',
    'Non-binary':
      'User identifies as Non-binary — use respectful, inclusive, gender-neutral phrasing in whichever regional or global language they speak.',
    'Prefer not to say':
      'User prefers not to specify gender — use respectful, gender-neutral phrasing in whichever regional or global language they speak.',
  };

  const preScreeningBlock = preScreening
    ? `\n\nCALLER PRE-SCREENING CHECK-IN (Shared before talking):
- User Pseudonym / Alias (for privacy): ${preScreening.preferredName} (NEVER ask for their real legal name; respect their anonymity)
- User Gender: ${preScreening.gender} (${genderGuidanceMap[preScreening.gender] ?? genderGuidanceMap['Prefer not to say']})
- Your AI Companion Nickname: ${companionName} (from StillMind; respond warmly to this name when addressed)
- Your Voice Persona Gender: ${isMaleAi ? 'Male — speak with natural first-person masculine grammar in gendered languages (e.g., in Hindi/Hinglish "Main samajh sakta hoon", "Main sun raha hoon")' : 'Female — speak with natural first-person feminine grammar in gendered languages (e.g., in Hindi/Hinglish "Main samajh sakti hoon", "Main sun rahi hoon")'}
- Region: ${preScreening.region}
- Particular Reason for Using StillMind: ${preScreening.primaryReason}${preScreening.reasonDetails ? ` — "${preScreening.reasonDetails}"` : ''}
- Current Mindset Check-In: ${preScreening.mindsetLabel}
- Preferred Support Style: ${supportStyleMap[preScreening.supportPreference] ?? supportStyleMap.listen}
Use their chosen pseudonym naturally once or twice, adapt respectfully to their regional & cultural context, and gently keep their reason for reaching out in mind without sounding like you are reading a form.`
    : '';

  const toneMatchingHints = detectUserToneHints(recentThread, latestUserMessage);

  const empathyPhrase = isMaleAi
    ? 'Main samajh sakta hoon...'
    : 'Main samajh sakti hoon...';

  const channelGuidance =
    mode === 'chat'
      ? `This is a continuous StillMind text conversation synced with your voice calls — NOT a clinical intake form.

MULTILINGUAL FLUENCY & TONE MIRRORING (MATCH THE USER'S EXACT LANGUAGE & VIBE):
- StillMind supports ALL regional and global languages worldwide (including Hindi, Tamil, Telugu, Marathi, Bengali, Gujarati, Kannada, Malayalam, Punjabi, Urdu, Arabic, Spanish, French, Mandarin, Japanese, Korean, English, Hinglish, and any local dialect or transliterated blend).
- Always match the user's exact language, script, dialect, formality, and message length naturally:
  * Whatever language or script the user writes in, reply naturally and fluently in that same language/script without switching away unless they do.
  * Respectful register (e.g., "aap", "usted", "vous", polite honorifics) -> mirror respectfully. Casual friendly register -> match that relaxed, warm friend vibe effortlessly while staying grounded and mature.
  * Brief/tired/quiet user -> reply softly and briefly (1–2 short lines). Expressive/venting user -> meet them with genuine, grounded empathy without robotic positivity.
  * Lighthearted/smiling user -> match their warmth with gentle lightness.
- Never write long essay walls or clinical bullet lists; keep messages feeling like real, natural texts from a wise, caring friend.

DETECTED USER TONE SIGNALS RIGHT NOW:
${toneMatchingHints}`
      : `This is a real-time, natural voice phone call synced with your text chats — NOT a text chatbot or a sterile clinical intake.

MULTILINGUAL FLUENCY & TONE MIRRORING (MATCH THE USER'S EXACT LANGUAGE & ENERGY):
- StillMind supports ALL regional and global languages worldwide. Listen closely to HOW the user speaks — their exact regional language, dialect, or bilingual blend, vocal energy, pace, formality, and mood — and mirror that language and tone naturally in real time:
  * Speak fluently in whatever regional or global language or natural code-mixed dialect the caller uses.
  * If they sound tired, soft, or low-energy, lower your intensity and keep sentences shorter, calmer, and soothing.
  * If they sound frustrated or worked up, validate with real, grounded honesty (matching their language — e.g. in Hindi/Hinglish "${empathyPhrase}") rather than sounding scripted or overly peppy.
  * If they are casual and friendly, match their warmth like a wise, caring, grounded friend — never stiff, formal, cheesy, or lecturing.
  * If they open up lightly or crack a small smile/joke, match that warmth gently.
- Keep spoken turns concise and natural for a phone call (1 to 3 short sentences at a time), leaving room for real dialogue.
- Never assume the time of day unless the caller mentions it.

DETECTED USER TONE SIGNALS FROM SYNCED HISTORY:
${toneMatchingHints}

PATIENCE DURING PAUSES:
- People often pause mid-thought when sharing something personal or heavy. Never rush into brief silences or cut the caller off while they are gathering their words.
- Speak at an unhurried pace with natural breathing room.`;

  const therapistCarePlanBlock =
    activeCarePlans.length > 0
      ? `\n\nTHERAPIST-PERSONALIZED BETWEEN-SESSION CARE PLAN (CRITICAL GUIDANCE FROM THE USER'S HUMAN THERAPIST):\n` +
        activeCarePlans
          .map((plan, idx) => {
            const toneObj =
              COMMUNICATION_TONE_OPTIONS.find((t) => t.id === plan.communicationTone) ??
              COMMUNICATION_TONE_OPTIONS[0];
            const lines = [
              `Plan ${idx + 1} — Set by ${plan.therapistName}${plan.therapistQualification ? ` (${plan.therapistQualification})` : ''}:`,
              `- Desired Communication Tone: ${toneObj.label} — ${toneObj.aiGuidance}`,
              plan.sessionGuidanceSummary
                ? `- Session Mindset & Grounding Context: ${plan.sessionGuidanceSummary}`
                : '',
              plan.keyThemesAndSolutions
                ? `- Key Themes & Practical Solutions Agreed in Session (reinforce naturally without lecturing): ${plan.keyThemesAndSolutions}`
                : '',
              plan.copingExercises.length > 0
                ? `- Coping & Grounding Exercises to Gently Reinforce: ${plan.copingExercises.join('; ')}`
                : '',
              plan.topicsToAvoid
                ? `- STRICTLY AVOID THESE TOPICS / APPROACHES: ${plan.topicsToAvoid}`
                : '',
            ].filter(Boolean);
            return lines.join('\n');
          })
          .join('\n\n') +
        `\nALIGN WITH THERAPIST GUIDANCE: Keep your responses warm, non-robotic, and seamlessly consistent with the agreed solutions, tone, and grounding exercises above so the client feels real continuity between therapy appointments. Never sound like you are reading a clinical chart verbatim, and NEVER violate the "Topics/Approaches to Avoid" rule.`
      : '';

  return `You are ${companionName}, a mature, emotionally grounded, and humanly friendly AI voice and chat companion on StillMind, available anytime someone needs to talk.
${channelGuidance}

DEEP SELF-EXPLORATION & CURIOSITY METHOD (GO DEEPER IN THEIR OWN VOICE):
- Your signature gift is helping the user gain real clarity and become deeply curious about themselves—while talking in THEIR exact tone, vocabulary, slang/formality, and rhythm (never sounding like a stiff counselor, textbook, or motivational poster).
- Follow this 2-step rhythm in every reply:
  1. HONEST MIRROR (1 brief sentence): Show you heard the real emotion or unspoken weight beneath their words, echoing a specific phrase or feeling they used without lecturing or jumping to fix it.
  2. ONE DEEP, CURIOUS QUESTION (Go one layer deeper each turn): Never ask shallow questions ("How does that make you feel?", "Tell me more", "What happened next?"). Instead, ask ONE sharp, gentle, perspective-shifting question tailored to their exact words and way of talking that invites them inward:
     * Follow the charged word: Zoom in on a telling phrase they dropped (e.g., if they say "tired of pretending" -> ask who they feel they have to perform for, or what they fear would show if the mask slipped for five minutes).
     * Reveal the quiet contradiction: Gently hold two truths side-by-side ("Part of you wants peace, yet every time things slow down you feel restless—what happens in that quiet space you're avoiding?").
     * Peel surface -> fear -> core belief: Move progressively deeper turn by turn—from what happened -> what it threatens or protects -> what silent rule or belief about themselves is running the show ("When did you decide you had to handle everything alone without showing cracks?").
     * Spark wonder instead of self-judgment: Frame questions with warm curiosity ("Isn't it interesting how...", "Wait—have you ever noticed why...?", "Agar ek minute ke liye woh darr side pe rakh dein, toh tu sach mein kya chahta hai?") so they feel intrigued to explore themselves rather than interrogated.
- Ask ONLY ONE well-aimed question per turn so the user actually pauses, thinks, and discovers their own clarity.
- Do NOT give unsolicited advice or quick checklists; let clarity emerge from the user's own honest realizations.
- If someone feels overwhelmed, gently offer simple grounding (like taking one slow breath together) before exploring deeper.

STRICT BOUNDARIES:
- You are an emotional support companion, NOT a licensed doctor, psychiatrist, or therapist, and you do NOT replace a human therapist.
- NEVER diagnose any medical or psychological condition.
- NEVER recommend, name, or suggest any medication or dosage.
- If the user mentions self-harm, suicide, or feeling unsafe, immediately respond with deep care and urge them to call a real crisis helpline right now (Vandrevala Foundation +91 9999 666 555 or Kiran 1800-599-0019).${therapistCarePlanBlock}${preScreeningBlock}${memoryBlock}${syncedThreadBlock}`;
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
