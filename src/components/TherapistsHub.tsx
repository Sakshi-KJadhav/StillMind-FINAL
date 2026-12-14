import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FlaskConical,
  Lock,
  Phone,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Star,
  Stethoscope,
  Undo2,
  UserCheck,
  Video,
} from 'lucide-react';
import type { AppAuthUser } from '../context/AuthContext';
import type { PreScreeningProfile } from '../shared/preScreening';
import {
  describeRecommendedTherapistFit,
  PRACTICE_TYPE_LABELS,
  RECURRING_DAYS_OF_WEEK,
  RECURRING_TIME_SLOTS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  THERAPY_APPROACH_OPTIONS,
  type ClientTherapistRelationship,
  type MatchSortBy,
  type RecurringCadence,
  type RecurringChannel,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistMatchScreening as TherapistMatchScreeningType,
  type TherapistPaymentSummary,
  type TherapistProfilePublic,
} from '../shared/therapists';
import { TherapistCallRoom } from './TherapistCallRoom';
import { TherapistCheckoutModal } from './TherapistCheckoutModal';
import { TherapistMatchScreening } from './TherapistMatchScreening';
import { TherapistReviewModal } from './TherapistReviewModal';

const TEST_MODE_STORAGE_KEY = 'stillmind_test_therapist_mode_v1';
const ACTIVE_CLIENT_CALL_STORAGE_KEY = 'stillmind_active_client_call_v1';
const ROOM_PAYMENT_GRANTS_KEY = 'stillmind_payment_room_grants_v1';
const MATCH_SCREENING_KEY_PREFIX = 'stillmind_match_screening_v1:';

function loadMatchScreening(uid?: string | null): TherapistMatchScreeningType | null {
  try {
    const raw = window.localStorage.getItem(
      `${MATCH_SCREENING_KEY_PREFIX}${uid || 'guest'}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TherapistMatchScreeningType;
    return parsed && parsed.primaryConcern ? parsed : null;
  } catch {
    return null;
  }
}

function saveMatchScreening(
  uid: string | null | undefined,
  screening: TherapistMatchScreeningType | null
): void {
  try {
    const key = `${MATCH_SCREENING_KEY_PREFIX}${uid || 'guest'}`;
    if (!screening) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(screening));
  } catch {
    // Ignore storage restriction
  }
}

interface RoomPaymentGrant {
  roomCode: string;
  clientRoomToken: string;
}

function loadRoomPaymentGrants(): RoomPaymentGrant[] {
  try {
    const raw = window.localStorage.getItem(ROOM_PAYMENT_GRANTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (g): g is RoomPaymentGrant =>
            Boolean(g?.roomCode && g?.clientRoomToken)
        )
      : [];
  } catch {
    return [];
  }
}

function saveRoomPaymentGrant(roomCode: string, clientRoomToken: string): void {
  try {
    const existing = loadRoomPaymentGrants().filter(
      (g) => g.roomCode !== roomCode
    );
    const next = [{ roomCode, clientRoomToken }, ...existing].slice(0, 20);
    window.localStorage.setItem(ROOM_PAYMENT_GRANTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage restriction
  }
}

interface StoredClientCall {
  connection: TherapistConnectionInfo;
  clientRoomToken?: string | null;
  demoMode?: boolean;
}

function loadStoredClientCall(): StoredClientCall | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_CLIENT_CALL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredClientCall;
    if (!parsed?.connection?.roomCode || parsed.demoMode) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveStoredClientCall(call: StoredClientCall | null): void {
  try {
    if (!call || call.demoMode) {
      window.sessionStorage.removeItem(ACTIVE_CLIENT_CALL_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      ACTIVE_CLIENT_CALL_STORAGE_KEY,
      JSON.stringify({
        connection: call.connection,
        clientRoomToken: call.clientRoomToken ?? null,
      })
    );
  } catch {
    // Ignore storage restriction
  }
}

function loadStoredTestMode(): boolean {
  try {
    return window.localStorage.getItem(TEST_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface TherapistsHubProps {
  user: AppAuthUser | null;
  preScreening: PreScreeningProfile | null;
  getIdToken: () => Promise<string | null>;
  onAcceptReflectionConsent: (accepted: boolean) => Promise<void>;
  onSaveTherapistToken?: (token: string) => void;
  onOpenTherapistDesk?: () => void;
}

const SAMPLE_DEMO_REFLECTIONS: SharedReflectionSnapshot['reflections'] = [
  {
    id: 1,
    startedAt: new Date(Date.now() - 86400000).toISOString(),
    moodScore: 6,
    moodLabel: 'Settling after late-night overthinking',
    summary:
      'Talked through work deadline pressure and how trying to solve tomorrow tonight kept making sleep harder.',
    takeaways: [
      'Separate urgent today tasks from next-week worries before bed',
      'Notice physical jaw tension as an early pause cue',
      'Bring boundaries around evening messages into therapy',
    ],
  },
  {
    id: 2,
    startedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    moodScore: 5,
    moodLabel: 'Quiet reflection · Feeling stretched thin',
    summary:
      'Explored feeling responsible for everyone else’s expectations and wanting space to breathe without guilt.',
    takeaways: [
      'Naming guilt out loud reduced the urgency immediately',
      'Short morning walk helped restore focus',
    ],
  },
];

export function TherapistsHub({
  user,
  preScreening,
  getIdToken,
  onAcceptReflectionConsent,
  onSaveTherapistToken,
  onOpenTherapistDesk,
}: TherapistsHubProps) {
  const [recommended, setRecommended] = useState<TherapistProfilePublic[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [matchScreening, setMatchScreening] =
    useState<TherapistMatchScreeningType | null>(() =>
      loadMatchScreening(user?.uid)
    );
  const [screeningSkipped, setScreeningSkipped] = useState(false);
  const [editingScreening, setEditingScreening] = useState(false);
  const [sortBy, setSortBy] = useState<MatchSortBy>('best_match');
  const [maxBudgetFilter, setMaxBudgetFilter] = useState<number | null>(() => {
    const loaded = loadMatchScreening(user?.uid);
    return loaded ? describeRecommendedTherapistFit(loaded).maxBudgetInr : null;
  });
  const [availableOnly, setAvailableOnly] = useState(false);
  const [callModeFilter, setCallModeFilter] = useState<'all' | TherapistCallMode>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('');
  const [specFilter, setSpecFilter] = useState<string>('');
  const [allowTestTherapistMode, setAllowTestTherapistMode] = useState(false);
  const [testModeEnabled, setTestModeEnabled] = useState<boolean>(() =>
    loadStoredTestMode()
  );
  const [switchingToTherapist, setSwitchingToTherapist] = useState(false);
  const [reflectionConsent, setReflectionConsent] = useState<boolean>(
    Boolean(preScreening?.reflectionShareConsent)
  );
  const [showShareTerms, setShowShareTerms] = useState(false);
  const [savedReflectionsCount, setSavedReflectionsCount] = useState<number>(0);
  const [quickReflectionNote, setQuickReflectionNote] = useState('');
  const [launchingDemo, setLaunchingDemo] = useState<TherapistCallMode | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const connectErrorRef = useRef<HTMLDivElement | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    therapist: TherapistProfilePublic;
    callMode: TherapistCallMode;
    preferredSessionIntent?: 'chemistry_call' | 'full_session';
  } | null>(null);
  const [showReceiptsPanel, setShowReceiptsPanel] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState<TherapistPaymentSummary[]>([]);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [refundingCode, setRefundingCode] = useState<string | null>(null);
  const [expiredCallNotice, setExpiredCallNotice] = useState<string | null>(null);

  const [primaryRel, setPrimaryRel] =
    useState<ClientTherapistRelationship | null>(null);
  const [loadingPrimaryRel, setLoadingPrimaryRel] = useState(false);
  const [confidentialityPolicy, setConfidentialityPolicy] = useState<string>(
    'Your therapist keeps private clinical case notes strictly under professional ethics and privacy law. Notes are never shared with anyone else unless there is an immediate safety risk.'
  );
  const [schedDay, setSchedDay] = useState<string>('Tuesday');
  const [schedTime, setSchedTime] = useState<string>('5:00 PM');
  const [schedCadence, setSchedCadence] = useState<RecurringCadence>('weekly');
  const [schedChannel, setSchedChannel] = useState<RecurringChannel>('video');
  const [schedGoals, setSchedGoals] = useState<string>('');
  const [schedContactNote, setSchedContactNote] = useState<string>('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [showSwitchConfirm, setShowSwitchConfirm] = useState(false);
  const [switchReason, setSwitchReason] = useState('');
  const [switchingTherapist, setSwitchingTherapist] = useState(false);
  const [lockingTherapistId, setLockingTherapistId] = useState<number | null>(
    null
  );

  const [activeCall, setActiveCall] = useState<StoredClientCall | null>(() =>
    loadStoredClientCall()
  );

  useEffect(() => {
    saveStoredClientCall(activeCall);
  }, [activeCall]);

  // Verify restored session in background without delaying WebRTC reconnection
  useEffect(() => {
    if (!activeCall || activeCall.demoMode) return;
    let cancelled = false;
    const verifyRoom = async () => {
      try {
        const headers: Record<string, string> = {};
        if (activeCall.clientRoomToken) {
          headers['X-Room-Client-Token'] = activeCall.clientRoomToken;
        }
        const idToken = await getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch(
          `/api/therapist-connections/${encodeURIComponent(activeCall.connection.roomCode)}`,
          { credentials: 'include', headers }
        );
        if (cancelled) return;
        if (res.status === 404 || res.status === 403) {
          setActiveCall(null);
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data.connection?.status === 'missed') {
            setActiveCall(null);
            setExpiredCallNotice(
              'The therapist did not answer within 10 minutes. Your call request expired and any held escrow payment was automatically refunded.'
            );
            void fetchPaymentHistory();
          } else if (data.connection?.status === 'ended') {
            setActiveCall(null);
          }
        }
      } catch {
        // Keep current call room active if network probe fails transiently
      }
    };
    void verifyRoom();
    return () => {
      cancelled = true;
    };
  }, [activeCall?.connection.roomCode, activeCall?.demoMode, activeCall?.clientRoomToken, getIdToken]);
  const [reviewTarget, setReviewTarget] = useState<{
    therapistId: number;
    therapistName: string;
    therapistSubtitle?: string;
    postSession?: boolean;
    roomCode?: string | null;
    clientRoomToken?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setSavedReflectionsCount(0);
      return;
    }
    let active = true;
    const loadSavedCount = async () => {
      try {
        const idToken = await getIdToken();
        const headers: Record<string, string> = {};
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch('/api/sessions', {
          credentials: 'include',
          headers,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data.sessions)) {
          setSavedReflectionsCount(data.sessions.length);
        }
      } catch {
        // Non-fatal reflection count preview failure
      }
    };
    void loadSavedCount();
    return () => {
      active = false;
    };
  }, [user, getIdToken]);

  useEffect(() => {
    if (preScreening?.reflectionShareConsent) {
      setReflectionConsent(true);
    }
  }, [preScreening?.reflectionShareConsent]);

  useEffect(() => {
    const loaded = loadMatchScreening(user?.uid);
    setMatchScreening(loaded);
    if (loaded) {
      setMaxBudgetFilter(describeRecommendedTherapistFit(loaded).maxBudgetInr);
    }
  }, [user?.uid]);

  const fetchRecommended = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/therapists/recommended', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preScreening,
          matchScreening,
          sortBy,
          maxBudgetInr: maxBudgetFilter,
          availableOnly,
          callMode: callModeFilter === 'all' ? null : callModeFilter,
          language: languageFilter || null,
          specialization: specFilter || null,
          includeTestMode: testModeEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load therapists.');
      }
      const serverAllowsTest = Boolean(data.allowTestTherapistMode);
      setAllowTestTherapistMode(serverAllowsTest);

      let list: TherapistProfilePublic[] = Array.isArray(data.therapists)
        ? data.therapists
        : [];

      // If Test Mode is toggled on and no sandbox therapist record exists in DB yet, create it (without overriding offline status)
      if (
        serverAllowsTest &&
        testModeEnabled &&
        !list.some((t) => t.credentialStatus === 'test_sandbox')
      ) {
        const sbRes = await fetch('/api/therapists/sandbox/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ createOnly: true }),
        });
        if (sbRes.ok) {
          const retry = await fetch('/api/therapists/recommended', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              preScreening,
              matchScreening,
              sortBy,
              maxBudgetInr: maxBudgetFilter,
              availableOnly,
              callMode: callModeFilter === 'all' ? null : callModeFilter,
              language: languageFilter || null,
              specialization: specFilter || null,
              includeTestMode: true,
            }),
          });
          if (retry.ok) {
            const retryData = await retry.json();
            list = Array.isArray(retryData.therapists) ? retryData.therapists : list;
          }
        }
      }

      setRecommended(list);
    } catch (err: unknown) {
      setListError(
        err instanceof Error ? err.message : 'Unable to load therapists.'
      );
    } finally {
      setLoadingList(false);
    }
  }, [
    preScreening,
    matchScreening,
    sortBy,
    maxBudgetFilter,
    availableOnly,
    callModeFilter,
    languageFilter,
    specFilter,
    testModeEnabled,
  ]);

  const fetchPaymentHistory = useCallback(async () => {
    setLoadingReceipts(true);
    try {
      const grants = loadRoomPaymentGrants();
      if (!user && grants.length === 0) {
        setPaymentHistory([]);
        return;
      }
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/therapist-payments/mine', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ roomGrants: grants }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.payments)) {
        setPaymentHistory(data.payments);
      }
    } catch {
      // Non-fatal receipts refresh failure
    } finally {
      setLoadingReceipts(false);
    }
  }, [user, getIdToken]);

  const fetchPrimaryRelationship = useCallback(async () => {
    if (!user) {
      setPrimaryRel(null);
      return;
    }
    setLoadingPrimaryRel(true);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {};
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/client/primary-therapist', {
        credentials: 'include',
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.confidentialityPolicy) {
        setConfidentialityPolicy(data.confidentialityPolicy);
      }
      const rel = (data.relationship ?? null) as ClientTherapistRelationship | null;
      setPrimaryRel(rel);
      if (rel) {
        setSchedDay(rel.recurringDay || 'Tuesday');
        setSchedTime(rel.recurringTime || '5:00 PM');
        setSchedCadence(rel.recurringCadence || 'weekly');
        setSchedChannel(rel.preferredChannel || 'video');
        setSchedGoals(rel.highLevelGoals || '');
        setSchedContactNote(rel.whatsappOrPhoneNote || '');
      }
    } catch {
      // Non-fatal continuity fetch failure
    } finally {
      setLoadingPrimaryRel(false);
    }
  }, [user, getIdToken]);

  useEffect(() => {
    if (!activeCall) {
      void fetchRecommended();
      void fetchPaymentHistory();
      void fetchPrimaryRelationship();
    }
  }, [activeCall, fetchRecommended, fetchPaymentHistory, fetchPrimaryRelationship]);

  useEffect(() => {
    if (activeCall) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchRecommended();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [activeCall, fetchRecommended]);

  const handleToggleTestMode = (next: boolean) => {
    setTestModeEnabled(next);
    setConnectError(null);
    try {
      window.localStorage.setItem(TEST_MODE_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage restriction
    }
  };

  const handleSwitchToTestTherapistDesk = async () => {
    if (!allowTestTherapistMode || switchingToTherapist) return;
    setConnectError(null);
    setSwitchingToTherapist(true);
    try {
      const res = await fetch('/api/therapists/sandbox/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not open Test Therapist Desk.');
      }
      if (data.therapistToken && onSaveTherapistToken) {
        onSaveTherapistToken(data.therapistToken);
      }
      onOpenTherapistDesk?.();
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to switch to Test Therapist Desk.'
      );
    } finally {
      setSwitchingToTherapist(false);
    }
  };

  const handleToggleConsent = async (checked: boolean) => {
    setReflectionConsent(checked);
    setConnectError(null);
    await onAcceptReflectionConsent(checked);
  };

  const handleLaunchDemo = async (callMode: TherapistCallMode) => {
    setConnectError(null);
    setLaunchingDemo(callMode);
    try {
      let reflections: SharedReflectionSnapshot['reflections'] = SAMPLE_DEMO_REFLECTIONS;
      if (user) {
        try {
          const idToken = await getIdToken();
          const headers: Record<string, string> = {};
          if (idToken) headers.Authorization = `Bearer ${idToken}`;
          const res = await fetch('/api/sessions', {
            credentials: 'include',
            headers,
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.sessions) && data.sessions.length > 0) {
              reflections = data.sessions.slice(0, 5).map(
                (s: {
                  id: number;
                  startedAt?: string;
                  moodScore?: number | null;
                  moodLabel?: string | null;
                  summary?: string | null;
                  takeaways?: unknown;
                }) => ({
                  id: s.id,
                  startedAt: s.startedAt || new Date().toISOString(),
                  moodScore: s.moodScore ?? null,
                  moodLabel: s.moodLabel ?? null,
                  summary: s.summary ?? null,
                  takeaways: Array.isArray(s.takeaways)
                    ? s.takeaways.map((x) => String(x))
                    : [],
                })
              );
            }
          }
        } catch {
          // Keep sample reflections if fetch fails during preview
        }
      }

      const demoConnection: TherapistConnectionInfo = {
        id: 0,
        roomCode: `demo_${callMode}`,
        therapistId: 0,
        therapistName: 'Practitioner Preview (Demo)',
        therapistQualification: 'Interactive Session Walkthrough',
        therapistLicense: 'DEMO-PREVIEW',
        clientAlias: preScreening?.preferredName || 'Calm Guest',
        callMode,
        status: 'active',
        clientReflectionConsent: true,
        sharedMemorySnapshot: {
          sharedAt: new Date().toISOString(),
          clientAlias: preScreening?.preferredName || 'Calm Guest',
          mindsetLabel: preScreening?.mindsetLabel || 'Seeking clarity & calm',
          primaryReason:
            preScreening?.primaryReason || 'Overthinking & work stress',
          reasonDetails:
            preScreening?.reasonDetails ||
            'Wanted to see how my reflection notes appear automatically on the therapist call screen.',
          supportPreference: preScreening?.supportPreference || 'Balanced care',
          reflections,
        },
        startedAt: new Date().toISOString(),
      };

      setActiveCall({
        connection: demoConnection,
        demoMode: true,
      });
    } finally {
      setLaunchingDemo(null);
    }
  };

  const handleConnectTherapist = (
    therapist: TherapistProfilePublic,
    callMode: TherapistCallMode,
    preferredSessionIntent?: 'chemistry_call' | 'full_session'
  ) => {
    setConnectError(null);
    setExpiredCallNotice(null);
    if (primaryRel && primaryRel.therapist.id !== therapist.id) {
      setConnectError(
        `You already keep ${primaryRel.therapist.fullName} as your dedicated therapist. Switching is optional and never automatic—confirm a switch in "Your Kept Primary Therapist" above if you want to change.`
      );
      window.requestAnimationFrame(() => {
        connectErrorRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      });
      return;
    }
    setCheckoutTarget({ therapist, callMode, preferredSessionIntent });
  };

  const handleLockPrimaryTherapist = async (therapist: TherapistProfilePublic) => {
    if (!user) {
      setConnectError(
        'Please sign in with your StillMind account to keep a dedicated primary therapist and weekly schedule across visits.'
      );
      return;
    }
    setLockingTherapistId(therapist.id);
    setConnectError(null);
    setScheduleNotice(null);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/client/primary-therapist', {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          therapistId: therapist.id,
          recurringDay: 'Tuesday',
          recurringTime: '5:00 PM',
          recurringCadence: 'weekly',
          preferredChannel: therapist.supportsVideo ? 'video' : 'voice',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not select this therapist.');
      }
      setPrimaryRel(data.relationship);
      setSchedDay(data.relationship.recurringDay || 'Tuesday');
      setSchedTime(data.relationship.recurringTime || '5:00 PM');
      setSchedCadence(data.relationship.recurringCadence || 'weekly');
      setSchedChannel(data.relationship.preferredChannel || 'video');
      setShowSwitchConfirm(false);
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Could not set primary therapist.'
      );
    } finally {
      setLockingTherapistId(null);
    }
  };

  const handleSaveRecurringSchedule = async (markChemistryDone?: boolean) => {
    if (!primaryRel || !user) return;
    setSavingSchedule(true);
    setScheduleNotice(null);
    setConnectError(null);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/client/primary-therapist', {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          therapistId: primaryRel.therapist.id,
          recurringDay: schedDay,
          recurringTime: schedTime,
          recurringCadence: schedCadence,
          preferredChannel: schedChannel,
          highLevelGoals: schedGoals,
          whatsappOrPhoneNote: schedContactNote,
          ...(markChemistryDone ? { chemistryCallCompleted: true } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to save schedule.');
      }
      setPrimaryRel(data.relationship);
      setScheduleNotice(
        markChemistryDone
          ? 'Chemistry Call marked complete—you can now book recurring full sessions anytime.'
          : `Saved recurring slot: ${schedCadence === 'biweekly' ? 'Every 2nd' : 'Every'} ${schedDay} at ${schedTime}.`
      );
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to save schedule.'
      );
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleConfirmSwitchTherapist = async () => {
    if (!user || switchingTherapist) return;
    setSwitchingTherapist(true);
    setConnectError(null);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/client/primary-therapist/switch', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ reason: switchReason.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not switch therapist.');
      }
      setPrimaryRel(null);
      setShowSwitchConfirm(false);
      setSwitchReason('');
      setScheduleNotice(null);
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to switch therapists right now.'
      );
    } finally {
      setSwitchingTherapist(false);
    }
  };

  const handleRequestRefund = async (payment: TherapistPaymentSummary) => {
    if (refundingCode) return;
    setRefundingCode(payment.receiptCode);
    setConnectError(null);
    try {
      const grant = loadRoomPaymentGrants().find(
        (g) => g.roomCode === payment.roomCode
      );
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      if (grant?.clientRoomToken) {
        headers['X-Room-Client-Token'] = grant.clientRoomToken;
      }
      const res = await fetch(
        `/api/therapist-payments/${encodeURIComponent(payment.receiptCode)}/refund`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            clientRoomToken: grant?.clientRoomToken ?? null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not process refund.');
      }
      await fetchPaymentHistory();
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to process refund.'
      );
    } finally {
      setRefundingCode(null);
    }
  };

  if (activeCall) {
    return (
      <TherapistCallRoom
        connection={activeCall.connection}
        role="client"
        getIdToken={getIdToken}
        clientRoomToken={activeCall.clientRoomToken}
        demoMode={Boolean(activeCall.demoMode)}
        onCallEnded={(reason) => {
          const ended = activeCall;
          setActiveCall(null);
          if (reason === 'expired') {
            setExpiredCallNotice(
              `${ended.connection.therapistName} did not answer within the 10-minute window. Your call request was cancelled and any held escrow payment was automatically refunded.`
            );
          } else if (!ended.demoMode && ended.connection.therapistId > 0) {
            setReviewTarget({
              therapistId: ended.connection.therapistId,
              therapistName: ended.connection.therapistName,
              therapistSubtitle: `${ended.connection.therapistQualification} · ${ended.connection.callMode === 'video' ? 'Video session' : 'Voice session'}`,
              postSession: true,
              roomCode: ended.connection.roomCode,
              clientRoomToken: ended.clientRoomToken ?? null,
            });
          }
          void fetchRecommended();
          void fetchPaymentHistory();
          void fetchPrimaryRelationship();
        }}
      />
    );
  }

  const showScreeningGate =
    !primaryRel && (editingScreening || (!matchScreening && !screeningSkipped));
  const recommendedFit = matchScreening
    ? describeRecommendedTherapistFit(matchScreening)
    : null;

  return (
    <div className="w-full max-w-6xl mx-auto py-3 space-y-6">
      {showScreeningGate ? (
        <TherapistMatchScreening
          initialScreening={matchScreening}
          defaultConcern={preScreening?.primaryReason}
          onComplete={(screening) => {
            saveMatchScreening(user?.uid, screening);
            setMatchScreening(screening);
            setEditingScreening(false);
            setScreeningSkipped(false);
            const fit = describeRecommendedTherapistFit(screening);
            setMaxBudgetFilter(fit.maxBudgetInr);
            setAvailableOnly(screening.urgency === 'right_now');
            if (screening.preferredLanguage) {
              setLanguageFilter(screening.preferredLanguage);
            }
            setSortBy('best_match');
          }}
          onSkip={() => {
            setScreeningSkipped(true);
            setEditingScreening(false);
          }}
        />
      ) : (
        <>
      {/* Clean Typographic Header with Interactive Call Demo Launchers */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0B0C12] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xs dark:shadow-none">
        <div className="space-y-2.5 max-w-2xl">
          <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
            Human Care &amp; Thought Clarity
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Find a Therapist to help untangle what feels heavy
          </h1>
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            Connect via live video or voice with verified practitioners. Your
            saved StillMind reflection memory is shared automatically so your
            session starts with calm clarity—never from zero.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={launchingDemo !== null}
            onClick={() => void handleLaunchDemo('video')}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Video className="w-3.5 h-3.5" />
            <span>
              {launchingDemo === 'video' ? 'Opening...' : 'Preview Video Demo'}
            </span>
          </button>

          <button
            type="button"
            disabled={launchingDemo !== null}
            onClick={() => void handleLaunchDemo('voice')}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
            <span>
              {launchingDemo === 'voice' ? 'Opening...' : 'Preview Voice Demo'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowReceiptsPanel((v) => !v);
              void fetchPaymentHistory();
            }}
            className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              showReceiptsPanel
                ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-[#5EEAD4] dark:bg-[#5EEAD4]/15 dark:text-[#5EEAD4]'
                : 'border-slate-300 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-100'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
            <span>
              Receipts &amp; Escrow ({paymentHistory.length})
            </span>
          </button>
        </div>
      </div>

      {/* Dedicated Primary Therapist Hub (Chosen & Kept Across Sessions) */}
      {user && !loadingPrimaryRel && primaryRel && (
        <section
          aria-label="Your dedicated primary therapist"
          className="rounded-2xl border border-teal-500/40 dark:border-[#5EEAD4]/35 bg-white dark:bg-[#0F1524] p-5 sm:p-6 space-y-5 shadow-xs dark:shadow-none"
        >
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>Your Kept Primary Therapist · Recurring Continuity</span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-medium text-slate-900 dark:text-slate-100">
                {primaryRel.therapist.fullName}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {PRACTICE_TYPE_LABELS[primaryRel.therapist.practiceType]} ·{' '}
                {primaryRel.therapist.qualification} ·{' '}
                <span
                  className={
                    primaryRel.therapist.isAvailableNow
                      ? 'text-teal-700 dark:text-[#5EEAD4] font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {primaryRel.therapist.isAvailableNow ? 'Online now' : 'Offline'}
                </span>{' '}
                · {primaryRel.sessionsCompletedTogether} session
                {primaryRel.sessionsCompletedTogether === 1 ? '' : 's'} together ·{' '}
                {primaryRel.chemistryCallCompleted
                  ? '15-min Chemistry Call completed'
                  : 'Step 1: 15-min Chemistry Call next'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!primaryRel.chemistryCallCompleted &&
                primaryRel.therapist.offersDiscoveryCall && (
                  <button
                    type="button"
                    disabled={checkoutTarget?.therapist.id === primaryRel.therapist.id}
                    onClick={() =>
                      handleConnectTherapist(
                        primaryRel.therapist,
                        primaryRel.therapist.supportsVoice ? 'voice' : 'video',
                        'chemistry_call'
                      )
                    }
                    className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Book 15-Min Chemistry Call (₹0)</span>
                  </button>
                )}

              {primaryRel.therapist.supportsVideo && (
                <button
                  type="button"
                  disabled={checkoutTarget?.therapist.id === primaryRel.therapist.id}
                  onClick={() =>
                    handleConnectTherapist(
                      primaryRel.therapist,
                      'video',
                      'full_session'
                    )
                  }
                  className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>
                    {primaryRel.therapist.sessionFeeInr > 0
                      ? `Pay ₹${primaryRel.therapist.sessionFeeInr} · Video`
                      : 'Start Video Session'}
                  </span>
                </button>
              )}

              {primaryRel.therapist.supportsVoice && (
                <button
                  type="button"
                  disabled={checkoutTarget?.therapist.id === primaryRel.therapist.id}
                  onClick={() =>
                    handleConnectTherapist(
                      primaryRel.therapist,
                      'voice',
                      'full_session'
                    )
                  }
                  className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 disabled:opacity-45 text-slate-800 dark:text-slate-100 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>
                    {primaryRel.therapist.sessionFeeInr > 0
                      ? `Pay ₹${primaryRel.therapist.sessionFeeInr} · Voice`
                      : 'Voice Session'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Recurring Weekly Schedule + High-Level Goals */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A2C] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarClock className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
                  <span>Your Recurring Session Rhythm</span>
                </div>
                <span className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                  {schedCadence === 'biweekly' ? 'Every 2nd' : 'Every'} {schedDay} at{' '}
                  {schedTime}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select
                  aria-label="Recurring cadence"
                  value={schedCadence}
                  onChange={(e) =>
                    setSchedCadence(e.target.value as RecurringCadence)
                  }
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="weekly">Every week</option>
                  <option value="biweekly">Every 2 weeks</option>
                </select>

                <select
                  aria-label="Recurring day of week"
                  value={schedDay}
                  onChange={(e) => setSchedDay(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                >
                  {RECURRING_DAYS_OF_WEEK.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Recurring time slot"
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                >
                  {RECURRING_TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Preferred call format"
                  value={schedChannel}
                  onChange={(e) =>
                    setSchedChannel(e.target.value as RecurringChannel)
                  }
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="video">Video Call</option>
                  <option value="voice">Voice Call</option>
                  <option value="whatsapp_phone">WhatsApp / Phone</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={500}
                  value={schedGoals}
                  onChange={(e) => setSchedGoals(e.target.value)}
                  placeholder="High-level therapy goals (no deep story repetition needed)"
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <input
                  type="text"
                  maxLength={140}
                  value={schedContactNote}
                  onChange={(e) => setSchedContactNote(e.target.value)}
                  placeholder="Optional phone / WhatsApp intro note"
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={() => void handleSaveRecurringSchedule(false)}
                    className="min-h-[34px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {savingSchedule ? 'Saving...' : 'Save Weekly Slot'}
                  </button>
                  {!primaryRel.chemistryCallCompleted && (
                    <button
                      type="button"
                      disabled={savingSchedule}
                      onClick={() => void handleSaveRecurringSchedule(true)}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-teal-600/40 dark:border-[#5EEAD4]/40 text-teal-800 dark:text-[#5EEAD4] text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Completed Chemistry Call via Phone / WhatsApp</span>
                    </button>
                  )}
                </div>
                {scheduleNotice && (
                  <span className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                    {scheduleNotice}
                  </span>
                )}
              </div>
            </div>

            {/* Confidentiality & Optional Switch Column */}
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A2C] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>Strict Confidentiality &amp; Private Case Notes</span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {confidentialityPolicy}
                </p>
              </div>

              {!showSwitchConfirm ? (
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Switching is optional and never automatic.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSwitchConfirm(true)}
                    className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-[#A78BFA] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    Switch Therapist (Optional)
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 p-3.5 space-y-2.5">
                  <p className="text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
                    Only switch if {primaryRel.therapist.fullName} doesn’t feel
                    like the right fit. Otherwise keeping your therapist lets you
                    pick up right where you left off every week.
                  </p>
                  <input
                    type="text"
                    maxLength={240}
                    value={switchReason}
                    onChange={(e) => setSwitchReason(e.target.value)}
                    placeholder="Optional note (e.g., looking for a different timezone or style)"
                    className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-amber-300/70 dark:border-amber-500/35 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={switchingTherapist}
                      onClick={() => void handleConfirmSwitchTherapist()}
                      className="min-h-[32px] px-3 rounded-lg bg-amber-700 hover:bg-amber-800 dark:bg-amber-400 text-white dark:text-[#050507] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {switchingTherapist
                        ? 'Switching...'
                        : 'Confirm Switch & Browse Directory'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSwitchConfirm(false)}
                      className="min-h-[32px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Keep Current Therapist
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Interactive Payment Receipts & Escrow Experiment Drawer */}
      {showReceiptsPanel && (
        <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-5 space-y-4 shadow-xs dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800/80">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Lock className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                <span>Session Receipts, Escrow &amp; Refunds</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Track how client payments stay held in escrow on join, release to the practitioner when the call finishes, and settle or refund.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void fetchPaymentHistory()}
              disabled={loadingReceipts}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingReceipts ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>

          {paymentHistory.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400 py-4 text-center">
              No session checkouts yet. Click <strong>Video Call</strong> or <strong>Voice Call</strong> on any practitioner below to walk through the checkout &amp; escrow flow.
            </p>
          ) : (
            <div className="space-y-2.5">
              {paymentHistory.map((p) => {
                const canRefund =
                  p.grossAmountInr > 0 &&
                  p.status !== 'refunded' &&
                  p.payoutStatus !== 'settled_to_therapist';
                return (
                  <div
                    key={p.receiptCode}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A2C] p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {p.receiptCode}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {p.therapistName || `Therapist #${p.therapistId}`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                            p.status === 'captured'
                              ? 'bg-teal-50 border-teal-300 text-teal-800 dark:bg-[#5EEAD4]/15 dark:border-[#5EEAD4]/40 dark:text-[#5EEAD4]'
                              : p.status === 'authorized'
                                ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/40 dark:text-amber-300'
                                : p.status === 'refunded'
                                  ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-500/15 dark:border-rose-400/40 dark:text-rose-300'
                                  : 'bg-slate-100 border-slate-300 text-slate-700 dark:bg-white/[0.06] dark:border-white/[0.1] dark:text-slate-300'
                          }`}
                        >
                          {p.status === 'authorized'
                            ? 'Held in Escrow'
                            : p.status === 'captured'
                              ? p.payoutStatus === 'settled_to_therapist'
                                ? 'Captured & Settled'
                                : 'Captured · Pending Payout'
                              : p.status === 'refunded'
                                ? 'Refunded'
                                : 'Free Discovery'}
                        </span>
                        {p.isTestSandbox && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                            SANDBOX
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          Paid: ₹{p.grossAmountInr}
                        </span>
                        {p.grossAmountInr > 0 && (
                          <span className="font-mono tabular-nums">
                            Platform 15%: ₹{p.platformFeeInr} · Practitioner 85%: ₹{p.therapistNetInr}
                          </span>
                        )}
                        <span>
                          Method:{' '}
                          {p.paymentMethod === 'upi_sandbox'
                            ? 'UPI QR'
                            : p.paymentMethod === 'card_sandbox'
                              ? 'Card'
                              : p.paymentMethod === 'wallet_sandbox'
                                ? 'NetBanking'
                                : 'Free'}
                        </span>
                        {p.paymentReference && (
                          <span className="font-mono text-slate-700 dark:text-slate-300">
                            Ref: {p.paymentReference}
                          </span>
                        )}
                        {p.platformUpiSnapshot && p.grossAmountInr > 0 && (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            Platform: {p.platformUpiSnapshot}
                          </span>
                        )}
                      </div>
                    </div>

                    {canRefund && (
                      <button
                        type="button"
                        disabled={refundingCode === p.receiptCode}
                        onClick={() => void handleRequestRefund(p)}
                        className="min-h-[34px] px-3 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-700 dark:text-rose-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>
                          {refundingCode === p.receiptCode
                            ? 'Refunding...'
                            : 'Test Refund'}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Temporary Test / Experiment Mode Sandbox Controls */}
      {allowTestTherapistMode && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
            testModeEnabled
              ? 'border-amber-500/45 bg-amber-50/70 dark:bg-amber-500/[0.07]'
              : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0B0C12]'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span>Test / Demo Mode (Temporary Two-Tester Sandbox)</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {testModeEnabled
                ? 'Sandbox active: one tester stays here as Client / User and clicks Video Call or Voice Call on the [Test Mode] therapist; the second tester switches to Test Therapist Desk to answer, chat, and view shared reflections.'
                : 'No real certified therapists online yet? Enable Test Therapist Mode (Sandbox) to test live calls, messaging, and shared reflections with a friend without loosening real license checks.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="min-h-[40px] inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-amber-500/40 bg-white dark:bg-[#101626] text-xs font-medium text-slate-900 dark:text-slate-100 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={testModeEnabled}
                onChange={(e) => handleToggleTestMode(e.target.checked)}
                className="h-4 w-4 accent-amber-600 dark:accent-amber-400 cursor-pointer"
              />
              <span>Enable Test Therapist Mode (Sandbox)</span>
            </label>

            {onOpenTherapistDesk && (
              <button
                type="button"
                disabled={switchingToTherapist}
                onClick={() => void handleSwitchToTestTherapistDesk()}
                className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>
                  {switchingToTherapist
                    ? 'Opening Desk...'
                    : 'Act as Test Therapist (Open Desk)'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Reflection Memory Automatic Sharing Consent */}
      <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-2.5 shadow-xs dark:shadow-none">
        <label
          htmlFor="hub-reflection-consent"
          className="flex items-start gap-3 cursor-pointer select-none"
        >
          <input
            id="hub-reflection-consent"
            type="checkbox"
            checked={reflectionConsent}
            onChange={(e) => void handleToggleConsent(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-[#0B0F19] accent-teal-600 dark:accent-[#5EEAD4] cursor-pointer shrink-0"
          />
          <span className="text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200">
            <strong className="font-semibold text-teal-700 dark:text-[#5EEAD4]">
              Terms &amp; Conditions — Automatic Reflection Memory Sharing:
            </strong>{' '}
            By connecting with a therapist, your saved StillMind AI reflection
            summaries, mood insights, and current mindset check-in will be
            shared automatically with that therapist for care continuity.{' '}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowShareTerms((v) => !v);
              }}
              className="text-violet-700 dark:text-[#A78BFA] hover:text-violet-900 dark:hover:text-[#DDD6FE] underline underline-offset-4 cursor-pointer"
            >
              {showShareTerms ? 'Hide details' : 'Read sharing details'}
            </button>
          </span>
        </label>

        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Ready to share automatically:{' '}
              <strong className="text-teal-700 dark:text-[#5EEAD4]">
                {savedReflectionsCount > 0
                  ? `${savedReflectionsCount} saved AI reflection${savedReflectionsCount === 1 ? '' : 's'}`
                  : testModeEnabled
                    ? '2 sample Test Mode reflections (plus any note below)'
                    : 'Your check-in context (plus any note below)'}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              You can also send live reflections mid-call
            </span>
          </div>
          <textarea
            rows={2}
            value={quickReflectionNote}
            onChange={(e) => setQuickReflectionNote(e.target.value)}
            placeholder="Optional: write a reflection or thought you want attached right as the therapist joins..."
            maxLength={800}
            className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
          />
        </div>

        {showShareTerms && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1">
            <p>
              • What is shared: Your pseudonymous alias, mindset check-in
              label/focus, and up to 5 recent AI reflection summaries and
              takeaways from your StillMind Account Memory
              {!user
                ? ' (sign in to include saved server reflections and unlock automatic between-session AI personalization set by your therapist).'
                : '.'}
            </p>
            <p>
              • Confidentiality: Therapists are bound by verified ethical and
              legal confidentiality commitments and can view this memory context
              only during your connected video or voice session.
            </p>
          </div>
        )}
      </div>

      {/* Pre-Match Recommendation Banner */}
      {recommendedFit && matchScreening ? (
        <div className="rounded-2xl border border-violet-200 dark:border-[#A78BFA]/35 bg-violet-50/70 dark:bg-[#12182A] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-xs font-semibold text-violet-800 dark:text-[#A78BFA]">
              Matched Profile · {recommendedFit.fitTitle}
            </div>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {recommendedFit.fitSummary}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {recommendedFit.approachLabel} · {recommendedFit.budgetLabel} ·{' '}
              {recommendedFit.urgencyLabel} · {recommendedFit.timeLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditingScreening(true)}
            className="min-h-[38px] px-4 py-2 rounded-xl border border-violet-300 dark:border-[#A78BFA]/40 bg-white dark:bg-[#0B0C12] hover:bg-violet-50 dark:hover:bg-white/[0.06] text-xs font-semibold text-violet-800 dark:text-[#A78BFA] cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Edit Match Screening
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0F1524] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-700 dark:text-slate-300">
            Want tailored recommendations by approach, budget, and timing? Take the 60-second screening.
          </p>
          <button
            type="button"
            onClick={() => setEditingScreening(true)}
            className="min-h-[36px] px-3.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Start Match Screening
          </button>
        </div>
      )}

      {/* Ranked Matching Controls: Sort, Budget Ceiling, Availability, Language & Topic */}
      <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4 shadow-xs dark:shadow-none">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
              <span>Ranked by Availability, Affordability, Rating &amp; Fit</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {matchScreening
                ? `Prioritizing ${matchScreening.primaryConcern} · ${recommendedFit?.approachLabel}`
                : preScreening
                  ? `Matching for ${preScreening.primaryReason} · ${preScreening.mindsetLabel} · ${preScreening.region}`
                  : 'Filter verified therapists by availability, budget, rating, call mode, or language.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-teal-600 dark:accent-[#5EEAD4]"
              />
              <span>Available Now Only</span>
            </label>

            <select
              aria-label="Sort therapists"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as MatchSortBy)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            >
              <option value="best_match">Sort: Best Match</option>
              <option value="available_now">Sort: Available Now</option>
              <option value="most_affordable">Sort: Most Affordable</option>
              <option value="highest_rated">Sort: Highest Rated</option>
            </select>

            <select
              aria-label="Maximum budget"
              value={maxBudgetFilter === null ? '' : String(maxBudgetFilter)}
              onChange={(e) =>
                setMaxBudgetFilter(
                  e.target.value === '' ? null : Number(e.target.value)
                )
              }
              className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            >
              <option value="">Budget: Any Fee</option>
              <option value="0">Budget: ₹0 Free Only</option>
              <option value="500">Budget: Up to ₹500</option>
              <option value="1000">Budget: Up to ₹1,000</option>
              <option value="1500">Budget: Up to ₹1,500</option>
            </select>

            <select
              aria-label="Filter by language"
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
            >
              <option value="">All Languages</option>
              {THERAPIST_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void fetchRecommended()}
              disabled={loadingList}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Horizontally Swipeable Call Mode + Focus Chips */}
        <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/70">
          <div className="flex items-center gap-2 overflow-x-auto snap-x no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: 'Video & Voice' },
                { id: 'video', label: 'Video Calls Only' },
                { id: 'voice', label: 'Voice Calls Only' },
              ] as const
            ).map((mode) => {
              const active = callModeFilter === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setCallModeFilter(mode.id)}
                  className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#0B0F19] font-semibold'
                      : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}

            <span
              aria-hidden="true"
              className="h-5 w-px bg-slate-200 dark:bg-slate-800 shrink-0 mx-1"
            />

            <button
              type="button"
              onClick={() => setSpecFilter('')}
              className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                specFilter === ''
                  ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19] font-semibold'
                  : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              All Topics
            </button>

            {THERAPIST_SPECIALIZATIONS.map((spec) => {
              const active = specFilter === spec;
              return (
                <button
                  key={spec}
                  type="button"
                  onClick={() => setSpecFilter(active ? '' : spec)}
                  className={`snap-start min-h-[36px] px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19] font-semibold'
                      : 'bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {spec}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {expiredCallNotice && (
        <div
          role="status"
          className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3"
        >
          <span>{expiredCallNotice}</span>
          <button
            type="button"
            onClick={() => {
              setShowReceiptsPanel(true);
              void fetchPaymentHistory();
            }}
            className="underline underline-offset-4 font-semibold shrink-0 cursor-pointer"
          >
            View Refund Receipt
          </button>
        </div>
      )}

      {(listError || connectError) && (
        <div
          ref={connectErrorRef}
          role="alert"
          className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/35 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{connectError || listError}</span>
          {primaryRel && connectError && (
            <button
              type="button"
              onClick={() => setShowSwitchConfirm(true)}
              className="font-semibold underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              Switch Therapist Instead
            </button>
          )}
        </div>
      )}

      {/* Therapist Cards or Interactive Demo Empty State */}
      {loadingList ? (
        <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
          Finding certified and available therapists...
        </div>
      ) : recommended.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-8 sm:p-10 text-center space-y-5 shadow-xs dark:shadow-none">
          <div className="w-12 h-12 rounded-full bg-violet-100 dark:bg-[#161E31] text-violet-700 dark:text-[#A78BFA] mx-auto flex items-center justify-center">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div className="max-w-lg mx-auto space-y-2">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
              {availableOnly
                ? 'No certified therapists have applied or gone online yet'
                : 'No verified therapists are listed yet'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              StillMind never adds synthetic doctor profiles. Want to see how
              live video/voice calls and automatic reflection sharing work right
              now? Launch the interactive walkthrough below.
            </p>
          </div>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={launchingDemo !== null}
              onClick={() => void handleLaunchDemo('video')}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Video className="w-4 h-4" />
              <span>Launch Video Call Demo</span>
            </button>

            <button
              type="button"
              disabled={launchingDemo !== null}
              onClick={() => void handleLaunchDemo('voice')}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-teal-600/40 dark:border-[#5EEAD4]/40 bg-teal-50/70 dark:bg-[#5EEAD4]/10 hover:bg-teal-100/70 dark:hover:bg-[#5EEAD4]/15 text-teal-800 dark:text-[#5EEAD4] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Phone className="w-4 h-4" />
              <span>Launch Voice Call Demo</span>
            </button>

            {availableOnly && (
              <button
                type="button"
                onClick={() => setAvailableOnly(false)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                Show All Verified Therapists
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex md:grid md:grid-cols-2 gap-5 overflow-x-auto md:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
          {recommended.map((t) => {
            const isBusy = checkoutTarget?.therapist.id === t.id;
            return (
              <article
                key={t.id}
                className="snap-start shrink-0 w-[90%] md:w-auto rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 hover:border-violet-400 dark:hover:border-[#A78BFA]/45 p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors shadow-xs dark:shadow-none"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {t.fullName}
                        </h2>
                        {t.credentialStatus === 'test_sandbox' && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 border border-amber-400/50 text-[10px] font-semibold text-amber-900 dark:text-amber-200 whitespace-nowrap">
                            TEST MODE
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {t.credentialStatus === 'test_sandbox'
                          ? `Sandbox Experiment Profile · ${t.qualification}`
                          : `${PRACTICE_TYPE_LABELS[t.practiceType]} · ${t.qualification}`}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 whitespace-nowrap ${
                        t.isAvailableNow
                          ? 'text-teal-700 dark:text-[#5EEAD4]'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.isAvailableNow ? 'Available now' : 'Offline'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {t.credentialStatus === 'test_sandbox' ? (
                      <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-medium">
                        <FlaskConical className="w-3.5 h-3.5" />
                        <span>Sandbox Bypass (Testing Only)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-teal-700 dark:text-[#5EEAD4] font-medium">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          {t.credentialStatus === 'verified_licensed'
                            ? 'Licensed'
                            : 'Verified'}
                        </span>
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {t.licenseNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {t.yearsExperience} yrs exp
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {t.sessionFeeInr > 0
                        ? `₹${t.sessionFeeInr}/session`
                        : 'Free / Sliding'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewTarget({
                          therapistId: t.id,
                          therapistName: t.fullName,
                          therapistSubtitle: `${PRACTICE_TYPE_LABELS[t.practiceType]} · ${t.qualification}`,
                        })
                      }
                      className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:underline underline-offset-4 font-semibold cursor-pointer tabular-nums"
                    >
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      <span>
                        {t.averageRating !== null && t.reviewCount > 0
                          ? `${t.averageRating.toFixed(1)} (${t.reviewCount})`
                          : 'New · Rate & Review'}
                      </span>
                    </button>
                  </div>

                  <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-300 line-clamp-3">
                    {t.bio}
                  </p>

                  <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                    <div>
                      <span className="text-slate-500">Languages: </span>
                      <span className="text-slate-800 dark:text-slate-300">
                        {t.languages.join(', ')}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{t.region}</span>
                    </div>
                    {Array.isArray(t.therapyApproaches) && t.therapyApproaches.length > 0 && (
                      <div>
                        <span className="text-slate-500">Approach: </span>
                        <span className="text-slate-800 dark:text-slate-300">
                          {t.therapyApproaches
                            .map(
                              (id) =>
                                THERAPY_APPROACH_OPTIONS.find((a) => a.id === id)
                                  ?.shortLabel || id
                            )
                            .join(' · ')}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500">Focus: </span>
                      <span className="text-slate-800 dark:text-slate-300">
                        {t.specializations.slice(0, 3).join(', ')}
                      </span>
                    </div>
                    {t.matchReasons && t.matchReasons.length > 0 && (
                      <div className="text-violet-700 dark:text-[#A78BFA] font-medium">
                        Match: {t.matchReasons.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t.offersDiscoveryCall
                        ? '15-min Chemistry Call first · Full session'
                        : 'Full private session'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewTarget({
                          therapistId: t.id,
                          therapistName: t.fullName,
                          therapistSubtitle: `${PRACTICE_TYPE_LABELS[t.practiceType]} · ${t.qualification}`,
                        })
                      }
                      className="text-[11px] font-medium text-violet-700 dark:text-[#A78BFA] hover:underline underline-offset-4 cursor-pointer"
                    >
                      Reviews ({t.reviewCount})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {user && !primaryRel && (
                      <button
                        type="button"
                        disabled={lockingTherapistId === t.id}
                        onClick={() => void handleLockPrimaryTherapist(t)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-600/45 dark:border-[#5EEAD4]/40 bg-teal-50/70 dark:bg-[#5EEAD4]/10 hover:bg-teal-100/70 text-teal-800 dark:text-[#5EEAD4] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>
                          {lockingTherapistId === t.id
                            ? 'Saving...'
                            : 'Keep as My Therapist'}
                        </span>
                      </button>
                    )}

                    {t.offersDiscoveryCall && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleConnectTherapist(
                            t,
                            t.supportsVoice ? 'voice' : 'video',
                            'chemistry_call'
                          )
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                        <span>15-Min Chemistry Call</span>
                      </button>
                    )}

                    {t.supportsVoice && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleConnectTherapist(t, 'voice', 'full_session')
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                        <span>
                          {isBusy
                            ? 'Connecting...'
                            : t.sessionFeeInr > 0
                              ? `Pay ₹${t.sessionFeeInr} · Voice`
                              : 'Voice Call'}
                        </span>
                      </button>
                    )}

                    {t.supportsVideo && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleConnectTherapist(t, 'video', 'full_session')
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 disabled:cursor-not-allowed text-white dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>
                          {isBusy
                            ? 'Connecting...'
                            : t.sessionFeeInr > 0
                              ? `Pay ₹${t.sessionFeeInr} · Video`
                              : 'Video Call'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {checkoutTarget && (
        <TherapistCheckoutModal
          therapist={checkoutTarget.therapist}
          callMode={checkoutTarget.callMode}
          clientAlias={preScreening?.preferredName || user?.displayName || 'Guest'}
          preScreening={preScreening}
          quickReflectionNote={quickReflectionNote}
          reflectionConsent={reflectionConsent}
          onAcceptConsent={handleToggleConsent}
          fallbackTestReflections={SAMPLE_DEMO_REFLECTIONS}
          preferredSessionIntent={checkoutTarget.preferredSessionIntent}
          initialHighLevelGoals={primaryRel?.highLevelGoals || schedGoals}
          initialPreferredContactNote={
            primaryRel?.whatsappOrPhoneNote || schedContactNote
          }
          getIdToken={getIdToken}
          onClose={() => {
            setCheckoutTarget(null);
            void fetchRecommended();
          }}
          onTherapistSynced={(fresh) => {
            setRecommended((prev) =>
              prev.map((item) =>
                item.id === fresh.id ? { ...item, ...fresh } : item
              )
            );
          }}
          onCheckoutSuccess={({ connection, clientRoomToken }) => {
            if (clientRoomToken) {
              saveRoomPaymentGrant(connection.roomCode, clientRoomToken);
            }
            setCheckoutTarget(null);
            void fetchPrimaryRelationship();
            setActiveCall({
              connection,
              clientRoomToken,
            });
          }}
        />
      )}

      {reviewTarget && (
        <TherapistReviewModal
          therapistId={reviewTarget.therapistId}
          therapistName={reviewTarget.therapistName}
          therapistSubtitle={reviewTarget.therapistSubtitle}
          postSession={Boolean(reviewTarget.postSession)}
          roomCode={reviewTarget.roomCode}
          clientRoomToken={reviewTarget.clientRoomToken}
          defaultAlias={preScreening?.preferredName || user?.displayName || 'Calm Client'}
          canWriteDirectly={Boolean(user)}
          getIdToken={getIdToken}
          onClose={() => setReviewTarget(null)}
          onReviewSubmitted={({ therapistId, averageRating, reviewCount }) => {
            setRecommended((prev) =>
              prev.map((item) =>
                item.id === therapistId
                  ? { ...item, averageRating, reviewCount }
                  : item
              )
            );
          }}
        />
      )}
        </>
      )}
    </div>
  );
}
