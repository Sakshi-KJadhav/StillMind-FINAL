export type PracticeType =
  | 'clinical_psychologist'
  | 'counseling_psychologist'
  | 'wellness_therapist';

export type CredentialStatus =
  | 'verified_licensed'
  | 'verified_counselor'
  | 'pending_review'
  | 'rejected'
  | 'test_sandbox';

export type TherapistCallMode = 'video' | 'voice';
export type ConnectionStatus = 'waiting' | 'active' | 'ended' | 'missed';

export const CALL_ANSWER_WINDOW_SECONDS = 600; // 10-minute answer window
export const QR_PAYMENT_WINDOW_SECONDS = 180; // 3-minute UPI QR payment validity window
export const THERAPIST_HEARTBEAT_TIMEOUT_MS = 45_000; // 45s offline timeout

export type PaymentSessionType = 'discovery_free' | 'full_session';
export type PaymentMethodType =
  | 'upi_sandbox'
  | 'card_sandbox'
  | 'wallet_sandbox'
  | 'free_discovery';
export type PaymentRecordStatus = 'authorized' | 'captured' | 'refunded' | 'free';
export type PayoutStatus =
  | 'pending_settlement'
  | 'settled_to_therapist'
  | 'waived';

export interface TherapistPaymentSummary {
  id: number;
  receiptCode: string;
  therapistId: number;
  therapistName?: string;
  roomCode: string | null;
  clientAlias: string;
  callMode: TherapistCallMode;
  sessionType: PaymentSessionType;
  paymentMethod: PaymentMethodType;
  grossAmountInr: number;
  platformFeeInr: number;
  therapistNetInr: number;
  status: PaymentRecordStatus;
  payoutStatus: PayoutStatus;
  isTestSandbox: boolean;
  paymentReference?: string | null;
  therapistUpiId?: string | null;
  platformUpiSnapshot?: string | null;
  notes: string | null;
  createdAt: string;
  settledAt: string | null;
}

export interface UpiQrSessionPayload {
  therapistId: number;
  upiId: string;
  payeeName: string;
  amountInr: number;
  transactionRef: string;
  upiUri: string;
  qrDataUrl: string;
  generatedAt: string;
  expiresAt: string;
  expiresInSeconds: number;
  qrToken: string;
}

export interface TherapistEarningsSummary {
  totalGrossInr: number;
  totalPlatformFeeInr: number;
  totalNetEarningsInr: number;
  inEscrowInr: number;
  pendingPayoutInr: number;
  settledPayoutInr: number;
  refundedInr: number;
  paidSessionsCount: number;
  freeDiscoveryCount: number;
  payments: TherapistPaymentSummary[];
}

export interface PlatformPaymentSettings {
  upiId: string;
  accountHolderName: string;
  businessName: string;
  bankAccountHint: string;
  notes: string;
  platformFeePercent: number;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

export const STILLMIND_PLATFORM_FEE_PERCENT = 15;
export const TEST_SANDBOX_FEE_PRESETS_INR = [0, 499, 899, 1499] as const;

export const UPI_ID_REGEX = /^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/;

export function normalizeUpiId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUpiId(raw: string): boolean {
  const normalized = normalizeUpiId(raw);
  if (!normalized || normalized.length > 100 || normalized.includes('..')) {
    return false;
  }
  return UPI_ID_REGEX.test(normalized);
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amountInr?: number;
  transactionNote?: string;
  transactionRef?: string;
}): string {
  const pa = normalizeUpiId(params.upiId);
  if (!isValidUpiId(pa)) {
    return '';
  }
  const pn = params.payeeName.trim().slice(0, 60) || 'StillMind Practitioner';
  const tn = (params.transactionNote || 'StillMind Therapy Session')
    .trim()
    .slice(0, 80);
  const parts = [
    `pa=${pa}`,
    `pn=${encodeURIComponent(pn)}`,
    `cu=INR`,
  ];
  if (
    typeof params.amountInr === 'number' &&
    Number.isFinite(params.amountInr) &&
    params.amountInr > 0
  ) {
    parts.push(`am=${params.amountInr.toFixed(2)}`);
  }
  if (params.transactionRef && /^[A-Za-z0-9_-]{4,40}$/.test(params.transactionRef.trim())) {
    parts.push(`tr=${encodeURIComponent(params.transactionRef.trim())}`);
  }
  parts.push(`tn=${encodeURIComponent(tn)}`);
  return `upi://pay?${parts.join('&')}`;
}

export interface TherapistRoomMessage {
  id: string;
  senderRole: 'client' | 'therapist';
  senderName: string;
  text: string;
  timestamp: string;
}

export interface SharedReflectionItem {
  id: number;
  startedAt: string;
  moodScore: number | null;
  moodLabel: string | null;
  summary: string | null;
  takeaways: string[];
}

export interface SharedReflectionSnapshot {
  sharedAt: string;
  clientAlias: string;
  mindsetLabel?: string;
  primaryReason?: string;
  reasonDetails?: string;
  supportPreference?: string;
  sessionIntent?: 'chemistry_call' | 'full_session';
  highLevelGoals?: string;
  preferredContactNote?: string;
  reflections: SharedReflectionItem[];
}

export interface TherapistProfilePublic {
  id: number;
  fullName: string;
  practiceType: PracticeType;
  qualification: string;
  licenseBody: string;
  licenseNumber: string;
  yearsExperience: number;
  supervisedHours: number;
  specializations: string[];
  therapyApproaches: string[];
  languages: string[];
  region: string;
  bio: string;
  upiId: string | null;
  sessionFeeInr: number;
  offersDiscoveryCall: boolean;
  credentialStatus: CredentialStatus;
  isAvailableNow: boolean;
  supportsVideo: boolean;
  supportsVoice: boolean;
  sessionsCompleted: number;
  averageRating: number | null;
  reviewCount: number;
  matchScore?: number;
  matchReasons?: string[];
}

export interface TherapistReview {
  id: number;
  therapistId: number;
  reviewerAlias: string;
  rating: number;
  tags: string[];
  comment: string | null;
  createdAt: string;
}

export interface TherapistSelfProfile extends TherapistProfilePublic {
  email: string;
  termsAccepted: boolean;
  termsAcceptedAt: string | null;
  createdAt: string;
}

export interface TherapistConnectionInfo {
  id: number;
  roomCode: string;
  therapistId: number;
  therapistName: string;
  therapistQualification: string;
  therapistLicense: string;
  clientAlias: string;
  hasSignedInClient?: boolean;
  callMode: TherapistCallMode;
  status: ConnectionStatus;
  clientReflectionConsent: boolean;
  sharedMemorySnapshot: SharedReflectionSnapshot | null;
  startedAt: string;
  expiresAt?: string | null;
  paymentSummary?: TherapistPaymentSummary | null;
}

export const PRACTICE_TYPE_OPTIONS: Array<{
  id: PracticeType;
  label: string;
  description: string;
}> = [
  {
    id: 'clinical_psychologist',
    label: 'Licensed Clinical Psychologist',
    description:
      'Holds a formal clinical registration (e.g. RCI license or state psychology board number).',
  },
  {
    id: 'counseling_psychologist',
    label: 'Counseling Psychologist',
    description:
      'Holds a Master’s degree in psychology/counseling with supervised clinical hours.',
  },
  {
    id: 'wellness_therapist',
    label: 'Certified Wellness / Somatic Therapist',
    description:
      'Licensed or certified specialist in behavioral coaching, CBT, or somatic care.',
  },
];

export const LICENSE_BODY_OPTIONS = [
  'RCI (Rehabilitation Council of India)',
  'State / National Psychology Licensing Board',
  'Licensed Professional Counselor (LPC / ACA / BACP)',
  'Master’s Degree + Supervised Clinical Practice',
] as const;

export const THERAPIST_SPECIALIZATIONS = [
  'Overthinking, worry, or restlessness',
  'Work, career, or exam pressure',
  'Relationship or family stress',
  'Loneliness or wanting someone to listen',
  'Sleep trouble or emotional exhaustion',
  'Sorting through a difficult decision',
  'Anxiety & panic recovery',
  'Grief, trauma & life transitions',
] as const;

export const THERAPIST_LANGUAGE_OPTIONS = [
  'English',
  'Hindi',
  'Marathi',
  'Tamil',
  'Bengali',
  'Telugu',
  'Kannada',
  'Gujarati',
  'Punjabi',
  'Malayalam',
  'Spanish',
  'Arabic',
] as const;

export const PRACTICE_TYPE_LABELS: Record<PracticeType, string> = {
  clinical_psychologist: 'Licensed Clinical Psychologist',
  counseling_psychologist: 'Counseling Psychologist',
  wellness_therapist: 'Certified Therapist',
};

export const THERAPIST_REVIEW_TAGS = [
  'Felt truly heard',
  'Calm & grounding presence',
  'Clear, practical guidance',
  'Zero judgment',
  'Helped untangle thoughts',
] as const;

export type TherapyApproachId =
  | 'practical_cbt'
  | 'empathetic_listening'
  | 'somatic_grounding'
  | 'relationship_clarity';

export const THERAPY_APPROACH_OPTIONS: Array<{
  id: TherapyApproachId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'practical_cbt',
    label: 'Structured & Practical (CBT / Action Steps)',
    shortLabel: 'Practical CBT & Tools',
    description:
      'Clear thought reframing, structured problem solving, and actionable habits you can apply right away.',
  },
  {
    id: 'empathetic_listening',
    label: 'Warm, Safe & Exploratory Listening',
    shortLabel: 'Warm Listening',
    description:
      'Unhurried space to feel deeply heard, process grief or overwhelm, and untangle feelings without pressure.',
  },
  {
    id: 'somatic_grounding',
    label: 'Calm Grounding & Nervous System Regulation',
    shortLabel: 'Calm & Grounding',
    description:
      'Breathwork, sensory grounding, and gentle pacing for anxiety, panic, exhaustion, and sleep stress.',
  },
  {
    id: 'relationship_clarity',
    label: 'Relational & Decision Clarity',
    shortLabel: 'Relational & Clarity',
    description:
      'Boundaries, communication patterns, family tension, and navigating difficult life or career choices.',
  },
];

export type MatchBudgetTier =
  | 'free_discovery'
  | 'under_500'
  | 'under_1000'
  | 'under_1500'
  | 'any';

export const MATCH_BUDGET_OPTIONS: Array<{
  id: MatchBudgetTier;
  label: string;
  maxInr: number | null;
  hint: string;
}> = [
  {
    id: 'free_discovery',
    label: 'Free Discovery / ₹0',
    maxInr: 0,
    hint: 'Start with a free intro check-in or zero-fee practitioner',
  },
  {
    id: 'under_500',
    label: 'Up to ₹500',
    maxInr: 500,
    hint: 'Most affordable single-session fee',
  },
  {
    id: 'under_1000',
    label: 'Up to ₹1,000',
    maxInr: 1000,
    hint: 'Balanced rate for counseling & therapy sessions',
  },
  {
    id: 'under_1500',
    label: 'Up to ₹1,500',
    maxInr: 1500,
    hint: 'Experienced clinical & specialized support',
  },
  {
    id: 'any',
    label: 'Flexible / Any Fee',
    maxInr: null,
    hint: 'Prioritize strongest fit and availability regardless of fee',
  },
];

export type MatchUrgencyLevel = 'right_now' | 'within_24h' | 'flexible';

export const MATCH_URGENCY_OPTIONS: Array<{
  id: MatchUrgencyLevel;
  label: string;
  description: string;
}> = [
  {
    id: 'right_now',
    label: 'Right now / Urgent support',
    description: 'Prioritize therapists who are online and ready to answer immediately',
  },
  {
    id: 'within_24h',
    label: 'Soon (Today or within 24 hrs)',
    description: 'Strong match first, with high preference for active practitioners',
  },
  {
    id: 'flexible',
    label: 'Ongoing / Flexible timing',
    description: 'Best long-term practitioner fit on approach, rating, and budget',
  },
];

export type MatchPreferredTime = 'now' | 'daytime' | 'evening' | 'weekend';

export const MATCH_TIME_OPTIONS: Array<{
  id: MatchPreferredTime;
  label: string;
}> = [
  { id: 'now', label: 'Live right now' },
  { id: 'daytime', label: 'Morning / Daytime' },
  { id: 'evening', label: 'Evening / Late night' },
  { id: 'weekend', label: 'Weekends' },
];

export type MatchSortBy =
  | 'best_match'
  | 'available_now'
  | 'most_affordable'
  | 'highest_rated';

export interface TherapistMatchScreening {
  primaryConcern: string;
  preferredApproach: TherapyApproachId;
  budgetTier: MatchBudgetTier;
  urgency: MatchUrgencyLevel;
  preferredTime: MatchPreferredTime;
  preferredLanguage?: string;
  completedAt: string;
}

export function describeRecommendedTherapistFit(
  screening: TherapistMatchScreening
): {
  fitTitle: string;
  fitSummary: string;
  approachLabel: string;
  budgetLabel: string;
  maxBudgetInr: number | null;
  urgencyLabel: string;
  timeLabel: string;
} {
  const approachOption =
    THERAPY_APPROACH_OPTIONS.find((a) => a.id === screening.preferredApproach) ??
    THERAPY_APPROACH_OPTIONS[0];
  const budgetOption =
    MATCH_BUDGET_OPTIONS.find((b) => b.id === screening.budgetTier) ??
    MATCH_BUDGET_OPTIONS[4];
  const urgencyOption =
    MATCH_URGENCY_OPTIONS.find((u) => u.id === screening.urgency) ??
    MATCH_URGENCY_OPTIONS[1];
  const timeOption =
    MATCH_TIME_OPTIONS.find((t) => t.id === screening.preferredTime) ??
    MATCH_TIME_OPTIONS[0];

  const specialistLabelByApproach: Record<TherapyApproachId, string> = {
    practical_cbt: 'CBT & Practical Counseling Psychologist',
    empathetic_listening: 'Reflective Counseling Psychologist',
    somatic_grounding: 'Somatic & Anxiety Grounding Therapist',
    relationship_clarity: 'Relational & Life-Clarity Specialist',
  };

  const fitTitle = specialistLabelByApproach[screening.preferredApproach];
  const fitSummary = `Based on "${screening.primaryConcern}", a ${fitTitle.toLowerCase()} focused on ${approachOption.shortLabel.toLowerCase()} fits best—${
    screening.urgency === 'right_now'
      ? 'prioritizing practitioners online right now.'
      : 'ranked by affordability, verified ratings, and approach alignment.'
  }`;

  return {
    fitTitle,
    fitSummary,
    approachLabel: approachOption.shortLabel,
    budgetLabel: budgetOption.label,
    maxBudgetInr: budgetOption.maxInr,
    urgencyLabel: urgencyOption.label,
    timeLabel: timeOption.label,
  };
}

export type CommunicationToneOption =
  | 'warm_validating'
  | 'structured_practical'
  | 'calm_grounding'
  | 'gentle_inquiry';

export const COMMUNICATION_TONE_OPTIONS: Array<{
  id: CommunicationToneOption;
  label: string;
  aiGuidance: string;
}> = [
  {
    id: 'warm_validating',
    label: 'Warm & Validating',
    aiGuidance:
      'Lead with heartfelt validation and reassurance; avoid rushing to problem-solving before the user feels heard.',
  },
  {
    id: 'structured_practical',
    label: 'Structured & Practical',
    aiGuidance:
      'Keep responses clear, grounded, and organized around the concrete steps and reframes practiced in therapy.',
  },
  {
    id: 'calm_grounding',
    label: 'Slow, Calm & Grounding',
    aiGuidance:
      'Use an unhurried, soothing pace with brief breath or sensory cues whenever nervous-system overwhelm surfaces.',
  },
  {
    id: 'gentle_inquiry',
    label: 'Reflective & Socratic',
    aiGuidance:
      'Ask one calm, insightful question that helps the client notice unhelpful thinking patterns without judgment.',
  },
];

export interface ClientAiCarePlan {
  id: number;
  therapistId: number;
  therapistName: string;
  therapistQualification?: string;
  clientUserId: number | null;
  clientAlias: string;
  lastRoomCode: string | null;
  communicationTone: CommunicationToneOption;
  keyThemesAndSolutions: string;
  copingExercises: string[];
  topicsToAvoid: string;
  sessionGuidanceSummary: string;
  isActive: boolean;
  updatedAt: string;
}

export type RecurringCadence = 'weekly' | 'biweekly';
export type RecurringChannel = 'video' | 'voice' | 'whatsapp_phone';

export const RECURRING_DAYS_OF_WEEK = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const RECURRING_TIME_SLOTS = [
  '9:00 AM',
  '11:00 AM',
  '2:00 PM',
  '5:00 PM',
  '7:00 PM',
  '9:00 PM',
] as const;

export interface ClientTherapistRelationship {
  id: number;
  therapist: TherapistProfilePublic;
  status: 'active' | 'switched';
  chemistryCallCompleted: boolean;
  chemistryCallRoomCode: string | null;
  highLevelGoals: string;
  recurringDay: string | null;
  recurringTime: string | null;
  recurringCadence: RecurringCadence;
  preferredChannel: RecurringChannel;
  whatsappOrPhoneNote: string;
  sessionsCompletedTogether: number;
  lastSessionAt: string | null;
  switchedReason: string | null;
  switchedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TherapistClinicalCaseNote {
  id: number;
  therapistId: number;
  clientUserId: number | null;
  clientAlias: string;
  lastRoomCode: string | null;
  presentingHistory: string;
  triggersAndPatterns: string;
  progressNotes: string;
  nextSessionFocus: string;
  safetyFlag: boolean;
  safetyFlagNote: string;
  confidentialityAttested: boolean;
  updatedAt: string;
}

export interface TherapistDeskClientSummary {
  clientKey: string;
  clientUserId: number | null;
  clientAlias: string;
  lastRoomCode: string;
  lastCallMode: TherapistCallMode;
  lastSessionStatus: ConnectionStatus;
  lastSessionAt: string;
  sessionsCount: number;
  hasSignedInAccount: boolean;
  carePlan: ClientAiCarePlan | null;
  clinicalNote: TherapistClinicalCaseNote | null;
  recurringSummary: string | null;
  recurringDay?: string | null;
  recurringTime?: string | null;
  recurringCadence?: RecurringCadence;
  preferredChannel?: RecurringChannel;
  highLevelGoals?: string;
  whatsappOrPhoneNote?: string;
  chemistryCallCompleted: boolean;
}

