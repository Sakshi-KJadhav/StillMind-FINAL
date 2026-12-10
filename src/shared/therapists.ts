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
export type ConnectionStatus = 'waiting' | 'active' | 'ended';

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
  languages: string[];
  region: string;
  bio: string;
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
  callMode: TherapistCallMode;
  status: ConnectionStatus;
  clientReflectionConsent: boolean;
  sharedMemorySnapshot: SharedReflectionSnapshot | null;
  startedAt: string;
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
