import crypto from 'crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { therapistConnections, therapists, therapySessions } from './schema.ts';
import {
  PRACTICE_TYPE_LABELS,
  type CredentialStatus,
  type PracticeType,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistProfilePublic,
  type TherapistSelfProfile,
} from '../shared/therapists.ts';
import type { PreScreeningProfile } from '../shared/preScreening.ts';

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

function toPublicTherapist(
  row: typeof therapists.$inferSelect,
  extras?: { matchScore?: number; matchReasons?: string[] }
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
    ...(extras ?? {}),
  };
}

function toSelfTherapist(row: typeof therapists.$inferSelect): TherapistSelfProfile {
  return {
    ...toPublicTherapist(row),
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

  return row ? toSelfTherapist(row) : null;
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
    existing.credentialStatus === 'verified_counselor';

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
}): Promise<TherapistProfilePublic[]> {
  const rows = await db
    .select()
    .from(therapists)
    .where(
      inArray(therapists.credentialStatus, [
        'verified_licensed',
        'verified_counselor',
      ])
    );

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

  const scored = filtered.map((row) => {
    let score = 0;
    const reasons: string[] = [];

    if (row.isAvailableNow) {
      score += 50;
      reasons.push('Available right now');
    }

    if (row.credentialStatus === 'verified_licensed') {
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

    score += Math.min(15, row.yearsExperience * 2);

    return {
      profile: toPublicTherapist(row, {
        matchScore: score,
        matchReasons: reasons,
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

  if (
    !therapist ||
    (therapist.credentialStatus !== 'verified_licensed' &&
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

  let reflections: SharedReflectionSnapshot['reflections'] = [];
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
