import crypto from 'crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { therapistConnections, therapistReviews, therapists, therapySessions } from './schema.ts';
import {
  PRACTICE_TYPE_LABELS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  type CredentialStatus,
  type PracticeType,
  type SharedReflectionItem,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistProfilePublic,
  type TherapistReview,
  type TherapistSelfProfile,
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
    languages: Array.isArray(row.languages) ? row.languages : [],
    region: row.region,
    bio: row.bio,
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
  languages: string[];
  region: string;
  bio: string;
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
        languages: params.languages,
        region: params.region,
        bio: params.bio,
        sessionFeeInr: params.sessionFeeInr,
        offersDiscoveryCall: params.offersDiscoveryCall,
        credentialStatus: evaluation.status,
        verificationNotes: evaluation.summaryNote,
        termsAccepted: params.termsAccepted,
        termsAcceptedAt: params.termsAccepted ? now : null,
        isAvailableNow: evaluation.certified ? params.isAvailableNow : false,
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
      languages: params.languages,
      region: params.region,
      bio: params.bio,
      sessionFeeInr: params.sessionFeeInr,
      offersDiscoveryCall: params.offersDiscoveryCall,
      credentialStatus: evaluation.status,
      verificationNotes: evaluation.summaryNote,
      termsAccepted: params.termsAccepted,
      termsAcceptedAt: params.termsAccepted ? now : null,
      isAvailableNow: evaluation.certified ? params.isAvailableNow : false,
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

  const [updated] = await db
    .update(therapists)
    .set({
      isAvailableNow:
        typeof params.isAvailableNow === 'boolean'
          ? isCertified && params.isAvailableNow
          : existing.isAvailableNow,
      supportsVideo:
        typeof params.supportsVideo === 'boolean'
          ? params.supportsVideo
          : existing.supportsVideo,
      supportsVoice:
        typeof params.supportsVoice === 'boolean'
          ? params.supportsVoice
          : existing.supportsVoice,
      updatedAt: new Date(),
    })
    .where(eq(therapists.id, params.therapistId))
    .returning();

  return updated ? toSelfTherapist(updated) : null;
}

export async function getRecommendedTherapists(params: {
  preScreening?: PreScreeningProfile | null;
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

  const filtered = rows.filter((row) => {
    if (params.availableOnly && !row.isAvailableNow) return false;
    if (params.callMode === 'video' && !row.supportsVideo) return false;
    if (params.callMode === 'voice' && !row.supportsVoice) return false;
    if (params.language && params.language.trim()) {
      const lang = params.language.trim().toLowerCase();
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

  const reasonQuery = params.preScreening?.primaryReason?.toLowerCase() ?? '';
  const detailQuery = params.preScreening?.reasonDetails?.toLowerCase() ?? '';
  const userRegion = params.preScreening?.region?.toLowerCase() ?? '';

  const ratingMap = await getRatingStatsMap(filtered.map((r) => r.id));

  const scored = filtered.map((row) => {
    let score = 0;
    const reasons: string[] = [];

    if (row.isAvailableNow) {
      score += 50;
      reasons.push('Available right now');
    }

    if (row.credentialStatus === 'test_sandbox') {
      score += 10;
      reasons.push('[Test Mode] Temporary Experiment Sandbox');
    } else if (row.credentialStatus === 'verified_licensed') {
      score += 25;
      reasons.push(
        `${PRACTICE_TYPE_LABELS[row.practiceType as PracticeType] || 'Licensed'} · ${row.licenseBody}`
      );
    } else {
      score += 15;
      reasons.push('Verified Counselor & Supervised Practice');
    }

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
      score += 30;
      reasons.push(`Focus match: ${matchedSpec}`);
    }

    if (userRegion && row.region.toLowerCase().includes(userRegion.split(' ')[0])) {
      score += 10;
    }

    if (row.offersDiscoveryCall) {
      score += 8;
    }

    const stats = ratingMap.get(row.id) ?? { averageRating: null, reviewCount: 0 };
    if (stats.averageRating !== null && stats.reviewCount > 0) {
      score += Math.round(stats.averageRating * 3);
    }

    score += Math.min(15, row.yearsExperience * 2);

    return {
      profile: toPublicTherapist(row, {
        matchScore: score,
        matchReasons: reasons,
        averageRating: stats.averageRating,
        reviewCount: stats.reviewCount,
      }),
      score,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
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

  const snapshot: SharedReflectionSnapshot = {
    sharedAt: new Date().toISOString(),
    clientAlias: params.clientAlias,
    mindsetLabel: params.preScreening?.mindsetLabel,
    primaryReason: params.preScreening?.primaryReason,
    reasonDetails: params.preScreening?.reasonDetails || undefined,
    supportPreference: params.preScreening?.supportPreference,
    reflections,
  };

  const roomCode = `smr_${crypto.randomUUID().replace(/-/g, '')}`;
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
    callMode: inserted.callMode as TherapistCallMode,
    status: inserted.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: inserted.clientReflectionConsent,
    sharedMemorySnapshot: inserted.sharedMemorySnapshot,
    startedAt: inserted.startedAt.toISOString(),
  };
}

export async function getIncomingConnectionsForTherapist(
  therapistId: number
): Promise<TherapistConnectionInfo[]> {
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

  return rows.map(({ conn, ...t }) => ({
    id: conn.id,
    roomCode: conn.roomCode,
    therapistId: conn.therapistId,
    therapistName: t.therapistName,
    therapistQualification: t.therapistQualification,
    therapistLicense: `${t.therapistLicenseBody} · ${t.therapistLicenseNumber}`,
    clientAlias: conn.clientAlias,
    callMode: conn.callMode as TherapistCallMode,
    status: conn.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: conn.clientReflectionConsent,
    sharedMemorySnapshot: conn.sharedMemorySnapshot,
    startedAt: conn.startedAt.toISOString(),
  }));
}

export async function getConnectionByRoomCode(
  roomCode: string
): Promise<TherapistConnectionInfo | null> {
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
  return {
    id: conn.id,
    roomCode: conn.roomCode,
    therapistId: conn.therapistId,
    therapistName: t.therapistName,
    therapistQualification: t.therapistQualification,
    therapistLicense: `${t.therapistLicenseBody} · ${t.therapistLicenseNumber}`,
    clientAlias: conn.clientAlias,
    callMode: conn.callMode as TherapistCallMode,
    status: conn.status as TherapistConnectionInfo['status'],
    clientReflectionConsent: conn.clientReflectionConsent,
    sharedMemorySnapshot: conn.sharedMemorySnapshot,
    startedAt: conn.startedAt.toISOString(),
  };
}

export async function markConnectionActive(roomCode: string) {
  await db
    .update(therapistConnections)
    .set({ status: 'active' })
    .where(
      and(
        eq(therapistConnections.roomCode, roomCode),
        eq(therapistConnections.status, 'waiting')
      )
    );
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

  return true;
}

export async function upsertSandboxTestTherapist(params?: {
  fullName?: string;
  supportsVideo?: boolean;
  supportsVoice?: boolean;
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
    const [updated] = await db
      .update(therapists)
      .set({
        fullName: requestedName ? cleanName : existing.fullName,
        accessTokenHash: tokenHash,
        credentialStatus: 'test_sandbox',
        verificationNotes:
          'Temporary Test/Sandbox profile for two-tester experiment mode (ALLOW_TEST_THERAPIST_MODE).',
        isAvailableNow: true,
        supportsVideo: params?.supportsVideo ?? true,
        supportsVoice: params?.supportsVoice ?? true,
        updatedAt: now,
      })
      .where(eq(therapists.id, existing.id))
      .returning();

    return {
      therapist: toSelfTherapist(updated),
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
      sessionFeeInr: 0,
      offersDiscoveryCall: true,
      credentialStatus: 'test_sandbox',
      verificationNotes:
        'Temporary Test/Sandbox profile for two-tester experiment mode (ALLOW_TEST_THERAPIST_MODE).',
      termsAccepted: true,
      termsAcceptedAt: now,
      isAvailableNow: true,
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
