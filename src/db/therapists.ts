import crypto from 'crypto';
import { and, desc, eq, gt, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  clientAiCarePlans,
  clientTherapistRelationships,
  platformPaymentSettings,
  therapistClinicalNotes,
  therapistConnections,
  therapistPayments,
  therapistReviews,
  therapists,
  therapySessions,
  users,
} from './schema.ts';
import {
  CALL_ANSWER_WINDOW_SECONDS,
  COMMUNICATION_TONE_OPTIONS,
  isValidUpiId,
  MATCH_BUDGET_OPTIONS,
  normalizeUpiId,
  PRACTICE_TYPE_LABELS,
  RECURRING_DAYS_OF_WEEK,
  STILLMIND_PLATFORM_FEE_PERCENT,
  TEST_SANDBOX_FEE_PRESETS_INR,
  THERAPIST_HEARTBEAT_TIMEOUT_MS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  THERAPY_APPROACH_OPTIONS,
  type ClientAiCarePlan,
  type ClientTherapistRelationship,
  type CommunicationToneOption,
  type CredentialStatus,
  type MatchSortBy,
  type PaymentMethodType,
  type PaymentRecordStatus,
  type PaymentSessionType,
  type PayoutStatus,
  type PlatformPaymentSettings,
  type PracticeType,
  type RecurringCadence,
  type RecurringChannel,
  type SharedReflectionItem,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistClinicalCaseNote,
  type TherapistConnectionInfo,
  type TherapistDeskClientSummary,
  type TherapistEarningsSummary,
  type TherapistMatchScreening,
  type TherapistPaymentSummary,
  type TherapistProfilePublic,
  type TherapistReview,
  type TherapistSelfProfile,
  type TherapyApproachId,
} from '../shared/therapists.ts';
import type { PreScreeningProfile } from '../shared/preScreening.ts';
import {
  getSandboxTherapistToken,
  isTestTherapistModeEnabled,
  SANDBOX_THERAPIST_EMAIL,
} from '../server/testTherapistMode.ts';

export function hashTherapistToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateTherapistToken(): string {
  return `st_${crypto.randomBytes(24).toString('hex')}`;
}

export interface CredentialEvaluationResult {
  status: CredentialStatus;
  certified: boolean;
  checks: Array<{ label: string; passed: boolean; detail: string }>;
  summaryNote: string;
}

const PLACEHOLDER_LICENSE_PATTERNS = [
  /^test/i,
  /^12345/,
  /^00000/,
  /^none$/i,
  /^n\/?a$/i,
  /^xxx/i,
  /^dummy/i,
  /^sample/i,
];

const RECOGNIZED_DEGREE_PATTERN =
  /(m\.?phil|psy\.?d|ph\.?d|m\.?sc|m\.?a\b|msw|m\.?d\b|mbbs|mpt|bpt|master|clinical|counsel|counsell|psycholog|therap|diploma|pgd|certified)/i;

export function evaluateTherapistCredentials(params: {
  practiceType: PracticeType;
  qualification: string;
  licenseBody: string;
  licenseNumber: string;
  yearsExperience: number;
  supervisedHours: number;
  termsAccepted: boolean;
}): CredentialEvaluationResult {
  const licenseCleaned = params.licenseNumber.trim();
  const qualCleaned = params.qualification.trim();
  const bodyCleaned = params.licenseBody.trim();

  const isPlaceholderLicense = PLACEHOLDER_LICENSE_PATTERNS.some((rx) =>
    rx.test(licenseCleaned)
  );
  const licenseHasValidFormat =
    !isPlaceholderLicense &&
    licenseCleaned.length >= 5 &&
    /[a-zA-Z0-9]/.test(licenseCleaned) &&
    /\d/.test(licenseCleaned);

  const degreeValid =
    qualCleaned.length >= 4 && RECOGNIZED_DEGREE_PATTERN.test(qualCleaned);

  const isClinical = params.practiceType === 'clinical_psychologist';
  const hasBoardBody =
    /rci|board|lpc|aca|bacp|council|licensed/i.test(bodyCleaned);

  const supervisedSufficient = isClinical
    ? params.yearsExperience >= 1
    : params.supervisedHours >= 100 || (hasBoardBody && licenseHasValidFormat);

  const checks = [
    {
      label: 'Academic / Clinical Qualification',
      passed: degreeValid,
      detail: degreeValid
        ? `Recognized degree or clinical credential (${qualCleaned}).`
        : 'Include a recognized psychology/counseling degree or clinical diploma (e.g. M.Phil Clinical Psychology, M.Sc. Counseling Psychology).',
    },
    {
      label: 'License / Registration Number',
      passed: licenseHasValidFormat,
      detail: licenseHasValidFormat
        ? `Registration ID (${licenseCleaned}) formatted for ${bodyCleaned}.`
        : 'Provide an authentic license or registration number with at least 5 characters including digits (e.g. RCI-A84921).',
    },
    {
      label: isClinical
        ? 'Clinical Practice Experience'
        : 'Supervised Clinical Hours / Board Standing',
      passed: supervisedSufficient,
      detail: supervisedSufficient
        ? isClinical
          ? `${params.yearsExperience}+ year(s) clinical practice reported.`
          : `${params.supervisedHours} supervised hours verified.`
        : isClinical
          ? 'At least 1 year of clinical experience is required.'
          : 'Counselors without a statutory clinical board number must log at least 100 supervised hours.',
    },
    {
      label: 'Ethics, Confidentiality & Terms Acceptance',
      passed: params.termsAccepted,
      detail: params.termsAccepted
        ? 'Confidentiality, non-abandonment duty of care, and automatic reflection privacy terms accepted.'
        : 'You must accept the Therapist Ethics, Licensing & Terms Agreement.',
    },
  ];

  const allPassed = checks.every((c) => c.passed);

  if (!params.termsAccepted) {
    return {
      status: 'rejected',
      certified: false,
      checks,
      summaryNote:
        'Application incomplete: clinical ethics and confidentiality terms must be accepted.',
    };
  }

  if (!allPassed) {
    return {
      status: 'pending_review',
      certified: false,
      checks,
      summaryNote:
        'Credentials are pending verification. Please provide a valid registration ID, recognized degree, and required supervised hours so clients can see your verified badge.',
    };
  }

  const status: CredentialStatus = isClinical
    ? 'verified_licensed'
    : 'verified_counselor';

  return {
    status,
    certified: true,
    checks,
    summaryNote: isClinical
      ? 'Certified & Licensed Clinical Practitioner — listed in StillMind’s recommended therapist directory.'
      : 'Verified Counselor & Practitioner — listed in StillMind’s recommended therapist directory.',
  };
}

async function getRatingStatsMap(
  therapistIds: number[]
): Promise<Map<number, { averageRating: number | null; reviewCount: number }>> {
  const map = new Map<number, { averageRating: number | null; reviewCount: number }>();
  if (therapistIds.length === 0) return map;

  const rows = await db
    .select({
      therapistId: therapistReviews.therapistId,
      reviewCount: sql<number>`count(*)::int`,
      avgRating: sql<number | null>`round(avg(${therapistReviews.rating})::numeric, 1)::float`,
    })
    .from(therapistReviews)
    .where(inArray(therapistReviews.therapistId, therapistIds))
    .groupBy(therapistReviews.therapistId);

  for (const r of rows) {
    const count = Number(r.reviewCount) || 0;
    const avg = count > 0 && r.avgRating !== null ? Number(r.avgRating) : null;
    map.set(r.therapistId, { averageRating: avg, reviewCount: count });
  }
  return map;
}

const VALID_APPROACH_SET = new Set<string>(
  THERAPY_APPROACH_OPTIONS.map((a) => a.id)
);

function inferTherapistApproaches(row: typeof therapists.$inferSelect): TherapyApproachId[] {
  const explicit = Array.isArray(row.therapyApproaches)
    ? row.therapyApproaches.filter((a): a is TherapyApproachId =>
        VALID_APPROACH_SET.has(a)
      )
    : [];
  if (explicit.length > 0) return explicit;

  const combined = `${row.practiceType} ${row.qualification} ${row.bio} ${(row.specializations ?? []).join(' ')}`.toLowerCase();
  const inferred = new Set<TherapyApproachId>();

  if (/\bcbt\b|practical|action|exam|career|work|overthinking|habit|structured|coach/.test(combined)) {
    inferred.add('practical_cbt');
  }
  if (/somatic|breath|ground|calm|panic|sleep|exhaust|anxiety|mindful|nervous/.test(combined)) {
    inferred.add('somatic_grounding');
  }
  if (/relationship|family|couple|decision|boundary|clarity|conflict/.test(combined)) {
    inferred.add('relationship_clarity');
  }
  if (/listen|warm|loneliness|grief|trauma|empathet|explor|counsel/.test(combined) || inferred.size === 0) {
    inferred.add('empathetic_listening');
  }
  if (row.practiceType === 'clinical_psychologist') {
    inferred.add('practical_cbt');
  }
  if (row.practiceType === 'wellness_therapist') {
    inferred.add('somatic_grounding');
  }

  return Array.from(inferred);
}

function toPublicTherapist(
  row: typeof therapists.$inferSelect,
  extras?: {
    matchScore?: number;
    matchReasons?: string[];
    averageRating?: number | null;
    reviewCount?: number;
  }
): TherapistProfilePublic {
  return {
    id: row.id,
    fullName: row.fullName,
    practiceType: row.practiceType as PracticeType,
    qualification: row.qualification,
    licenseBody: row.licenseBody,
    licenseNumber: row.licenseNumber,
    yearsExperience: row.yearsExperience,
    supervisedHours: row.supervisedHours,
    specializations: Array.isArray(row.specializations) ? row.specializations : [],
    therapyApproaches: inferTherapistApproaches(row),
    languages: Array.isArray(row.languages) ? row.languages : [],
    region: row.region,
    bio: row.bio,
    upiId:
      row.upiId ||
      (row.credentialStatus === 'test_sandbox' ? 'sandbox.therapist@upi' : null),
    sessionFeeInr: row.sessionFeeInr,
    offersDiscoveryCall: row.offersDiscoveryCall,
    credentialStatus: row.credentialStatus as CredentialStatus,
    isAvailableNow: row.isAvailableNow,
    supportsVideo: row.supportsVideo,
    supportsVoice: row.supportsVoice,
    sessionsCompleted: row.sessionsCompleted,
    averageRating: extras?.averageRating ?? null,
    reviewCount: extras?.reviewCount ?? 0,
    ...(extras?.matchScore !== undefined ? { matchScore: extras.matchScore } : {}),
    ...(extras?.matchReasons !== undefined ? { matchReasons: extras.matchReasons } : {}),
  };
}

function toSelfTherapist(
  row: typeof therapists.$inferSelect,
  ratingStats?: { averageRating: number | null; reviewCount: number }
): TherapistSelfProfile {
  return {
    ...toPublicTherapist(row, ratingStats),
    email: row.email,
    termsAccepted: row.termsAccepted,
    termsAcceptedAt: row.termsAcceptedAt ? row.termsAcceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function applyAsFreelanceTherapist(params: {
  userId: number | null;
  fullName: string;
  email: string;
  practiceType: PracticeType;
  qualification: string;
  licenseBody: string;
  licenseNumber: string;
  yearsExperience: number;
  supervisedHours: number;
  specializations: string[];
  therapyApproaches?: string[];
  languages: string[];
  region: string;
  bio: string;
  upiId: string;
  sessionFeeInr: number;
  offersDiscoveryCall: boolean;
  isAvailableNow: boolean;
  supportsVideo: boolean;
  supportsVoice: boolean;
  termsAccepted: boolean;
}): Promise<{
  therapist: TherapistSelfProfile;
  evaluation: CredentialEvaluationResult;
  therapistToken: string;
}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedUpi = normalizeUpiId(params.upiId);
  const cleanApproaches = (params.therapyApproaches ?? []).filter((a) =>
    VALID_APPROACH_SET.has(a)
  );
  const evaluation = evaluateTherapistCredentials({
    practiceType: params.practiceType,
    qualification: params.qualification,
    licenseBody: params.licenseBody,
    licenseNumber: params.licenseNumber,
    yearsExperience: params.yearsExperience,
    supervisedHours: params.supervisedHours,
    termsAccepted: params.termsAccepted,
  });

  const rawToken = generateTherapistToken();
  const tokenHash = hashTherapistToken(rawToken);
  const now = new Date();

  const [existing] = await db
    .select()
    .from(therapists)
    .where(sql`lower(${therapists.email}) = ${normalizedEmail}`)
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(therapists)
      .set({
        userId: params.userId ?? existing.userId,
        fullName: params.fullName,
        email: normalizedEmail,
        accessTokenHash: tokenHash,
        practiceType: params.practiceType,
        qualification: params.qualification,
        licenseBody: params.licenseBody,
        licenseNumber: params.licenseNumber,
        yearsExperience: params.yearsExperience,
        supervisedHours: params.supervisedHours,
        specializations: params.specializations,
        therapyApproaches:
          cleanApproaches.length > 0 ? cleanApproaches : existing.therapyApproaches,
        languages: params.languages,
        region: params.region,
        bio: params.bio,
        upiId: normalizedUpi,
        sessionFeeInr: params.sessionFeeInr,
        offersDiscoveryCall: params.offersDiscoveryCall,
        credentialStatus: evaluation.status,
        verificationNotes: evaluation.summaryNote,
        termsAccepted: params.termsAccepted,
        termsAcceptedAt: params.termsAccepted ? now : null,
        isAvailableNow: evaluation.certified ? params.isAvailableNow : false,
        lastSeenAt: evaluation.certified && params.isAvailableNow ? now : existing.lastSeenAt,
        supportsVideo: params.supportsVideo,
        supportsVoice: params.supportsVoice,
        updatedAt: now,
      })
      .where(eq(therapists.id, existing.id))
      .returning();

    return {
      therapist: toSelfTherapist(updated),
      evaluation,
      therapistToken: rawToken,
    };
  }

  const [created] = await db
    .insert(therapists)
    .values({
      userId: params.userId,
      fullName: params.fullName,
      email: normalizedEmail,
      accessTokenHash: tokenHash,
      practiceType: params.practiceType,
      qualification: params.qualification,
      licenseBody: params.licenseBody,
      licenseNumber: params.licenseNumber,
      yearsExperience: params.yearsExperience,
      supervisedHours: params.supervisedHours,
      specializations: params.specializations,
      therapyApproaches: cleanApproaches,
      languages: params.languages,
      region: params.region,
      bio: params.bio,
      upiId: normalizedUpi,
      sessionFeeInr: params.sessionFeeInr,
      offersDiscoveryCall: params.offersDiscoveryCall,
      credentialStatus: evaluation.status,
      verificationNotes: evaluation.summaryNote,
      termsAccepted: params.termsAccepted,
      termsAcceptedAt: params.termsAccepted ? now : null,
      isAvailableNow: evaluation.certified ? params.isAvailableNow : false,
      lastSeenAt: evaluation.certified && params.isAvailableNow ? now : null,
      supportsVideo: params.supportsVideo,
      supportsVoice: params.supportsVoice,
    })
    .returning();

  return {
    therapist: toSelfTherapist(created),
    evaluation,
    therapistToken: rawToken,
  };
}

export async function findTherapistForActor(params: {
  userId?: number | null;
  email?: string | null;
  therapistToken?: string | null;
}): Promise<TherapistSelfProfile | null> {
  const conditions = [];
  if (params.userId) {
    conditions.push(eq(therapists.userId, params.userId));
  }
  if (params.email && params.email.trim()) {
    const norm = params.email.trim().toLowerCase();
    conditions.push(sql`lower(${therapists.email}) = ${norm}`);
  }
  if (params.therapistToken && params.therapistToken.trim()) {
    const hash = hashTherapistToken(params.therapistToken.trim());
    conditions.push(eq(therapists.accessTokenHash, hash));
  }

  if (conditions.length === 0) return null;

  const [row] = await db
    .select()
    .from(therapists)
    .where(conditions.length === 1 ? conditions[0] : or(...conditions))
    .orderBy(desc(therapists.updatedAt))
    .limit(1);

  if (!row) return null;
  if (row.credentialStatus === 'test_sandbox' && !isTestTherapistModeEnabled()) {
    return null;
  }
  const ratingMap = await getRatingStatsMap([row.id]);
  return toSelfTherapist(row, ratingMap.get(row.id));
}

export async function updateTherapistAvailability(params: {
  therapistId: number;
  isAvailableNow?: boolean;
  supportsVideo?: boolean;
  supportsVoice?: boolean;
  sessionFeeInr?: number;
  offersDiscoveryCall?: boolean;
  upiId?: string;
  therapyApproaches?: string[];
}): Promise<TherapistSelfProfile | null> {
  const [existing] = await db
    .select()
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  if (!existing) return null;

  const isCertified =
    existing.credentialStatus === 'verified_licensed' ||
    existing.credentialStatus === 'verified_counselor' ||
    (isTestTherapistModeEnabled() && existing.credentialStatus === 'test_sandbox');

  const nextFee =
    typeof params.sessionFeeInr === 'number' && Number.isFinite(params.sessionFeeInr)
      ? Math.max(0, Math.min(25000, Math.round(params.sessionFeeInr)))
      : existing.sessionFeeInr;

  const nextUpiId =
    typeof params.upiId === 'string' && isValidUpiId(params.upiId)
      ? normalizeUpiId(params.upiId)
      : existing.upiId;

  const cleanApproaches = Array.isArray(params.therapyApproaches)
    ? params.therapyApproaches.filter((a) => VALID_APPROACH_SET.has(a))
    : null;

  const now = new Date();
  const nextAvailable =
    typeof params.isAvailableNow === 'boolean'
      ? isCertified && params.isAvailableNow
      : existing.isAvailableNow;

  const [updated] = await db
    .update(therapists)
    .set({
      isAvailableNow: nextAvailable,
      lastSeenAt: nextAvailable ? now : existing.lastSeenAt,
      supportsVideo:
        typeof params.supportsVideo === 'boolean'
          ? params.supportsVideo
          : existing.supportsVideo,
      supportsVoice:
        typeof params.supportsVoice === 'boolean'
          ? params.supportsVoice
          : existing.supportsVoice,
      sessionFeeInr: nextFee,
      offersDiscoveryCall:
        typeof params.offersDiscoveryCall === 'boolean'
          ? params.offersDiscoveryCall
          : existing.offersDiscoveryCall,
      upiId: nextUpiId,
      ...(cleanApproaches !== null ? { therapyApproaches: cleanApproaches } : {}),
      updatedAt: now,
    })
    .where(eq(therapists.id, params.therapistId))
    .returning();

  if (!updated) return null;
  const ratingMap = await getRatingStatsMap([updated.id]);
  return toSelfTherapist(updated, ratingMap.get(updated.id));
}

export async function getTherapistPublicFeeInfo(
  therapistId: number
): Promise<{ id: number; sessionFeeInr: number; offersDiscoveryCall: boolean } | null> {
  const [row] = await db
    .select({
      id: therapists.id,
      sessionFeeInr: therapists.sessionFeeInr,
      offersDiscoveryCall: therapists.offersDiscoveryCall,
    })
    .from(therapists)
    .where(eq(therapists.id, therapistId))
    .limit(1);
  return row ?? null;
}

export async function getTherapistQrTarget(params: {
  therapistId: number;
  sandboxPresetFeeInr?: number | null;
}): Promise<
  | {
      therapistId: number;
      payeeName: string;
      upiId: string;
      amountInr: number;
      isTestSandbox: boolean;
    }
  | { error: string; status: number }
> {
  const [row] = await db
    .select()
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  const isAllowedSandbox =
    isTestTherapistModeEnabled() && row?.credentialStatus === 'test_sandbox';

  if (
    !row ||
    (!isAllowedSandbox &&
      row.credentialStatus !== 'verified_licensed' &&
      row.credentialStatus !== 'verified_counselor')
  ) {
    return { status: 404, error: 'Certified therapist not found.' };
  }

  const effectiveUpi = normalizeUpiId(
    row.upiId || (isAllowedSandbox ? 'sandbox.therapist@upi' : '')
  );
  if (!isValidUpiId(effectiveUpi)) {
    return {
      status: 400,
      error: `${row.fullName} has not saved a valid receiving UPI ID yet.`,
    };
  }

  let amountInr = 0;
  if (row.sessionFeeInr > 0) {
    amountInr = row.sessionFeeInr;
  } else if (
    isAllowedSandbox &&
    typeof params.sandboxPresetFeeInr === 'number' &&
    (TEST_SANDBOX_FEE_PRESETS_INR as readonly number[]).includes(
      params.sandboxPresetFeeInr
    )
  ) {
    amountInr = params.sandboxPresetFeeInr;
  }

  return {
    therapistId: row.id,
    payeeName: row.fullName,
    upiId: effectiveUpi,
    amountInr,
    isTestSandbox: isAllowedSandbox,
  };
}

export async function getPublicTherapistById(
  therapistId: number
): Promise<TherapistProfilePublic | null> {
  const [row] = await db
    .select()
    .from(therapists)
    .where(eq(therapists.id, therapistId))
    .limit(1);

  if (!row) return null;
  const allowSandbox = isTestTherapistModeEnabled();
  const isVerified =
    row.credentialStatus === 'verified_licensed' ||
    row.credentialStatus === 'verified_counselor' ||
    (allowSandbox && row.credentialStatus === 'test_sandbox');

  if (!isVerified) return null;

  const ratingMap = await getRatingStatsMap([row.id]);
  const stats = ratingMap.get(row.id) ?? { averageRating: null, reviewCount: 0 };
  return toPublicTherapist(row, {
    averageRating: stats.averageRating,
    reviewCount: stats.reviewCount,
  });
}

export async function touchTherapistHeartbeat(therapistId: number): Promise<boolean> {
  const now = new Date();
  const updated = await db
    .update(therapists)
    .set({
      lastSeenAt: now,
    })
    .where(eq(therapists.id, therapistId))
    .returning({ isAvailableNow: therapists.isAvailableNow });
  return Boolean(updated[0]?.isAvailableNow);
}

export async function markTherapistOffline(therapistId: number): Promise<void> {
  const now = new Date();
  await db
    .update(therapists)
    .set({
      isAvailableNow: false,
      updatedAt: now,
    })
    .where(eq(therapists.id, therapistId));
}

export async function sweepStaleOnlineTherapists(
  activeTherapistIds?: Set<number>
): Promise<number[]> {
  const cutoff = new Date(Date.now() - THERAPIST_HEARTBEAT_TIMEOUT_MS);
  const activeIds = activeTherapistIds
    ? Array.from(activeTherapistIds).filter((id) => Number.isInteger(id) && id > 0)
    : [];

  const staleCondition = or(
    isNull(therapists.lastSeenAt),
    lte(therapists.lastSeenAt, cutoff)
  );

  const whereClause =
    activeIds.length > 0
      ? and(
          eq(therapists.isAvailableNow, true),
          staleCondition,
          notInArray(therapists.id, activeIds)
        )
      : and(eq(therapists.isAvailableNow, true), staleCondition);

  const swept = await db
    .update(therapists)
    .set({
      isAvailableNow: false,
      updatedAt: new Date(),
    })
    .where(whereClause)
    .returning({ id: therapists.id });

  return swept.map((r) => r.id);
}

export async function getRecommendedTherapists(params: {
  preScreening?: PreScreeningProfile | null;
  matchScreening?: TherapistMatchScreening | null;
  sortBy?: MatchSortBy | null;
  maxBudgetInr?: number | null;
  availableOnly?: boolean;
  callMode?: TherapistCallMode | null;
  language?: string | null;
  specialization?: string | null;
  includeTestMode?: boolean;
}): Promise<TherapistProfilePublic[]> {
  const allowSandbox = Boolean(
    params.includeTestMode && isTestTherapistModeEnabled()
  );
  const allowedStatuses: CredentialStatus[] = allowSandbox
    ? ['verified_licensed', 'verified_counselor', 'test_sandbox']
    : ['verified_licensed', 'verified_counselor'];

  const rows = await db
    .select()
    .from(therapists)
    .where(inArray(therapists.credentialStatus, allowedStatuses));

  const effectiveLanguage =
    params.language?.trim() || params.matchScreening?.preferredLanguage?.trim() || '';

  const filtered = rows.filter((row) => {
    if (params.availableOnly && !row.isAvailableNow) return false;
    if (params.callMode === 'video' && !row.supportsVideo) return false;
    if (params.callMode === 'voice' && !row.supportsVoice) return false;
    if (
      typeof params.maxBudgetInr === 'number' &&
      Number.isFinite(params.maxBudgetInr) &&
      params.maxBudgetInr >= 0
    ) {
      const fitsFreeDiscovery = params.maxBudgetInr === 0 && (row.sessionFeeInr === 0 || row.offersDiscoveryCall);
      if (row.sessionFeeInr > params.maxBudgetInr && !fitsFreeDiscovery) {
        return false;
      }
    }
    if (effectiveLanguage) {
      const lang = effectiveLanguage.toLowerCase();
      const langs = Array.isArray(row.languages) ? row.languages : [];
      if (!langs.some((l) => l.toLowerCase().includes(lang))) return false;
    }
    if (params.specialization && params.specialization.trim()) {
      const spec = params.specialization.trim().toLowerCase();
      const specs = Array.isArray(row.specializations) ? row.specializations : [];
      if (!specs.some((s) => s.toLowerCase().includes(spec))) return false;
    }
    return true;
  });

  const reasonQuery = (
    params.matchScreening?.primaryConcern ||
    params.preScreening?.primaryReason ||
    ''
  ).toLowerCase();
  const detailQuery = params.preScreening?.reasonDetails?.toLowerCase() ?? '';
  const userRegion = params.preScreening?.region?.toLowerCase() ?? '';
  const preferredApproach = params.matchScreening?.preferredApproach ?? null;
  const urgency = params.matchScreening?.urgency ?? null;
  const budgetTier = params.matchScreening?.budgetTier ?? null;
  const budgetMaxInr = budgetTier
    ? MATCH_BUDGET_OPTIONS.find((b) => b.id === budgetTier)?.maxInr ?? null
    : null;

  const ratingMap = await getRatingStatsMap(filtered.map((r) => r.id));

  const scored = filtered.map((row) => {
    let score = 0;
    const reasons: string[] = [];
    const approaches = inferTherapistApproaches(row);
    const stats = ratingMap.get(row.id) ?? { averageRating: null, reviewCount: 0 };

    // 1. Availability & Urgency weight
    if (row.isAvailableNow) {
      score += urgency === 'right_now' ? 58 : 42;
      reasons.push(
        urgency === 'right_now' ? 'Online now for immediate call' : 'Available right now'
      );
    } else if (urgency === 'right_now') {
      score -= 10;
    }

    // 2. Approach / Therapy Style Match
    if (preferredApproach && approaches.includes(preferredApproach)) {
      score += 34;
      const appOption = THERAPY_APPROACH_OPTIONS.find((a) => a.id === preferredApproach);
      if (appOption) {
        reasons.push(`${appOption.shortLabel} approach`);
      }
    }

    // 3. Concern & Focus Specialization Match
    const specs = Array.isArray(row.specializations) ? row.specializations : [];
    const matchedSpec = specs.find((s) => {
      const sl = s.toLowerCase();
      if (reasonQuery && (sl.includes(reasonQuery) || reasonQuery.includes(sl))) {
        return true;
      }
      const words = sl.split(/[\s,/]+/).filter((w) => w.length >= 4);
      return words.some(
        (w) => reasonQuery.includes(w) || detailQuery.includes(w)
      );
    });
    if (matchedSpec) {
      score += 32;
      reasons.push(`Focus match: ${matchedSpec}`);
    }

    // 4. Affordability & Budget Fit
    if (budgetMaxInr !== null) {
      if (row.sessionFeeInr === 0) {
        score += 26;
        reasons.push('₹0 Free session');
      } else if (row.sessionFeeInr <= budgetMaxInr) {
        score += 24;
        reasons.push(`Within your ₹${budgetMaxInr} budget`);
      } else if (budgetMaxInr === 0 && row.offersDiscoveryCall) {
        score += 18;
        reasons.push('15-min Free Discovery available');
      } else {
        score -= 8;
      }
    } else if (row.sessionFeeInr === 0) {
      score += 14;
    } else if (row.sessionFeeInr <= 500) {
      score += 12;
      reasons.push('Highly affordable rate');
    } else if (row.sessionFeeInr <= 1000) {
      score += 8;
    }

    if (row.offersDiscoveryCall) {
      score += 6;
    }

    // 5. Verified Ratings & Reviews
    if (stats.averageRating !== null && stats.reviewCount > 0) {
      const volumeBoost = Math.min(8, stats.reviewCount);
      score += Math.round(stats.averageRating * 4.5 + volumeBoost);
      reasons.push(
        `Rated ${stats.averageRating.toFixed(1)}★ (${stats.reviewCount} review${stats.reviewCount === 1 ? '' : 's'})`
      );
    }

    // 6. Credentials & Experience
    if (row.credentialStatus === 'test_sandbox') {
      score += 8;
      reasons.push('[Test Mode] Sandbox');
    } else if (row.credentialStatus === 'verified_licensed') {
      score += 18;
      reasons.push(
        `${PRACTICE_TYPE_LABELS[row.practiceType as PracticeType] || 'Licensed'}`
      );
    } else {
      score += 12;
    }

    if (userRegion && row.region.toLowerCase().includes(userRegion.split(' ')[0])) {
      score += 6;
    }

    score += Math.min(12, row.yearsExperience * 2);

    return {
      profile: toPublicTherapist(row, {
        matchScore: Math.max(0, score),
        matchReasons: reasons.slice(0, 4),
        averageRating: stats.averageRating,
        reviewCount: stats.reviewCount,
      }),
      score: Math.max(0, score),
    };
  });

  const sortBy = params.sortBy ?? 'best_match';
  scored.sort((a, b) => {
    if (sortBy === 'available_now') {
      if (b.profile.isAvailableNow !== a.profile.isAvailableNow) {
        return b.profile.isAvailableNow ? 1 : -1;
      }
      if (b.score !== a.score) return b.score - a.score;
    } else if (sortBy === 'most_affordable') {
      const effectiveFeeA = a.profile.sessionFeeInr === 0 ? 0 : a.profile.sessionFeeInr;
      const effectiveFeeB = b.profile.sessionFeeInr === 0 ? 0 : b.profile.sessionFeeInr;
      if (effectiveFeeA !== effectiveFeeB) return effectiveFeeA - effectiveFeeB;
      if (b.profile.offersDiscoveryCall !== a.profile.offersDiscoveryCall) {
        return b.profile.offersDiscoveryCall ? 1 : -1;
      }
      if (b.score !== a.score) return b.score - a.score;
    } else if (sortBy === 'highest_rated') {
      const ratingA = a.profile.averageRating ?? 0;
      const ratingB = b.profile.averageRating ?? 0;
      if (ratingB !== ratingA) return ratingB - ratingA;
      if (b.profile.reviewCount !== a.profile.reviewCount) {
        return b.profile.reviewCount - a.profile.reviewCount;
      }
      if (b.score !== a.score) return b.score - a.score;
    } else {
      if (b.score !== a.score) return b.score - a.score;
    }

    if (b.profile.isAvailableNow !== a.profile.isAvailableNow) {
      return b.profile.isAvailableNow ? 1 : -1;
    }
    return b.profile.yearsExperience - a.profile.yearsExperience;
  });

  return scored.map((s) => s.profile);
}

export async function createTherapistConnection(params: {
  therapistId: number;
  clientUserId: number | null;
  clientAlias: string;
  callMode: TherapistCallMode;
  clientReflectionConsent: boolean;
  preScreening: PreScreeningProfile | null;
  quickReflectionNote?: string | null;
  sessionIntent?: 'chemistry_call' | 'full_session';
  highLevelGoals?: string | null;
  preferredContactNote?: string | null;
  fallbackTestReflections?: SharedReflectionItem[] | null;
}): Promise<TherapistConnectionInfo | { error: string; status: number }> {
  if (!params.clientReflectionConsent) {
    return {
      status: 400,
      error:
        'Please accept the Terms & Conditions confirming automatic sharing of your reflection memory with your chosen therapist.',
    };
  }

  const [therapist] = await db
    .select()
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  const isAllowedSandbox =
    isTestTherapistModeEnabled() && therapist?.credentialStatus === 'test_sandbox';

  if (
    !therapist ||
    (!isAllowedSandbox &&
      therapist.credentialStatus !== 'verified_licensed' &&
      therapist.credentialStatus !== 'verified_counselor')
  ) {
    return {
      status: 404,
      error: 'Certified therapist not found.',
    };
  }

  if (!therapist.isAvailableNow) {
    return {
      status: 409,
      error: `${therapist.fullName} is currently marked offline. Please pick an available therapist.`,
    };
  }

  if (params.callMode === 'video' && !therapist.supportsVideo) {
    return {
      status: 400,
      error: `${therapist.fullName} currently accepts voice calls only.`,
    };
  }
  if (params.callMode === 'voice' && !therapist.supportsVoice) {
    return {
      status: 400,
      error: `${therapist.fullName} currently accepts video calls only.`,
    };
  }

  let reflections: SharedReflectionItem[] = [];
  if (params.clientUserId) {
    const saved = await db
      .select({
        id: therapySessions.id,
        startedAt: therapySessions.startedAt,
        moodScore: therapySessions.moodScore,
        moodLabel: therapySessions.moodLabel,
        summary: therapySessions.summary,
        takeaways: therapySessions.takeaways,
      })
      .from(therapySessions)
      .where(eq(therapySessions.userId, params.clientUserId))
      .orderBy(desc(therapySessions.startedAt))
      .limit(5);

    reflections = saved.map((s) => ({
      id: s.id,
      startedAt: s.startedAt.toISOString(),
      moodScore: s.moodScore,
      moodLabel: s.moodLabel,
      summary: s.summary,
      takeaways: Array.isArray(s.takeaways) ? s.takeaways : [],
    }));
  }

  const noteClean =
    typeof params.quickReflectionNote === 'string'
      ? params.quickReflectionNote.trim().slice(0, 800)
      : '';
  if (noteClean) {
    reflections = [
      {
        id: Date.now(),
        startedAt: new Date().toISOString(),
        moodScore: null,
        moodLabel: params.preScreening?.mindsetLabel || 'Pre-Session Reflection Note',
        summary: noteClean,
        takeaways: params.preScreening?.primaryReason
          ? [`Current focus: ${params.preScreening.primaryReason}`]
          : [],
      },
      ...reflections,
    ].slice(0, 6);
  }

  if (
    reflections.length === 0 &&
    isAllowedSandbox &&
    Array.isArray(params.fallbackTestReflections) &&
    params.fallbackTestReflections.length > 0
  ) {
    reflections = params.fallbackTestReflections.slice(0, 5);
  }

  const cleanGoals =
    typeof params.highLevelGoals === 'string' && params.highLevelGoals.trim()
      ? params.highLevelGoals.trim().slice(0, 600)
      : undefined;
  const cleanContactNote =
    typeof params.preferredContactNote === 'string' && params.preferredContactNote.trim()
      ? params.preferredContactNote.trim().slice(0, 160)
      : undefined;

  const snapshot: SharedReflectionSnapshot = {
    sharedAt: new Date().toISOString(),
    clientAlias: params.clientAlias,
    mindsetLabel: params.preScreening?.mindsetLabel,
    primaryReason: params.preScreening?.primaryReason,
    reasonDetails: params.preScreening?.reasonDetails || undefined,
    supportPreference: params.preScreening?.supportPreference,
    ...(params.sessionIntent ? { sessionIntent: params.sessionIntent } : {}),
    ...(cleanGoals ? { highLevelGoals: cleanGoals } : {}),
    ...(cleanContactNote ? { preferredContactNote: cleanContactNote } : {}),
    reflections,
  };

  const roomCode = `smr_${crypto.randomUUID().replace(/-/g, '')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CALL_ANSWER_WINDOW_SECONDS * 1000);
  const [inserted] = await db
    .insert(therapistConnections)
    .values({
      roomCode,
      therapistId: therapist.id,
      clientUserId: params.clientUserId,
      clientAlias: params.clientAlias,
      callMode: params.callMode,
      status: 'waiting',
      clientReflectionConsent: true,
      sharedMemorySnapshot: snapshot,
      startedAt: now,
      expiresAt,
    })
    .returning();

  return {
    id: inserted.id,
    roomCode: inserted.roomCode,
    therapistId: therapist.id,
    therapistName: therapist.fullName,
    therapistQualification: therapist.qualification,
    therapistLicense: `${therapist.licenseBody} · ${therapist.licenseNumber}`,
    clientAlias: inserted.clientAlias,
    hasSignedInClient: Boolean(inserted.clientUserId),
    callMode: inserted.callMode as TherapistCallMode,
    status: inserted.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: inserted.clientReflectionConsent,
    sharedMemorySnapshot: inserted.sharedMemorySnapshot,
    startedAt: inserted.startedAt.toISOString(),
    expiresAt: inserted.expiresAt ? inserted.expiresAt.toISOString() : null,
  };
}

function toPaymentSummary(
  row: typeof therapistPayments.$inferSelect,
  therapistName?: string
): TherapistPaymentSummary {
  return {
    id: row.id,
    receiptCode: row.receiptCode,
    therapistId: row.therapistId,
    ...(therapistName ? { therapistName } : {}),
    roomCode: row.roomCode,
    clientAlias: row.clientAlias,
    callMode: row.callMode as TherapistCallMode,
    sessionType: row.sessionType as PaymentSessionType,
    paymentMethod: row.paymentMethod as PaymentMethodType,
    grossAmountInr: row.grossAmountInr,
    platformFeeInr: row.platformFeeInr,
    therapistNetInr: row.therapistNetInr,
    status: row.status as PaymentRecordStatus,
    payoutStatus: row.payoutStatus as PayoutStatus,
    isTestSandbox: row.isTestSandbox,
    paymentReference: row.paymentReference ?? null,
    platformUpiSnapshot: row.platformUpiSnapshot ?? null,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    settledAt: row.settledAt ? row.settledAt.toISOString() : null,
  };
}

async function getPaymentsByRoomCodeMap(
  roomCodes: string[]
): Promise<Map<string, TherapistPaymentSummary>> {
  const map = new Map<string, TherapistPaymentSummary>();
  if (roomCodes.length === 0) return map;

  const rows = await db
    .select()
    .from(therapistPayments)
    .where(inArray(therapistPayments.roomCode, roomCodes));

  for (const r of rows) {
    if (r.roomCode) {
      map.set(r.roomCode, toPaymentSummary(r));
    }
  }
  return map;
}

export interface ExpiredWaitingCallEvent {
  roomCode: string;
  therapistId: number;
  clientAlias: string;
  refundedPayment: TherapistPaymentSummary | null;
}

export async function expireStaleWaitingConnections(): Promise<ExpiredWaitingCallEvent[]> {
  const now = new Date();
  const expiredRows = await db
    .update(therapistConnections)
    .set({
      status: 'missed',
      endedAt: now,
    })
    .where(
      and(
        eq(therapistConnections.status, 'waiting'),
        lte(therapistConnections.expiresAt, now)
      )
    )
    .returning();

  if (expiredRows.length === 0) return [];

  const events: ExpiredWaitingCallEvent[] = [];
  for (const conn of expiredRows) {
    let refundedPayment: TherapistPaymentSummary | null = null;
    const refundedRows = await db
      .update(therapistPayments)
      .set({
        status: 'refunded',
        payoutStatus: 'waived',
        notes:
          'Auto-refunded from escrow: therapist did not answer within the 10-minute window.',
      })
      .where(
        and(
          eq(therapistPayments.roomCode, conn.roomCode),
          eq(therapistPayments.status, 'authorized')
        )
      )
      .returning();

    if (refundedRows[0]) {
      refundedPayment = toPaymentSummary(refundedRows[0]);
    }
    events.push({
      roomCode: conn.roomCode,
      therapistId: conn.therapistId,
      clientAlias: conn.clientAlias,
      refundedPayment,
    });
  }
  return events;
}

export async function getIncomingConnectionsForTherapist(
  therapistId: number
): Promise<TherapistConnectionInfo[]> {
  await expireStaleWaitingConnections();

  const rows = await db
    .select({
      conn: therapistConnections,
      therapistName: therapists.fullName,
      therapistQualification: therapists.qualification,
      therapistLicenseBody: therapists.licenseBody,
      therapistLicenseNumber: therapists.licenseNumber,
    })
    .from(therapistConnections)
    .innerJoin(therapists, eq(therapistConnections.therapistId, therapists.id))
    .where(
      and(
        eq(therapistConnections.therapistId, therapistId),
        inArray(therapistConnections.status, ['waiting', 'active'])
      )
    )
    .orderBy(desc(therapistConnections.startedAt))
    .limit(20);

  const paymentMap = await getPaymentsByRoomCodeMap(rows.map((r) => r.conn.roomCode));

  return rows.map(({ conn, ...t }) => ({
    id: conn.id,
    roomCode: conn.roomCode,
    therapistId: conn.therapistId,
    therapistName: t.therapistName,
    therapistQualification: t.therapistQualification,
    therapistLicense: `${t.therapistLicenseBody} · ${t.therapistLicenseNumber}`,
    clientAlias: conn.clientAlias,
    hasSignedInClient: Boolean(conn.clientUserId),
    callMode: conn.callMode as TherapistCallMode,
    status: conn.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: conn.clientReflectionConsent,
    sharedMemorySnapshot: conn.sharedMemorySnapshot,
    startedAt: conn.startedAt.toISOString(),
    expiresAt: conn.expiresAt ? conn.expiresAt.toISOString() : null,
    paymentSummary: paymentMap.get(conn.roomCode) ?? null,
  }));
}

export async function getConnectionByRoomCode(
  roomCode: string
): Promise<TherapistConnectionInfo | null> {
  await expireStaleWaitingConnections();

  const [row] = await db
    .select({
      conn: therapistConnections,
      therapistName: therapists.fullName,
      therapistQualification: therapists.qualification,
      therapistLicenseBody: therapists.licenseBody,
      therapistLicenseNumber: therapists.licenseNumber,
    })
    .from(therapistConnections)
    .innerJoin(therapists, eq(therapistConnections.therapistId, therapists.id))
    .where(eq(therapistConnections.roomCode, roomCode))
    .limit(1);

  if (!row) return null;
  const { conn, ...t } = row;
  const paymentMap = await getPaymentsByRoomCodeMap([conn.roomCode]);

  return {
    id: conn.id,
    roomCode: conn.roomCode,
    therapistId: conn.therapistId,
    therapistName: t.therapistName,
    therapistQualification: t.therapistQualification,
    therapistLicense: `${t.therapistLicenseBody} · ${t.therapistLicenseNumber}`,
    clientAlias: conn.clientAlias,
    hasSignedInClient: Boolean(conn.clientUserId),
    callMode: conn.callMode as TherapistCallMode,
    status: conn.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: conn.clientReflectionConsent,
    sharedMemorySnapshot: conn.sharedMemorySnapshot,
    startedAt: conn.startedAt.toISOString(),
    expiresAt: conn.expiresAt ? conn.expiresAt.toISOString() : null,
    paymentSummary: paymentMap.get(conn.roomCode) ?? null,
  };
}

export async function markConnectionActive(roomCode: string): Promise<boolean> {
  const now = new Date();
  const updated = await db
    .update(therapistConnections)
    .set({ status: 'active' })
    .where(
      and(
        eq(therapistConnections.roomCode, roomCode),
        eq(therapistConnections.status, 'waiting'),
        or(
          isNull(therapistConnections.expiresAt),
          gt(therapistConnections.expiresAt, now)
        )
      )
    )
    .returning({ id: therapistConnections.id });

  if (updated.length > 0) return true;

  const [current] = await db
    .select({ status: therapistConnections.status })
    .from(therapistConnections)
    .where(eq(therapistConnections.roomCode, roomCode))
    .limit(1);

  return current?.status === 'active';
}

export async function endTherapistConnection(
  roomCode: string,
  durationSeconds?: number
): Promise<boolean> {
  const [existing] = await db
    .select()
    .from(therapistConnections)
    .where(eq(therapistConnections.roomCode, roomCode))
    .limit(1);

  if (!existing) return false;
  if (existing.status === 'ended') return true;
  if (existing.status === 'missed') return false;

  const computedDuration =
    typeof durationSeconds === 'number' && durationSeconds >= 0
      ? Math.min(86400, Math.round(durationSeconds))
      : Math.max(0, Math.round((Date.now() - existing.startedAt.getTime()) / 1000));

  await db
    .update(therapistConnections)
    .set({
      status: 'ended',
      endedAt: new Date(),
      durationSeconds: computedDuration,
    })
    .where(eq(therapistConnections.id, existing.id));

  await db
    .update(therapists)
    .set({
      sessionsCompleted: sql`${therapists.sessionsCompleted} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(therapists.id, existing.therapistId));

  // Automatically release authorized escrow payment to therapist earnings when session finishes
  await db
    .update(therapistPayments)
    .set({
      status: 'captured',
      notes: 'Escrow captured upon session completion; queued for therapist payout.',
    })
    .where(
      and(
        eq(therapistPayments.roomCode, roomCode),
        eq(therapistPayments.status, 'authorized')
      )
    );

  // Update primary therapist continuity record if signed-in client completed a session
  if (existing.clientUserId) {
    const [paymentRow] = await db
      .select({ sessionType: therapistPayments.sessionType })
      .from(therapistPayments)
      .where(eq(therapistPayments.roomCode, roomCode))
      .limit(1);

    const isChemistryCall =
      existing.sharedMemorySnapshot?.sessionIntent === 'chemistry_call' ||
      paymentRow?.sessionType === 'discovery_free';

    const now = new Date();
    const [activeRel] = await db
      .select()
      .from(clientTherapistRelationships)
      .where(
        and(
          eq(clientTherapistRelationships.clientUserId, existing.clientUserId),
          eq(clientTherapistRelationships.therapistId, existing.therapistId),
          eq(clientTherapistRelationships.status, 'active')
        )
      )
      .limit(1);

    if (activeRel) {
      await db
        .update(clientTherapistRelationships)
        .set({
          chemistryCallCompleted:
            activeRel.chemistryCallCompleted || isChemistryCall,
          chemistryCallRoomCode:
            activeRel.chemistryCallRoomCode ?? (isChemistryCall ? roomCode : null),
          sessionsCompletedTogether: sql`${clientTherapistRelationships.sessionsCompletedTogether} + 1`,
          lastSessionAt: now,
          updatedAt: now,
        })
        .where(eq(clientTherapistRelationships.id, activeRel.id));
    }
  }

  return true;
}

export async function upsertSandboxTestTherapist(params?: {
  fullName?: string;
  supportsVideo?: boolean;
  supportsVoice?: boolean;
  createOnly?: boolean;
}): Promise<{
  therapist: TherapistSelfProfile;
  therapistToken: string;
}> {
  if (!isTestTherapistModeEnabled()) {
    throw new Error('Test Therapist Mode is disabled.');
  }

  const rawToken = getSandboxTherapistToken();
  const tokenHash = hashTherapistToken(rawToken);
  const now = new Date();
  const requestedName = params?.fullName?.trim();
  const cleanName = requestedName
    ? requestedName.includes('[Test Mode]')
      ? requestedName.slice(0, 80)
      : `[Test Mode] ${requestedName}`.slice(0, 80)
    : '[Test Mode] Sandbox Therapist';

  const [existing] = await db
    .select()
    .from(therapists)
    .where(sql`lower(${therapists.email}) = ${SANDBOX_THERAPIST_EMAIL}`)
    .limit(1);

  if (existing) {
    if (params?.createOnly) {
      const ratingMap = await getRatingStatsMap([existing.id]);
      return {
        therapist: toSelfTherapist(existing, ratingMap.get(existing.id)),
        therapistToken: rawToken,
      };
    }

    const [updated] = await db
      .update(therapists)
      .set({
        fullName: requestedName ? cleanName : existing.fullName,
        accessTokenHash: tokenHash,
        credentialStatus: 'test_sandbox',
        verificationNotes:
          'Temporary Test/Sandbox profile for two-tester experiment mode (ALLOW_TEST_THERAPIST_MODE).',
        isAvailableNow: true,
        lastSeenAt: now,
        supportsVideo: params?.supportsVideo ?? true,
        supportsVoice: params?.supportsVoice ?? true,
        upiId: existing.upiId || 'sandbox.therapist@upi',
        updatedAt: now,
      })
      .where(eq(therapists.id, existing.id))
      .returning();

    const ratingMap = await getRatingStatsMap([updated.id]);
    return {
      therapist: toSelfTherapist(updated, ratingMap.get(updated.id)),
      therapistToken: rawToken,
    };
  }

  const [created] = await db
    .insert(therapists)
    .values({
      userId: null,
      fullName: cleanName,
      email: SANDBOX_THERAPIST_EMAIL,
      accessTokenHash: tokenHash,
      practiceType: 'counseling_psychologist',
      qualification: 'Test Mode Sandbox (Non-Clinical)',
      licenseBody: 'StillMind Test Sandbox',
      licenseNumber: 'TEST-SANDBOX-01',
      yearsExperience: 1,
      supervisedHours: 0,
      specializations: [...THERAPIST_SPECIALIZATIONS],
      languages: [...THERAPIST_LANGUAGE_OPTIONS],
      region: 'Test Sandbox (Global)',
      bio: 'Temporary sandbox therapist profile for testing live video, voice, messaging, and automatic reflection sharing between two testers before certified practitioners join.',
      upiId: 'sandbox.therapist@upi',
      sessionFeeInr: 0,
      offersDiscoveryCall: true,
      credentialStatus: 'test_sandbox',
      verificationNotes:
        'Temporary Test/Sandbox profile for two-tester experiment mode (ALLOW_TEST_THERAPIST_MODE).',
      termsAccepted: true,
      termsAcceptedAt: now,
      isAvailableNow: true,
      lastSeenAt: now,
      supportsVideo: params?.supportsVideo ?? true,
      supportsVoice: params?.supportsVoice ?? true,
    })
    .returning();

  return {
    therapist: toSelfTherapist(created),
    therapistToken: rawToken,
  };
}

export async function appendReflectionToConnection(
  roomCode: string,
  item: {
    moodScore: number | null;
    moodLabel: string | null;
    summary: string;
    takeaways: string[];
  }
): Promise<SharedReflectionSnapshot | null> {
  const [existing] = await db
    .select()
    .from(therapistConnections)
    .where(eq(therapistConnections.roomCode, roomCode))
    .limit(1);

  if (!existing) return null;

  const base: SharedReflectionSnapshot = existing.sharedMemorySnapshot ?? {
    sharedAt: new Date().toISOString(),
    clientAlias: existing.clientAlias,
    reflections: [],
  };

  const newEntry: SharedReflectionItem = {
    id: Date.now(),
    startedAt: new Date().toISOString(),
    moodScore: item.moodScore,
    moodLabel: item.moodLabel,
    summary: item.summary,
    takeaways: item.takeaways,
  };

  const updatedSnapshot: SharedReflectionSnapshot = {
    ...base,
    sharedAt: new Date().toISOString(),
    reflections: [newEntry, ...(base.reflections ?? [])].slice(0, 10),
  };

  await db
    .update(therapistConnections)
    .set({ sharedMemorySnapshot: updatedSnapshot })
    .where(eq(therapistConnections.id, existing.id));

  return updatedSnapshot;
}

export async function getTherapistReviews(
  therapistId: number,
  limit = 30
): Promise<{
  averageRating: number | null;
  reviewCount: number;
  reviews: TherapistReview[];
} | null> {
  const [therapist] = await db
    .select({
      id: therapists.id,
      credentialStatus: therapists.credentialStatus,
    })
    .from(therapists)
    .where(eq(therapists.id, therapistId))
    .limit(1);

  const isAllowedSandbox =
    isTestTherapistModeEnabled() && therapist?.credentialStatus === 'test_sandbox';

  if (
    !therapist ||
    (!isAllowedSandbox &&
      therapist.credentialStatus !== 'verified_licensed' &&
      therapist.credentialStatus !== 'verified_counselor')
  ) {
    return null;
  }

  const statsMap = await getRatingStatsMap([therapistId]);
  const stats = statsMap.get(therapistId) ?? { averageRating: null, reviewCount: 0 };

  const rows = await db
    .select()
    .from(therapistReviews)
    .where(eq(therapistReviews.therapistId, therapistId))
    .orderBy(desc(therapistReviews.createdAt))
    .limit(Math.max(1, Math.min(50, limit)));

  return {
    averageRating: stats.averageRating,
    reviewCount: stats.reviewCount,
    reviews: rows.map((r) => ({
      id: r.id,
      therapistId: r.therapistId,
      reviewerAlias: r.reviewerAlias,
      rating: r.rating,
      tags: Array.isArray(r.tags) ? r.tags : [],
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function submitTherapistReview(params: {
  therapistId: number;
  clientUserId: number | null;
  roomCode: string | null;
  reviewerAlias: string;
  rating: number;
  tags: string[];
  comment: string | null;
}): Promise<
  | {
      review: TherapistReview;
      averageRating: number | null;
      reviewCount: number;
    }
  | { error: string; status: number }
> {
  const [therapist] = await db
    .select({
      id: therapists.id,
      credentialStatus: therapists.credentialStatus,
    })
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  const isAllowedSandbox =
    isTestTherapistModeEnabled() && therapist?.credentialStatus === 'test_sandbox';

  if (
    !therapist ||
    (!isAllowedSandbox &&
      therapist.credentialStatus !== 'verified_licensed' &&
      therapist.credentialStatus !== 'verified_counselor')
  ) {
    return { status: 404, error: 'Therapist not found.' };
  }

  let savedRow: typeof therapistReviews.$inferSelect;

  if (params.roomCode) {
    const [existingForRoom] = await db
      .select()
      .from(therapistReviews)
      .where(
        and(
          eq(therapistReviews.therapistId, params.therapistId),
          eq(therapistReviews.roomCode, params.roomCode)
        )
      )
      .limit(1);

    if (existingForRoom) {
      const [updated] = await db
        .update(therapistReviews)
        .set({
          rating: params.rating,
          tags: params.tags,
          comment: params.comment,
          reviewerAlias: params.reviewerAlias,
        })
        .where(eq(therapistReviews.id, existingForRoom.id))
        .returning();
      savedRow = updated;
    } else {
      const [inserted] = await db
        .insert(therapistReviews)
        .values({
          therapistId: params.therapistId,
          clientUserId: params.clientUserId,
          roomCode: params.roomCode,
          reviewerAlias: params.reviewerAlias,
          rating: params.rating,
          tags: params.tags,
          comment: params.comment,
        })
        .returning();
      savedRow = inserted;
    }
  } else {
    const [inserted] = await db
      .insert(therapistReviews)
      .values({
        therapistId: params.therapistId,
        clientUserId: params.clientUserId,
        roomCode: null,
        reviewerAlias: params.reviewerAlias,
        rating: params.rating,
        tags: params.tags,
        comment: params.comment,
      })
      .returning();
    savedRow = inserted;
  }

  const statsMap = await getRatingStatsMap([params.therapistId]);
  const stats = statsMap.get(params.therapistId) ?? {
    averageRating: params.rating,
    reviewCount: 1,
  };

  return {
    review: {
      id: savedRow.id,
      therapistId: savedRow.therapistId,
      reviewerAlias: savedRow.reviewerAlias,
      rating: savedRow.rating,
      tags: Array.isArray(savedRow.tags) ? savedRow.tags : [],
      comment: savedRow.comment,
      createdAt: savedRow.createdAt.toISOString(),
    },
    averageRating: stats.averageRating,
    reviewCount: stats.reviewCount,
  };
}

export async function getPlatformPaymentSettings(): Promise<PlatformPaymentSettings> {
  const [existing] = await db
    .select()
    .from(platformPaymentSettings)
    .where(eq(platformPaymentSettings.singletonKey, 'default'))
    .limit(1);

  if (existing) {
    return {
      upiId: existing.upiId,
      accountHolderName: existing.accountHolderName,
      businessName: existing.businessName,
      bankAccountHint: existing.bankAccountHint,
      notes: existing.notes,
      platformFeePercent: STILLMIND_PLATFORM_FEE_PERCENT,
      updatedAt: existing.updatedAt ? existing.updatedAt.toISOString() : null,
      updatedByEmail: existing.updatedByEmail ?? null,
    };
  }

  const [created] = await db
    .insert(platformPaymentSettings)
    .values({
      singletonKey: 'default',
      upiId: 'stillmind.platform@upi',
      accountHolderName: 'StillMind Care Services',
      businessName: 'StillMind',
      bankAccountHint: '',
      notes:
        '15% platform & escrow share for StillMind video, AI reflection memory & operations.',
      updatedByEmail: null,
    })
    .onConflictDoNothing({ target: platformPaymentSettings.singletonKey })
    .returning();

  if (created) {
    return {
      upiId: created.upiId,
      accountHolderName: created.accountHolderName,
      businessName: created.businessName,
      bankAccountHint: created.bankAccountHint,
      notes: created.notes,
      platformFeePercent: STILLMIND_PLATFORM_FEE_PERCENT,
      updatedAt: created.updatedAt ? created.updatedAt.toISOString() : null,
      updatedByEmail: created.updatedByEmail ?? null,
    };
  }

  const [refetched] = await db
    .select()
    .from(platformPaymentSettings)
    .where(eq(platformPaymentSettings.singletonKey, 'default'))
    .limit(1);

  return {
    upiId: refetched?.upiId ?? 'stillmind.platform@upi',
    accountHolderName: refetched?.accountHolderName ?? 'StillMind Care Services',
    businessName: refetched?.businessName ?? 'StillMind',
    bankAccountHint: refetched?.bankAccountHint ?? '',
    notes:
      refetched?.notes ??
      '15% platform & escrow share for StillMind video, AI reflection memory & operations.',
    platformFeePercent: STILLMIND_PLATFORM_FEE_PERCENT,
    updatedAt: refetched?.updatedAt ? refetched.updatedAt.toISOString() : null,
    updatedByEmail: refetched?.updatedByEmail ?? null,
  };
}

export async function updatePlatformPaymentSettings(params: {
  upiId: string;
  accountHolderName: string;
  businessName: string;
  bankAccountHint: string;
  notes: string;
  updatedByEmail: string | null;
}): Promise<PlatformPaymentSettings> {
  await getPlatformPaymentSettings();
  const now = new Date();
  const [updated] = await db
    .update(platformPaymentSettings)
    .set({
      upiId: normalizeUpiId(params.upiId),
      accountHolderName: params.accountHolderName.trim().slice(0, 80),
      businessName: params.businessName.trim().slice(0, 60),
      bankAccountHint: params.bankAccountHint.trim().slice(0, 120),
      notes: params.notes.trim().slice(0, 300),
      updatedByEmail: params.updatedByEmail
        ? params.updatedByEmail.trim().toLowerCase().slice(0, 120)
        : null,
      updatedAt: now,
    })
    .where(eq(platformPaymentSettings.singletonKey, 'default'))
    .returning();

  return {
    upiId: updated.upiId,
    accountHolderName: updated.accountHolderName,
    businessName: updated.businessName,
    bankAccountHint: updated.bankAccountHint,
    notes: updated.notes,
    platformFeePercent: STILLMIND_PLATFORM_FEE_PERCENT,
    updatedAt: updated.updatedAt ? updated.updatedAt.toISOString() : null,
    updatedByEmail: updated.updatedByEmail ?? null,
  };
}

export async function checkoutAndCreateTherapistConnection(params: {
  therapistId: number;
  clientUserId: number | null;
  clientAlias: string;
  callMode: TherapistCallMode;
  sessionType: PaymentSessionType;
  paymentMethod: PaymentMethodType;
  paymentReference?: string | null;
  sandboxPresetFeeInr?: number | null;
  simulateOutcome?: 'succeed' | 'decline';
  qrVerifiedUpiId?: string | null;
  qrVerifiedAmountInr?: number | null;
  clientReflectionConsent: boolean;
  preScreening: PreScreeningProfile | null;
  quickReflectionNote?: string | null;
  sessionIntent?: 'chemistry_call' | 'full_session';
  highLevelGoals?: string | null;
  preferredContactNote?: string | null;
  fallbackTestReflections?: SharedReflectionItem[] | null;
}): Promise<
  | {
      connection: TherapistConnectionInfo;
      payment: TherapistPaymentSummary;
    }
  | { error: string; status: number }
> {
  const [therapist] = await db
    .select()
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  const isAllowedSandbox =
    isTestTherapistModeEnabled() && therapist?.credentialStatus === 'test_sandbox';

  if (
    !therapist ||
    (!isAllowedSandbox &&
      therapist.credentialStatus !== 'verified_licensed' &&
      therapist.credentialStatus !== 'verified_counselor')
  ) {
    return { status: 404, error: 'Certified therapist not found.' };
  }

  if (params.sessionType === 'discovery_free' && !therapist.offersDiscoveryCall) {
    return {
      status: 400,
      error: `${therapist.fullName} offers full paid sessions only (no 15-min Chemistry Call).`,
    };
  }

  // Server-authoritative fee calculation (never trust client-supplied arbitrary prices)
  let grossAmountInr = 0;
  if (params.sessionType === 'full_session') {
    if (therapist.sessionFeeInr > 0) {
      grossAmountInr = therapist.sessionFeeInr;
    } else if (
      isAllowedSandbox &&
      typeof params.sandboxPresetFeeInr === 'number' &&
      (TEST_SANDBOX_FEE_PRESETS_INR as readonly number[]).includes(
        params.sandboxPresetFeeInr
      )
    ) {
      grossAmountInr = params.sandboxPresetFeeInr;
    }
  }

  // Simulate payment gateway failure when experimenting with decline/retry paths
  if (
    params.simulateOutcome === 'decline' &&
    grossAmountInr > 0 &&
    (isAllowedSandbox || isTestTherapistModeEnabled())
  ) {
    return {
      status: 402,
      error:
        'Sandbox Checkout Declined: Simulated UPI/card authorization failed. Please retry or verify your UPI payment.',
    };
  }

  const effectiveTherapistUpi = normalizeUpiId(
    therapist.upiId || (isAllowedSandbox ? 'sandbox.therapist@upi' : '')
  );
  const isPaid = grossAmountInr > 0;
  if (isPaid && !isValidUpiId(effectiveTherapistUpi)) {
    return {
      status: 400,
      error: `${therapist.fullName} has not saved a valid receiving UPI ID yet.`,
    };
  }
  if (
    isPaid &&
    params.qrVerifiedUpiId &&
    (normalizeUpiId(params.qrVerifiedUpiId) !== effectiveTherapistUpi ||
      (typeof params.qrVerifiedAmountInr === 'number' &&
        params.qrVerifiedAmountInr !== grossAmountInr))
  ) {
    return {
      status: 409,
      error:
        'The therapist updated their UPI ID or session rate. Please generate a fresh UPI QR code to pay the updated amount.',
    };
  }
  if (isPaid && params.paymentMethod === 'free_discovery') {
    return {
      status: 402,
      error: 'Please complete the UPI QR payment before connecting to this paid session.',
    };
  }

  const refClean =
    typeof params.paymentReference === 'string'
      ? params.paymentReference.trim().slice(0, 64)
      : '';
  if (isPaid && !/^[a-zA-Z0-9._-]{6,64}$/.test(refClean)) {
    return {
      status: 402,
      error:
        'Please scan the UPI QR code and enter a valid UPI Transaction ID / UTR (at least 6 characters) to unlock the call.',
    };
  }

  const platformSettings = await getPlatformPaymentSettings();
  const resolvedIntent: 'chemistry_call' | 'full_session' =
    params.sessionIntent ??
    (params.sessionType === 'discovery_free' ? 'chemistry_call' : 'full_session');

  const connectionResult = await createTherapistConnection({
    therapistId: params.therapistId,
    clientUserId: params.clientUserId,
    clientAlias: params.clientAlias,
    callMode: params.callMode,
    clientReflectionConsent: params.clientReflectionConsent,
    preScreening: params.preScreening,
    quickReflectionNote: params.quickReflectionNote,
    sessionIntent: resolvedIntent,
    highLevelGoals: params.highLevelGoals,
    preferredContactNote: params.preferredContactNote,
    fallbackTestReflections: params.fallbackTestReflections,
  });

  if ('error' in connectionResult) {
    return connectionResult;
  }

  // Keep chosen primary therapist locked in when signed-in user connects for the first time
  if (params.clientUserId) {
    const [existingActive] = await db
      .select()
      .from(clientTherapistRelationships)
      .where(
        and(
          eq(clientTherapistRelationships.clientUserId, params.clientUserId),
          eq(clientTherapistRelationships.status, 'active')
        )
      )
      .limit(1);

    const goalsClean =
      typeof params.highLevelGoals === 'string' && params.highLevelGoals.trim()
        ? params.highLevelGoals.trim().slice(0, 600)
        : '';
    const contactClean =
      typeof params.preferredContactNote === 'string' && params.preferredContactNote.trim()
        ? params.preferredContactNote.trim().slice(0, 160)
        : '';

    if (!existingActive) {
      await db.insert(clientTherapistRelationships).values({
        clientUserId: params.clientUserId,
        therapistId: therapist.id,
        status: 'active',
        chemistryCallCompleted: false,
        highLevelGoals: goalsClean,
        preferredChannel: params.callMode,
        whatsappOrPhoneNote: contactClean,
      });
    } else if (
      existingActive.therapistId === therapist.id &&
      (goalsClean || contactClean)
    ) {
      await db
        .update(clientTherapistRelationships)
        .set({
          ...(goalsClean ? { highLevelGoals: goalsClean } : {}),
          ...(contactClean ? { whatsappOrPhoneNote: contactClean } : {}),
          updatedAt: new Date(),
        })
        .where(eq(clientTherapistRelationships.id, existingActive.id));
    }
  }

  const platformFeeInr =
    grossAmountInr > 0
      ? Math.round((grossAmountInr * STILLMIND_PLATFORM_FEE_PERCENT) / 100)
      : 0;
  const therapistNetInr = Math.max(0, grossAmountInr - platformFeeInr);
  const effectiveMethod: PaymentMethodType =
    params.sessionType === 'discovery_free' || !isPaid
      ? 'free_discovery'
      : params.paymentMethod;
  const status: PaymentRecordStatus = isPaid ? 'authorized' : 'free';
  const payoutStatus: PayoutStatus = isPaid ? 'pending_settlement' : 'waived';
  const isTestSandbox = isAllowedSandbox || isTestTherapistModeEnabled();
  const receiptCode = `smp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const [paymentRow] = await db
    .insert(therapistPayments)
    .values({
      receiptCode,
      therapistId: therapist.id,
      connectionId: connectionResult.id,
      roomCode: connectionResult.roomCode,
      clientUserId: params.clientUserId,
      clientAlias: connectionResult.clientAlias,
      callMode: connectionResult.callMode,
      sessionType: params.sessionType,
      paymentMethod: effectiveMethod,
      grossAmountInr,
      platformFeeInr,
      therapistNetInr,
      status,
      payoutStatus,
      isTestSandbox,
      paymentReference: isPaid ? refClean : null,
      platformUpiSnapshot: platformSettings.upiId,
      notes: isPaid
        ? `UPI QR payment verified (Ref: ${refClean}). Held in StillMind escrow; 15% StillMind share (₹${platformFeeInr}) / 85% practitioner payout (₹${therapistNetInr}).`
        : 'Complimentary 15-min Chemistry Call or sliding-scale ₹0 session.',
    })
    .returning();

  const payment: TherapistPaymentSummary = {
    ...toPaymentSummary(paymentRow, therapist.fullName),
    therapistUpiId: isPaid ? effectiveTherapistUpi : null,
  };
  return {
    connection: {
      ...connectionResult,
      paymentSummary: payment,
    },
    payment,
  };
}

export async function getPaymentByReceiptCode(receiptCode: string) {
  const [row] = await db
    .select({
      payment: therapistPayments,
      therapistName: therapists.fullName,
    })
    .from(therapistPayments)
    .innerJoin(therapists, eq(therapistPayments.therapistId, therapists.id))
    .where(eq(therapistPayments.receiptCode, receiptCode))
    .limit(1);

  return row ?? null;
}

export async function refundSessionPayment(params: {
  receiptCode: string;
}): Promise<TherapistPaymentSummary | { error: string; status: number }> {
  const [existing] = await db
    .select({
      payment: therapistPayments,
      therapistName: therapists.fullName,
    })
    .from(therapistPayments)
    .innerJoin(therapists, eq(therapistPayments.therapistId, therapists.id))
    .where(eq(therapistPayments.receiptCode, params.receiptCode))
    .limit(1);

  if (!existing) {
    return { status: 404, error: 'Payment receipt not found.' };
  }

  const p = existing.payment;
  if (p.status === 'refunded') {
    return toPaymentSummary(p, existing.therapistName);
  }
  if (p.grossAmountInr === 0 || p.status === 'free') {
    return { status: 400, error: 'Free ₹0 sessions do not require a refund.' };
  }
  if (p.payoutStatus === 'settled_to_therapist') {
    return {
      status: 409,
      error: 'Cannot refund after practitioner payout has already been settled.',
    };
  }

  const [updated] = await db
    .update(therapistPayments)
    .set({
      status: 'refunded',
      payoutStatus: 'waived',
      notes: 'Refunded back to client payment source.',
    })
    .where(eq(therapistPayments.id, p.id))
    .returning();

  if (p.roomCode) {
    await db
      .update(therapistConnections)
      .set({
        status: 'ended',
        endedAt: new Date(),
      })
      .where(
        and(
          eq(therapistConnections.roomCode, p.roomCode),
          eq(therapistConnections.status, 'waiting')
        )
      );
  }

  return toPaymentSummary(updated, existing.therapistName);
}

export async function getClientPaymentHistory(params: {
  clientUserId: number | null;
  authorizedRoomCodes?: string[];
}): Promise<TherapistPaymentSummary[]> {
  const roomCodes = (params.authorizedRoomCodes ?? []).filter(Boolean).slice(0, 20);
  if (!params.clientUserId && roomCodes.length === 0) {
    return [];
  }

  const condition =
    params.clientUserId && roomCodes.length > 0
      ? or(
          eq(therapistPayments.clientUserId, params.clientUserId),
          inArray(therapistPayments.roomCode, roomCodes)
        )
      : params.clientUserId
        ? eq(therapistPayments.clientUserId, params.clientUserId)
        : inArray(therapistPayments.roomCode, roomCodes);

  const rows = await db
    .select({
      payment: therapistPayments,
      therapistName: therapists.fullName,
    })
    .from(therapistPayments)
    .innerJoin(therapists, eq(therapistPayments.therapistId, therapists.id))
    .where(condition)
    .orderBy(desc(therapistPayments.createdAt))
    .limit(25);

  return rows.map((r) => toPaymentSummary(r.payment, r.therapistName));
}

export async function getTherapistEarningsAndPayments(
  therapistId: number
): Promise<TherapistEarningsSummary> {
  const rows = await db
    .select()
    .from(therapistPayments)
    .where(eq(therapistPayments.therapistId, therapistId))
    .orderBy(desc(therapistPayments.createdAt))
    .limit(40);

  let totalGrossInr = 0;
  let totalPlatformFeeInr = 0;
  let totalNetEarningsInr = 0;
  let inEscrowInr = 0;
  let pendingPayoutInr = 0;
  let settledPayoutInr = 0;
  let refundedInr = 0;
  let paidSessionsCount = 0;
  let freeDiscoveryCount = 0;

  for (const r of rows) {
    if (r.status === 'refunded') {
      refundedInr += r.grossAmountInr;
      continue;
    }
    if (r.grossAmountInr === 0 || r.status === 'free') {
      freeDiscoveryCount += 1;
      continue;
    }
    paidSessionsCount += 1;
    totalGrossInr += r.grossAmountInr;
    totalPlatformFeeInr += r.platformFeeInr;
    totalNetEarningsInr += r.therapistNetInr;

    if (r.status === 'authorized') {
      inEscrowInr += r.therapistNetInr;
    } else if (r.status === 'captured') {
      if (r.payoutStatus === 'settled_to_therapist') {
        settledPayoutInr += r.therapistNetInr;
      } else {
        pendingPayoutInr += r.therapistNetInr;
      }
    }
  }

  return {
    totalGrossInr,
    totalPlatformFeeInr,
    totalNetEarningsInr,
    inEscrowInr,
    pendingPayoutInr,
    settledPayoutInr,
    refundedInr,
    paidSessionsCount,
    freeDiscoveryCount,
    payments: rows.map((r) => toPaymentSummary(r)),
  };
}

export async function settleTherapistPayouts(therapistId: number): Promise<{
  settledCount: number;
  settledAmountInr: number;
  summary: TherapistEarningsSummary;
}> {
  const now = new Date();
  const updated = await db
    .update(therapistPayments)
    .set({
      payoutStatus: 'settled_to_therapist',
      settledAt: now,
      notes: 'Settled to practitioner payout bank/UPI account.',
    })
    .where(
      and(
        eq(therapistPayments.therapistId, therapistId),
        eq(therapistPayments.status, 'captured'),
        eq(therapistPayments.payoutStatus, 'pending_settlement')
      )
    )
    .returning();

  const settledAmountInr = updated.reduce((acc, r) => acc + r.therapistNetInr, 0);
  const summary = await getTherapistEarningsAndPayments(therapistId);

  return {
    settledCount: updated.length,
    settledAmountInr,
    summary,
  };
}

const VALID_TONE_SET = new Set<string>(COMMUNICATION_TONE_OPTIONS.map((t) => t.id));

function normalizeTone(raw?: string | null): CommunicationToneOption {
  if (raw && VALID_TONE_SET.has(raw)) {
    return raw as CommunicationToneOption;
  }
  return 'warm_validating';
}

function toClientAiCarePlan(
  row: typeof clientAiCarePlans.$inferSelect,
  therapistName: string,
  therapistQualification?: string
): ClientAiCarePlan {
  return {
    id: row.id,
    therapistId: row.therapistId,
    therapistName,
    ...(therapistQualification ? { therapistQualification } : {}),
    clientUserId: row.clientUserId ?? null,
    clientAlias: row.clientAlias,
    lastRoomCode: row.lastRoomCode ?? null,
    communicationTone: normalizeTone(row.communicationTone),
    keyThemesAndSolutions: row.keyThemesAndSolutions,
    copingExercises: Array.isArray(row.copingExercises) ? row.copingExercises : [],
    topicsToAvoid: row.topicsToAvoid,
    sessionGuidanceSummary: row.sessionGuidanceSummary,
    isActive: row.isActive,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTherapistClinicalCaseNote(
  row: typeof therapistClinicalNotes.$inferSelect
): TherapistClinicalCaseNote {
  return {
    id: row.id,
    therapistId: row.therapistId,
    clientUserId: row.clientUserId ?? null,
    clientAlias: row.clientAlias,
    lastRoomCode: row.lastRoomCode ?? null,
    presentingHistory: row.presentingHistory,
    triggersAndPatterns: row.triggersAndPatterns,
    progressNotes: row.progressNotes,
    nextSessionFocus: row.nextSessionFocus,
    safetyFlag: row.safetyFlag,
    safetyFlagNote: row.safetyFlagNote,
    confidentialityAttested: row.confidentialityAttested,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getTherapistClientsAndCarePlans(
  therapistId: number
): Promise<TherapistDeskClientSummary[]> {
  const [therapistRow] = await db
    .select({
      fullName: therapists.fullName,
      qualification: therapists.qualification,
    })
    .from(therapists)
    .where(eq(therapists.id, therapistId))
    .limit(1);

  const therapistName = therapistRow?.fullName ?? 'Your Therapist';
  const therapistQualification = therapistRow?.qualification;

  const [connections, plans, clinicalNotes, relationships] = await Promise.all([
    db
      .select()
      .from(therapistConnections)
      .where(eq(therapistConnections.therapistId, therapistId))
      .orderBy(desc(therapistConnections.startedAt))
      .limit(80),
    db
      .select()
      .from(clientAiCarePlans)
      .where(eq(clientAiCarePlans.therapistId, therapistId))
      .orderBy(desc(clientAiCarePlans.updatedAt)),
    db
      .select()
      .from(therapistClinicalNotes)
      .where(eq(therapistClinicalNotes.therapistId, therapistId))
      .orderBy(desc(therapistClinicalNotes.updatedAt)),
    db
      .select({
        rel: clientTherapistRelationships,
        displayName: users.displayName,
        email: users.email,
      })
      .from(clientTherapistRelationships)
      .innerJoin(users, eq(clientTherapistRelationships.clientUserId, users.id))
      .where(
        and(
          eq(clientTherapistRelationships.therapistId, therapistId),
          eq(clientTherapistRelationships.status, 'active')
        )
      ),
  ]);

  const planByUserId = new Map<number, ClientAiCarePlan>();
  const planByRoomCode = new Map<string, ClientAiCarePlan>();

  for (const p of plans) {
    const mapped = toClientAiCarePlan(p, therapistName, therapistQualification);
    if (p.clientUserId && !planByUserId.has(p.clientUserId)) {
      planByUserId.set(p.clientUserId, mapped);
    }
    if (p.lastRoomCode && !planByRoomCode.has(p.lastRoomCode)) {
      planByRoomCode.set(p.lastRoomCode, mapped);
    }
  }

  const noteByUserId = new Map<number, TherapistClinicalCaseNote>();
  const noteByRoomCode = new Map<string, TherapistClinicalCaseNote>();
  for (const n of clinicalNotes) {
    const mapped = toTherapistClinicalCaseNote(n);
    if (n.clientUserId && !noteByUserId.has(n.clientUserId)) {
      noteByUserId.set(n.clientUserId, mapped);
    }
    if (n.lastRoomCode && !noteByRoomCode.has(n.lastRoomCode)) {
      noteByRoomCode.set(n.lastRoomCode, mapped);
    }
  }

  const relByUserId = new Map<
    number,
    {
      rel: typeof clientTherapistRelationships.$inferSelect;
      displayName: string | null;
      email: string;
    }
  >();
  for (const entry of relationships) {
    relByUserId.set(entry.rel.clientUserId, entry);
  }

  const buildRecurringSummary = (
    rel?: typeof clientTherapistRelationships.$inferSelect
  ): string | null =>
    rel && rel.recurringDay && rel.recurringTime
      ? `${rel.recurringCadence === 'biweekly' ? 'Every 2nd' : 'Every'} ${rel.recurringDay} · ${rel.recurringTime} (${
          rel.preferredChannel === 'whatsapp_phone'
            ? 'WhatsApp/Phone'
            : rel.preferredChannel === 'voice'
              ? 'Voice'
              : 'Video'
        })`
      : null;

  const grouped = new Map<string, TherapistDeskClientSummary>();
  for (const conn of connections) {
    const clientKey = conn.clientUserId
      ? `user_${conn.clientUserId}`
      : `room_${conn.roomCode}`;

    const existing = grouped.get(clientKey);
    if (existing) {
      existing.sessionsCount += 1;
      continue;
    }

    const carePlan =
      (conn.clientUserId ? planByUserId.get(conn.clientUserId) : undefined) ??
      planByRoomCode.get(conn.roomCode) ??
      null;

    const clinicalNote =
      (conn.clientUserId ? noteByUserId.get(conn.clientUserId) : undefined) ??
      noteByRoomCode.get(conn.roomCode) ??
      null;

    const relEntry = conn.clientUserId ? relByUserId.get(conn.clientUserId) : undefined;
    const rel = relEntry?.rel;

    grouped.set(clientKey, {
      clientKey,
      clientUserId: conn.clientUserId ?? null,
      clientAlias: conn.clientAlias,
      lastRoomCode: conn.roomCode,
      lastCallMode: conn.callMode as TherapistCallMode,
      lastSessionStatus: conn.status as TherapistConnectionInfo['status'],
      lastSessionAt: conn.startedAt.toISOString(),
      sessionsCount: 1,
      hasSignedInAccount: Boolean(conn.clientUserId),
      carePlan,
      clinicalNote,
      recurringSummary: buildRecurringSummary(rel),
      recurringDay: rel?.recurringDay ?? null,
      recurringTime: rel?.recurringTime ?? null,
      recurringCadence:
        rel?.recurringCadence === 'biweekly' ? 'biweekly' : 'weekly',
      preferredChannel:
        rel?.preferredChannel === 'voice' || rel?.preferredChannel === 'whatsapp_phone'
          ? rel.preferredChannel
          : 'video',
      highLevelGoals: rel?.highLevelGoals ?? '',
      whatsappOrPhoneNote: rel?.whatsappOrPhoneNote ?? '',
      chemistryCallCompleted: Boolean(rel?.chemistryCallCompleted),
    });
  }

  for (const { rel, displayName, email } of relationships) {
    const clientKey = `user_${rel.clientUserId}`;
    if (grouped.has(clientKey)) continue;
    const fallbackAlias =
      displayName?.trim() || email.split('@')[0] || 'Client';
    grouped.set(clientKey, {
      clientKey,
      clientUserId: rel.clientUserId,
      clientAlias: fallbackAlias,
      lastRoomCode: rel.chemistryCallRoomCode || `rel_${rel.id}`,
      lastCallMode: rel.preferredChannel === 'voice' ? 'voice' : 'video',
      lastSessionStatus: 'ended',
      lastSessionAt: (rel.lastSessionAt ?? rel.updatedAt).toISOString(),
      sessionsCount: rel.sessionsCompletedTogether,
      hasSignedInAccount: true,
      carePlan: planByUserId.get(rel.clientUserId) ?? null,
      clinicalNote: noteByUserId.get(rel.clientUserId) ?? null,
      recurringSummary: buildRecurringSummary(rel),
      recurringDay: rel.recurringDay ?? null,
      recurringTime: rel.recurringTime ?? null,
      recurringCadence:
        rel.recurringCadence === 'biweekly' ? 'biweekly' : 'weekly',
      preferredChannel:
        rel.preferredChannel === 'voice' || rel.preferredChannel === 'whatsapp_phone'
          ? rel.preferredChannel
          : 'video',
      highLevelGoals: rel.highLevelGoals ?? '',
      whatsappOrPhoneNote: rel.whatsappOrPhoneNote ?? '',
      chemistryCallCompleted: Boolean(rel.chemistryCallCompleted),
    });
  }

  return Array.from(grouped.values()).slice(0, 30);
}

export async function upsertClientAiCarePlan(params: {
  therapistId: number;
  clientUserId: number | null;
  roomCode?: string | null;
  clientAlias?: string | null;
  communicationTone: CommunicationToneOption;
  keyThemesAndSolutions: string;
  copingExercises: string[];
  topicsToAvoid: string;
  sessionGuidanceSummary: string;
  isActive: boolean;
}): Promise<
  | { carePlan: ClientAiCarePlan }
  | { error: string; status: number }
> {
  const [therapistRow] = await db
    .select({
      id: therapists.id,
      fullName: therapists.fullName,
      qualification: therapists.qualification,
    })
    .from(therapists)
    .where(eq(therapists.id, params.therapistId))
    .limit(1);

  if (!therapistRow) {
    return { status: 404, error: 'Therapist profile not found.' };
  }

  // Enforce therapist-client connection ownership before reading/writing care plans
  const cleanRoomCode = params.roomCode?.trim() || null;
  let verifiedClientUserId: number | null = null;
  let resolvedAlias = params.clientAlias?.trim().slice(0, 60) || 'Client';
  let resolvedRoomCode: string | null = cleanRoomCode;

  if (params.clientUserId && Number.isInteger(params.clientUserId)) {
    const [conn] = await db
      .select()
      .from(therapistConnections)
      .where(
        and(
          eq(therapistConnections.therapistId, params.therapistId),
          eq(therapistConnections.clientUserId, params.clientUserId)
        )
      )
      .orderBy(desc(therapistConnections.startedAt))
      .limit(1);

    if (!conn) {
      return {
        status: 403,
        error: 'You can only configure AI care plans for clients who connected with you.',
      };
    }
    verifiedClientUserId = conn.clientUserId;
    resolvedAlias = params.clientAlias?.trim().slice(0, 60) || conn.clientAlias;
    resolvedRoomCode = cleanRoomCode ?? conn.roomCode;
  } else if (cleanRoomCode) {
    const [conn] = await db
      .select()
      .from(therapistConnections)
      .where(
        and(
          eq(therapistConnections.therapistId, params.therapistId),
          eq(therapistConnections.roomCode, cleanRoomCode)
        )
      )
      .limit(1);

    if (!conn) {
      return {
        status: 403,
        error: 'Session room not found for your therapist account.',
      };
    }
    verifiedClientUserId = conn.clientUserId ?? null;
    resolvedAlias = params.clientAlias?.trim().slice(0, 60) || conn.clientAlias;
    resolvedRoomCode = conn.roomCode;
  } else {
    return {
      status: 400,
      error: 'A matched client or session room is required to save an AI care plan.',
    };
  }

  const cleanTone = normalizeTone(params.communicationTone);
  const cleanThemes = params.keyThemesAndSolutions.trim().slice(0, 1200);
  const cleanExercises = params.copingExercises
    .map((e) => e.trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 8);
  const cleanAvoid = params.topicsToAvoid.trim().slice(0, 600);
  const cleanSummary = params.sessionGuidanceSummary.trim().slice(0, 800);

  const existingRows = verifiedClientUserId
    ? await db
        .select()
        .from(clientAiCarePlans)
        .where(
          and(
            eq(clientAiCarePlans.therapistId, params.therapistId),
            eq(clientAiCarePlans.clientUserId, verifiedClientUserId)
          )
        )
        .limit(1)
    : resolvedRoomCode
      ? await db
          .select()
          .from(clientAiCarePlans)
          .where(
            and(
              eq(clientAiCarePlans.therapistId, params.therapistId),
              eq(clientAiCarePlans.lastRoomCode, resolvedRoomCode)
            )
          )
          .limit(1)
      : [];

  const now = new Date();
  const existing = existingRows[0];

  if (existing) {
    const [updated] = await db
      .update(clientAiCarePlans)
      .set({
        clientUserId: verifiedClientUserId ?? existing.clientUserId,
        clientAlias: resolvedAlias,
        lastRoomCode: resolvedRoomCode ?? existing.lastRoomCode,
        communicationTone: cleanTone,
        keyThemesAndSolutions: cleanThemes,
        copingExercises: cleanExercises,
        topicsToAvoid: cleanAvoid,
        sessionGuidanceSummary: cleanSummary,
        isActive: params.isActive,
        updatedAt: now,
      })
      .where(eq(clientAiCarePlans.id, existing.id))
      .returning();

    return {
      carePlan: toClientAiCarePlan(
        updated,
        therapistRow.fullName,
        therapistRow.qualification
      ),
    };
  }

  const [created] = await db
    .insert(clientAiCarePlans)
    .values({
      therapistId: params.therapistId,
      clientUserId: verifiedClientUserId,
      clientAlias: resolvedAlias,
      lastRoomCode: resolvedRoomCode,
      communicationTone: cleanTone,
      keyThemesAndSolutions: cleanThemes,
      copingExercises: cleanExercises,
      topicsToAvoid: cleanAvoid,
      sessionGuidanceSummary: cleanSummary,
      isActive: params.isActive,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return {
    carePlan: toClientAiCarePlan(
      created,
      therapistRow.fullName,
      therapistRow.qualification
    ),
  };
}

export async function getActiveCarePlansForClientUser(
  clientUserId: number
): Promise<ClientAiCarePlan[]> {
  const rows = await db
    .select({
      plan: clientAiCarePlans,
      therapistName: therapists.fullName,
      therapistQualification: therapists.qualification,
    })
    .from(clientAiCarePlans)
    .innerJoin(therapists, eq(clientAiCarePlans.therapistId, therapists.id))
    .where(
      and(
        eq(clientAiCarePlans.clientUserId, clientUserId),
        eq(clientAiCarePlans.isActive, true)
      )
    )
    .orderBy(desc(clientAiCarePlans.updatedAt))
    .limit(3);

  return rows.map((r) =>
    toClientAiCarePlan(r.plan, r.therapistName, r.therapistQualification)
  );
}

async function mapRelationshipRow(
  row: typeof clientTherapistRelationships.$inferSelect
): Promise<ClientTherapistRelationship | null> {
  const therapist = await getPublicTherapistById(row.therapistId);
  if (!therapist) return null;

  return {
    id: row.id,
    therapist,
    status: row.status === 'switched' ? 'switched' : 'active',
    chemistryCallCompleted: row.chemistryCallCompleted,
    chemistryCallRoomCode: row.chemistryCallRoomCode ?? null,
    highLevelGoals: row.highLevelGoals,
    recurringDay: row.recurringDay ?? null,
    recurringTime: row.recurringTime ?? null,
    recurringCadence:
      row.recurringCadence === 'biweekly' ? 'biweekly' : 'weekly',
    preferredChannel:
      row.preferredChannel === 'voice' || row.preferredChannel === 'whatsapp_phone'
        ? row.preferredChannel
        : 'video',
    whatsappOrPhoneNote: row.whatsappOrPhoneNote,
    sessionsCompletedTogether: row.sessionsCompletedTogether,
    lastSessionAt: row.lastSessionAt ? row.lastSessionAt.toISOString() : null,
    switchedReason: row.switchedReason ?? null,
    switchedAt: row.switchedAt ? row.switchedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getActiveClientTherapistRelationship(
  clientUserId: number
): Promise<ClientTherapistRelationship | null> {
  const [row] = await db
    .select()
    .from(clientTherapistRelationships)
    .where(
      and(
        eq(clientTherapistRelationships.clientUserId, clientUserId),
        eq(clientTherapistRelationships.status, 'active')
      )
    )
    .orderBy(desc(clientTherapistRelationships.updatedAt))
    .limit(1);

  if (!row) return null;
  return mapRelationshipRow(row);
}

export async function selectOrLockPrimaryTherapist(params: {
  clientUserId: number;
  therapistId: number;
  highLevelGoals?: string;
  recurringDay?: string | null;
  recurringTime?: string | null;
  recurringCadence?: RecurringCadence;
  preferredChannel?: RecurringChannel;
  whatsappOrPhoneNote?: string;
  chemistryCallCompleted?: boolean;
}): Promise<
  | { relationship: ClientTherapistRelationship }
  | { error: string; status: number }
> {
  const therapist = await getPublicTherapistById(params.therapistId);
  if (!therapist) {
    return { status: 404, error: 'Certified therapist not found.' };
  }

  const validDays = new Set<string>(RECURRING_DAYS_OF_WEEK);
  const cleanDay =
    typeof params.recurringDay === 'string' && validDays.has(params.recurringDay)
      ? params.recurringDay
      : undefined;
  const cleanTime =
    typeof params.recurringTime === 'string' && params.recurringTime.trim()
      ? params.recurringTime.trim().slice(0, 40)
      : undefined;
  const cleanGoals =
    typeof params.highLevelGoals === 'string'
      ? params.highLevelGoals.trim().slice(0, 600)
      : undefined;
  const cleanContact =
    typeof params.whatsappOrPhoneNote === 'string'
      ? params.whatsappOrPhoneNote.trim().slice(0, 160)
      : undefined;
  const cleanCadence: RecurringCadence | undefined =
    params.recurringCadence === 'biweekly' || params.recurringCadence === 'weekly'
      ? params.recurringCadence
      : undefined;
  const cleanChannel: RecurringChannel | undefined =
    params.preferredChannel === 'voice' ||
    params.preferredChannel === 'whatsapp_phone' ||
    params.preferredChannel === 'video'
      ? params.preferredChannel
      : undefined;

  const [existingActive] = await db
    .select()
    .from(clientTherapistRelationships)
    .where(
      and(
        eq(clientTherapistRelationships.clientUserId, params.clientUserId),
        eq(clientTherapistRelationships.status, 'active')
      )
    )
    .orderBy(desc(clientTherapistRelationships.updatedAt))
    .limit(1);

  if (existingActive && existingActive.therapistId !== params.therapistId) {
    return {
      status: 409,
      error:
        'You already have a primary therapist selected. Switching is optional and never automatic—please use "Switch Therapist" if you want to choose someone new.',
    };
  }

  const now = new Date();
  if (existingActive) {
    const [updated] = await db
      .update(clientTherapistRelationships)
      .set({
        ...(cleanGoals !== undefined ? { highLevelGoals: cleanGoals } : {}),
        ...(params.recurringDay === null
          ? { recurringDay: null }
          : cleanDay
            ? { recurringDay: cleanDay }
            : {}),
        ...(params.recurringTime === null
          ? { recurringTime: null }
          : cleanTime
            ? { recurringTime: cleanTime }
            : {}),
        ...(cleanCadence ? { recurringCadence: cleanCadence } : {}),
        ...(cleanChannel ? { preferredChannel: cleanChannel } : {}),
        ...(cleanContact !== undefined
          ? { whatsappOrPhoneNote: cleanContact }
          : {}),
        ...(typeof params.chemistryCallCompleted === 'boolean'
          ? {
              chemistryCallCompleted:
                existingActive.chemistryCallCompleted || params.chemistryCallCompleted,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(clientTherapistRelationships.id, existingActive.id))
      .returning();

    const mapped = await mapRelationshipRow(updated);
    if (!mapped) {
      return { status: 404, error: 'Therapist not found.' };
    }
    return { relationship: mapped };
  }

  const [created] = await db
    .insert(clientTherapistRelationships)
    .values({
      clientUserId: params.clientUserId,
      therapistId: params.therapistId,
      status: 'active',
      chemistryCallCompleted: Boolean(params.chemistryCallCompleted),
      highLevelGoals: cleanGoals ?? '',
      recurringDay: cleanDay ?? 'Tuesday',
      recurringTime: cleanTime ?? '5:00 PM',
      recurringCadence: cleanCadence ?? 'weekly',
      preferredChannel: cleanChannel ?? 'video',
      whatsappOrPhoneNote: cleanContact ?? '',
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const mapped = await mapRelationshipRow(created);
  if (!mapped) {
    return { status: 404, error: 'Therapist not found.' };
  }
  return { relationship: mapped };
}

export async function switchPrimaryTherapist(params: {
  clientUserId: number;
  reason?: string | null;
}): Promise<{ switched: boolean }> {
  const now = new Date();
  const reasonClean =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 400)
      : 'Client chose to switch therapists.';

  const updated = await db
    .update(clientTherapistRelationships)
    .set({
      status: 'switched',
      switchedReason: reasonClean,
      switchedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(clientTherapistRelationships.clientUserId, params.clientUserId),
        eq(clientTherapistRelationships.status, 'active')
      )
    )
    .returning({ id: clientTherapistRelationships.id });

  return { switched: updated.length > 0 };
}

export async function getTherapistClinicalNotesForDesk(
  therapistId: number
): Promise<TherapistClinicalCaseNote[]> {
  const rows = await db
    .select()
    .from(therapistClinicalNotes)
    .where(eq(therapistClinicalNotes.therapistId, therapistId))
    .orderBy(desc(therapistClinicalNotes.updatedAt))
    .limit(50);

  return rows.map(toTherapistClinicalCaseNote);
}

export async function upsertTherapistClinicalNote(params: {
  therapistId: number;
  clientUserId: number | null;
  roomCode?: string | null;
  clientAlias?: string | null;
  presentingHistory: string;
  triggersAndPatterns: string;
  progressNotes: string;
  nextSessionFocus: string;
  safetyFlag: boolean;
  safetyFlagNote: string;
  confidentialityAttested: boolean;
}): Promise<
  | { clinicalNote: TherapistClinicalCaseNote }
  | { error: string; status: number }
> {
  const cleanRoomCode = params.roomCode?.trim() || null;
  let verifiedClientUserId: number | null = null;
  let resolvedAlias = params.clientAlias?.trim().slice(0, 60) || 'Client';
  let resolvedRoomCode: string | null = cleanRoomCode;

  if (params.clientUserId && Number.isInteger(params.clientUserId)) {
    const [conn] = await db
      .select()
      .from(therapistConnections)
      .where(
        and(
          eq(therapistConnections.therapistId, params.therapistId),
          eq(therapistConnections.clientUserId, params.clientUserId)
        )
      )
      .orderBy(desc(therapistConnections.startedAt))
      .limit(1);

    const [rel] = !conn
      ? await db
          .select()
          .from(clientTherapistRelationships)
          .where(
            and(
              eq(clientTherapistRelationships.therapistId, params.therapistId),
              eq(clientTherapistRelationships.clientUserId, params.clientUserId)
            )
          )
          .limit(1)
      : [undefined];

    if (!conn && !rel) {
      return {
        status: 403,
        error:
          'Confidential clinical notes can only be recorded for clients matched with your practice.',
      };
    }

    verifiedClientUserId = params.clientUserId;
    resolvedAlias =
      params.clientAlias?.trim().slice(0, 60) || conn?.clientAlias || 'Client';
    resolvedRoomCode = cleanRoomCode ?? conn?.roomCode ?? null;
  } else if (cleanRoomCode) {
    const [conn] = await db
      .select()
      .from(therapistConnections)
      .where(
        and(
          eq(therapistConnections.therapistId, params.therapistId),
          eq(therapistConnections.roomCode, cleanRoomCode)
        )
      )
      .limit(1);

    if (!conn) {
      return {
        status: 403,
        error: 'Session room not found for your therapist account.',
      };
    }
    verifiedClientUserId = conn.clientUserId ?? null;
    resolvedAlias = params.clientAlias?.trim().slice(0, 60) || conn.clientAlias;
    resolvedRoomCode = conn.roomCode;
  } else {
    return {
      status: 400,
      error:
        'A matched client or session room is required to save confidential case notes.',
    };
  }

  const cleanHistory = params.presentingHistory.trim().slice(0, 2000);
  const cleanTriggers = params.triggersAndPatterns.trim().slice(0, 1500);
  const cleanProgress = params.progressNotes.trim().slice(0, 2000);
  const cleanNextFocus = params.nextSessionFocus.trim().slice(0, 1000);
  const cleanSafetyNote = params.safetyFlag
    ? params.safetyFlagNote.trim().slice(0, 800)
    : '';

  const existingRows = verifiedClientUserId
    ? await db
        .select()
        .from(therapistClinicalNotes)
        .where(
          and(
            eq(therapistClinicalNotes.therapistId, params.therapistId),
            eq(therapistClinicalNotes.clientUserId, verifiedClientUserId)
          )
        )
        .limit(1)
    : resolvedRoomCode
      ? await db
          .select()
          .from(therapistClinicalNotes)
          .where(
            and(
              eq(therapistClinicalNotes.therapistId, params.therapistId),
              eq(therapistClinicalNotes.lastRoomCode, resolvedRoomCode)
            )
          )
          .limit(1)
      : [];

  const now = new Date();
  const existing = existingRows[0];

  if (existing) {
    const [updated] = await db
      .update(therapistClinicalNotes)
      .set({
        clientUserId: verifiedClientUserId ?? existing.clientUserId,
        clientAlias: resolvedAlias,
        lastRoomCode: resolvedRoomCode ?? existing.lastRoomCode,
        presentingHistory: cleanHistory,
        triggersAndPatterns: cleanTriggers,
        progressNotes: cleanProgress,
        nextSessionFocus: cleanNextFocus,
        safetyFlag: Boolean(params.safetyFlag),
        safetyFlagNote: cleanSafetyNote,
        confidentialityAttested: params.confidentialityAttested !== false,
        updatedAt: now,
      })
      .where(eq(therapistClinicalNotes.id, existing.id))
      .returning();

    return { clinicalNote: toTherapistClinicalCaseNote(updated) };
  }

  const [created] = await db
    .insert(therapistClinicalNotes)
    .values({
      therapistId: params.therapistId,
      clientUserId: verifiedClientUserId,
      clientAlias: resolvedAlias,
      lastRoomCode: resolvedRoomCode,
      presentingHistory: cleanHistory,
      triggersAndPatterns: cleanTriggers,
      progressNotes: cleanProgress,
      nextSessionFocus: cleanNextFocus,
      safetyFlag: Boolean(params.safetyFlag),
      safetyFlagNote: cleanSafetyNote,
      confidentialityAttested: params.confidentialityAttested !== false,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { clinicalNote: toTherapistClinicalCaseNote(created) };
}

export async function upsertTherapistClientAppointment(params: {
  therapistId: number;
  clientUserId: number;
  recurringDay: string;
  recurringTime: string;
  recurringCadence: RecurringCadence;
  preferredChannel: RecurringChannel;
  highLevelGoals?: string;
  whatsappOrPhoneNote?: string;
  chemistryCallCompleted?: boolean;
}): Promise<
  | {
      appointment: {
        clientUserId: number;
        recurringDay: string;
        recurringTime: string;
        recurringCadence: RecurringCadence;
        preferredChannel: RecurringChannel;
        recurringSummary: string;
        highLevelGoals: string;
        whatsappOrPhoneNote: string;
        chemistryCallCompleted: boolean;
      };
    }
  | { error: string; status: number }
> {
  const validDays = new Set<string>(RECURRING_DAYS_OF_WEEK);
  const cleanDay = validDays.has(params.recurringDay) ? params.recurringDay : '';
  const cleanTime = params.recurringTime.trim().slice(0, 40);
  if (!cleanDay || !cleanTime) {
    return {
      status: 400,
      error: 'Please choose both an appointment day and time slot.',
    };
  }

  const [existingActive] = await db
    .select()
    .from(clientTherapistRelationships)
    .where(
      and(
        eq(clientTherapistRelationships.clientUserId, params.clientUserId),
        eq(clientTherapistRelationships.status, 'active')
      )
    )
    .orderBy(desc(clientTherapistRelationships.updatedAt))
    .limit(1);

  if (existingActive && existingActive.therapistId !== params.therapistId) {
    return {
      status: 409,
      error:
        'This client currently keeps a different primary therapist. Switching is optional and must be confirmed by the client.',
    };
  }

  if (!existingActive) {
    const [conn] = await db
      .select({ id: therapistConnections.id })
      .from(therapistConnections)
      .where(
        and(
          eq(therapistConnections.therapistId, params.therapistId),
          eq(therapistConnections.clientUserId, params.clientUserId)
        )
      )
      .limit(1);

    if (!conn) {
      return {
        status: 403,
        error:
          'You can only schedule recurring appointments with clients matched with your practice.',
      };
    }
  }

  const cleanCadence: RecurringCadence =
    params.recurringCadence === 'biweekly' ? 'biweekly' : 'weekly';
  const cleanChannel: RecurringChannel =
    params.preferredChannel === 'voice' ||
    params.preferredChannel === 'whatsapp_phone'
      ? params.preferredChannel
      : 'video';
  const cleanGoals =
    typeof params.highLevelGoals === 'string'
      ? params.highLevelGoals.trim().slice(0, 600)
      : undefined;
  const cleanNote =
    typeof params.whatsappOrPhoneNote === 'string'
      ? params.whatsappOrPhoneNote.trim().slice(0, 160)
      : undefined;

  const now = new Date();
  let savedRow: typeof clientTherapistRelationships.$inferSelect;

  if (existingActive) {
    const [updated] = await db
      .update(clientTherapistRelationships)
      .set({
        recurringDay: cleanDay,
        recurringTime: cleanTime,
        recurringCadence: cleanCadence,
        preferredChannel: cleanChannel,
        ...(cleanGoals !== undefined ? { highLevelGoals: cleanGoals } : {}),
        ...(cleanNote !== undefined ? { whatsappOrPhoneNote: cleanNote } : {}),
        ...(typeof params.chemistryCallCompleted === 'boolean'
          ? {
              chemistryCallCompleted:
                existingActive.chemistryCallCompleted ||
                params.chemistryCallCompleted,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(clientTherapistRelationships.id, existingActive.id))
      .returning();
    savedRow = updated;
  } else {
    const [created] = await db
      .insert(clientTherapistRelationships)
      .values({
        clientUserId: params.clientUserId,
        therapistId: params.therapistId,
        status: 'active',
        chemistryCallCompleted: Boolean(params.chemistryCallCompleted),
        highLevelGoals: cleanGoals ?? '',
        recurringDay: cleanDay,
        recurringTime: cleanTime,
        recurringCadence: cleanCadence,
        preferredChannel: cleanChannel,
        whatsappOrPhoneNote: cleanNote ?? '',
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    savedRow = created;
  }

  const channelLabel =
    cleanChannel === 'whatsapp_phone'
      ? 'WhatsApp/Phone'
      : cleanChannel === 'voice'
        ? 'Voice'
        : 'Video';

  return {
    appointment: {
      clientUserId: savedRow.clientUserId,
      recurringDay: savedRow.recurringDay ?? cleanDay,
      recurringTime: savedRow.recurringTime ?? cleanTime,
      recurringCadence:
        savedRow.recurringCadence === 'biweekly' ? 'biweekly' : 'weekly',
      preferredChannel: cleanChannel,
      recurringSummary: `${cleanCadence === 'biweekly' ? 'Every 2nd' : 'Every'} ${cleanDay} · ${cleanTime} (${channelLabel})`,
      highLevelGoals: savedRow.highLevelGoals,
      whatsappOrPhoneNote: savedRow.whatsappOrPhoneNote,
      chemistryCallCompleted: savedRow.chemistryCallCompleted,
    },
  };
}



