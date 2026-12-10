import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  FlaskConical,
  Phone,
  RefreshCw,
  ShieldCheck,
  Star,
  Stethoscope,
  UserCheck,
  Video,
} from 'lucide-react';
import type { AppAuthUser } from '../context/AuthContext';
import type { PreScreeningProfile } from '../shared/preScreening';
import {
  PRACTICE_TYPE_LABELS,
  THERAPIST_LANGUAGE_OPTIONS,
  THERAPIST_SPECIALIZATIONS,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistProfilePublic,
} from '../shared/therapists';
import { TherapistCallRoom } from './TherapistCallRoom';
import { TherapistReviewModal } from './TherapistReviewModal';

const TEST_MODE_STORAGE_KEY = 'stillmind_test_therapist_mode_v1';
const ACTIVE_CLIENT_CALL_STORAGE_KEY = 'stillmind_active_client_call_v1';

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
  const [availableOnly, setAvailableOnly] = useState(true);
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
  const [connectingTherapistId, setConnectingTherapistId] = useState<number | null>(null);
  const [launchingDemo, setLaunchingDemo] = useState<TherapistCallMode | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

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
          if (data.connection?.status === 'ended') {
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

  const fetchRecommended = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/therapists/recommended', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preScreening,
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

      // If Test Mode is toggled on and no sandbox therapist exists yet, provision the [Test Mode] sandbox profile automatically
      if (
        serverAllowsTest &&
        testModeEnabled &&
        !list.some((t) => t.credentialStatus === 'test_sandbox')
      ) {
        const sbRes = await fetch('/api/therapists/sandbox/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (sbRes.ok) {
          const retry = await fetch('/api/therapists/recommended', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              preScreening,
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
    availableOnly,
    callModeFilter,
    languageFilter,
    specFilter,
    testModeEnabled,
  ]);

  useEffect(() => {
    if (!activeCall) {
      void fetchRecommended();
    }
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

  const handleConnectTherapist = async (
    therapist: TherapistProfilePublic,
    callMode: TherapistCallMode
  ) => {
    setConnectError(null);
    if (!reflectionConsent) {
      setConnectError(
        'Please accept the automatic reflection memory sharing terms above before connecting.'
      );
      return;
    }

    setConnectingTherapistId(therapist.id);
    try {
      await onAcceptReflectionConsent(true);
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const isSandboxTherapist = therapist.credentialStatus === 'test_sandbox';
      const trimmedNote = quickReflectionNote.trim();

      const res = await fetch('/api/therapist-connections', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          therapistId: therapist.id,
          callMode,
          clientAlias: preScreening?.preferredName || user?.displayName || 'Guest',
          clientReflectionConsent: true,
          preScreening,
          quickReflectionNote: trimmedNote || null,
          fallbackTestReflections: isSandboxTherapist ? SAMPLE_DEMO_REFLECTIONS : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to connect to therapist.');
      }

      setActiveCall({
        connection: data.connection,
        clientRoomToken: data.clientRoomToken ?? null,
      });
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to start therapist call.'
      );
    } finally {
      setConnectingTherapistId(null);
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
        onCallEnded={() => {
          const ended = activeCall;
          setActiveCall(null);
          if (!ended.demoMode && ended.connection.therapistId > 0) {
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
        }}
      />
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto py-3 space-y-6">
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
        </div>
      </div>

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
              {!user ? ' (log in to include saved server reflections).' : '.'}
            </p>
            <p>
              • Confidentiality: Therapists are bound by verified ethical and
              legal confidentiality commitments and can view this memory context
              only during your connected video or voice session.
            </p>
          </div>
        )}
      </div>

      {/* Swipeable Call-Mode & Specialization Option Strips */}
      <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4 shadow-xs dark:shadow-none">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
              <span>Personalized Recommendation Ranking</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {preScreening
                ? `Matching for ${preScreening.primaryReason} · ${preScreening.mindsetLabel} · ${preScreening.region}`
                : 'Swipe options below to filter certified therapists by call type, topic, or language.'}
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

      {(listError || connectError) && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/35 px-4 py-3 text-xs text-rose-700 dark:text-rose-200"
        >
          {connectError || listError}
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
            const isBusy = connectingTherapistId === t.id;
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
                    <div>
                      <span className="text-slate-500">Focus: </span>
                      <span className="text-slate-800 dark:text-slate-300">
                        {t.specializations.slice(0, 3).join(', ')}
                      </span>
                    </div>
                    {t.matchReasons && t.matchReasons.length > 0 && (
                      <div className="text-violet-700 dark:text-[#A78BFA] font-medium">
                        Recommended: {t.matchReasons.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t.offersDiscoveryCall
                        ? '15-min discovery or full session'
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

                  <div className="flex items-center gap-2 shrink-0">
                    {t.supportsVoice && (
                      <button
                        type="button"
                        disabled={!t.isAvailableNow || isBusy}
                        onClick={() => void handleConnectTherapist(t, 'voice')}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                        <span>{isBusy ? 'Connecting...' : 'Voice Call'}</span>
                      </button>
                    )}
                    {t.supportsVideo && (
                      <button
                        type="button"
                        disabled={!t.isAvailableNow || isBusy}
                        onClick={() => void handleConnectTherapist(t, 'video')}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 disabled:cursor-not-allowed text-white dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Connecting...' : 'Video Call'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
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
    </div>
  );
}
