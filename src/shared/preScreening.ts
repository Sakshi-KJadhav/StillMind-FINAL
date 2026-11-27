export type SupportPreference = 'listen' | 'untangle' | 'grounding';

export type UserGender =
  | 'Female'
  | 'Male'
  | 'Non-binary'
  | 'Prefer not to say';

export type CompanionVoice = 'female' | 'male';

export interface PreScreeningProfile {
  preferredName: string; // Pseudonym / alias chosen by the user
  gender: UserGender;
  companionVoice: CompanionVoice;
  companionName: string; // Nickname given to the AI companion
  region: string;
  primaryReason: string;
  reasonDetails: string;
  mindsetScores: [number, number, number, number];
  mindsetLabel: string;
  mindsetTotal: number;
  supportPreference: SupportPreference;
  reflectionShareConsent?: boolean;
  completedAt: string;
}

export const GENDER_OPTIONS: readonly UserGender[] = [
  'Female',
  'Male',
  'Non-binary',
  'Prefer not to say',
] as const;

export const PSEUDONYM_SUGGESTIONS = [
  'Sukun',
  'Noor',
  'Rahi',
  'Kiran',
  'Tara',
  'Aasman',
  'River',
  'Cloud',
] as const;

export const COMPANION_NICKNAME_SUGGESTIONS: Record<
  CompanionVoice,
  readonly string[]
> = {
  female: ['Asha', 'Ira', 'Meera', 'Sana', 'Tara'],
  male: ['Kabir', 'Aarav', 'Rohan', 'Veer', 'Aman'],
};

export const REGION_OPTIONS = [
  'North India',
  'West India',
  'South India',
  'East / Northeast India',
  'Central India',
  'Outside India (Global / NRI)',
] as const;

export const REASON_OPTIONS = [
  'Work, career, or exam pressure',
  'Overthinking, worry, or restlessness',
  'Relationship or family stress',
  'Loneliness or wanting someone to listen',
  'Sleep trouble or emotional exhaustion',
  'Sorting through a difficult decision',
] as const;

export const SUPPORT_PREFERENCE_OPTIONS: Array<{
  id: SupportPreference;
  label: string;
  description: string;
}> = [
  {
    id: 'listen',
    label: 'Just listen & validate',
    description: 'Let me talk things out without rushing to solutions.',
  },
  {
    id: 'untangle',
    label: 'Help untangle my thoughts',
    description: 'Ask gentle questions so I can see things more clearly.',
  },
  {
    id: 'grounding',
    label: 'Calm grounding & slow pacing',
    description: 'Keep the pace very gentle and help me catch my breath.',
  },
];

export const MINDSET_QUESTIONS: Array<{
  id: string;
  prompt: string;
  options: [string, string, string, string];
}> = [
  {
    id: 'heaviness',
    prompt: 'Over the last few days, how heavy or overwhelmed has your mind felt?',
    options: [
      'Light & steady',
      'Mildly weighed down',
      'Noticeably heavy',
      'Very overwhelmed',
    ],
  },
  {
    id: 'racing',
    prompt: 'How often have racing thoughts made it hard to pause or rest?',
    options: ['Rarely', 'Sometimes', 'Often', 'Almost constantly'],
  },
  {
    id: 'energy',
    prompt: 'How emotionally drained or low on energy do you feel today?',
    options: [
      'Rested & steady',
      'A little tired',
      'Fairly drained',
      'Deeply exhausted',
    ],
  },
  {
    id: 'connection',
    prompt: 'How heard or emotionally supported do you feel by people around you?',
    options: ['Well supported', 'Mostly okay', 'Often unheard', 'Very isolated'],
  },
];

export function evaluateMindset(scores: [number, number, number, number]): {
  total: number;
  label: string;
  guidance: string;
} {
  const total = scores.reduce(
    (sum, val) => sum + Math.max(0, Math.min(3, Math.round(val))),
    0
  );

  if (total <= 3) {
    return {
      total,
      label: 'Steady & Reflective',
      guidance:
        'Your mindset feels relatively grounded right now. StillMind will offer an open, unhurried space to reflect clearly.',
    };
  }
  if (total <= 6) {
    return {
      total,
      label: 'Carrying Mild Stress',
      guidance:
        'You seem to be holding a fair bit on your mind. StillMind will listen warmly and help you pace your thoughts.',
    };
  }
  if (total <= 9) {
    return {
      total,
      label: 'Noticeably Weighed Down',
      guidance:
        'Things feel quite heavy at the moment. StillMind will focus on validating your feelings first, without pressure.',
    };
  }
  return {
    total,
    label: 'Deeply Overwhelmed',
    guidance:
      'You are carrying a lot of emotional weight right now. StillMind will keep things extra gentle, calm, and grounding.',
  };
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeGender(raw: unknown): UserGender {
  if (
    raw === 'Female' ||
    raw === 'Male' ||
    raw === 'Non-binary' ||
    raw === 'Prefer not to say'
  ) {
    return raw;
  }
  return 'Prefer not to say';
}

export function sanitizePreScreeningProfile(
  raw: unknown
): PreScreeningProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const preferredName = cleanText(obj.preferredName, 60);
  const region = cleanText(obj.region, 80);
  const primaryReason = cleanText(obj.primaryReason, 120);
  const reasonDetails = cleanText(obj.reasonDetails, 240);
  const companionName = cleanText(obj.companionName, 40);
  const companionVoice: CompanionVoice =
    obj.companionVoice === 'male' ? 'male' : 'female';
  const gender = sanitizeGender(obj.gender);

  if (!preferredName && !region && !primaryReason) {
    return null;
  }

  const rawScores = Array.isArray(obj.mindsetScores)
    ? obj.mindsetScores
    : [1, 1, 1, 1];
  const mindsetScores: [number, number, number, number] = [
    Math.max(0, Math.min(3, Math.round(Number(rawScores[0]) || 0))),
    Math.max(0, Math.min(3, Math.round(Number(rawScores[1]) || 0))),
    Math.max(0, Math.min(3, Math.round(Number(rawScores[2]) || 0))),
    Math.max(0, Math.min(3, Math.round(Number(rawScores[3]) || 0))),
  ];

  const evaluated = evaluateMindset(mindsetScores);
  const supportPreference: SupportPreference =
    obj.supportPreference === 'untangle' || obj.supportPreference === 'grounding'
      ? obj.supportPreference
      : 'listen';

  return {
    preferredName: preferredName || 'Friend',
    gender,
    companionVoice,
    companionName: companionName || 'StillMind',
    region: region || 'Not specified',
    primaryReason: primaryReason || 'General emotional support',
    reasonDetails,
    mindsetScores,
    mindsetLabel: evaluated.label,
    mindsetTotal: evaluated.total,
    supportPreference,
    reflectionShareConsent: Boolean(obj.reflectionShareConsent),
    completedAt:
      typeof obj.completedAt === 'string' && obj.completedAt.length <= 40
        ? obj.completedAt
        : new Date().toISOString(),
  };
}
