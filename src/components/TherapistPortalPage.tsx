import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  FlaskConical,
  Lock,
  Phone,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import { ThemeToggle } from './ThemeToggle';
import { TherapistApplyForm } from './TherapistApplyForm';
import { TherapistCallRoom } from './TherapistCallRoom';
import { UpiQrCard } from './UpiQrCard';
import {
  COMMUNICATION_TONE_OPTIONS,
  isValidUpiId,
  normalizeUpiId,
  PRACTICE_TYPE_LABELS,
  RECURRING_DAYS_OF_WEEK,
  RECURRING_TIME_SLOTS,
  STILLMIND_PLATFORM_FEE_PERCENT,
  TEST_SANDBOX_FEE_PRESETS_INR,
  THERAPY_APPROACH_OPTIONS,
  type CommunicationToneOption,
  type PlatformPaymentSettings,
  type RecurringCadence,
  type RecurringChannel,
  type TherapistConnectionInfo,
  type TherapistDeskClientSummary,
  type TherapistEarningsSummary,
  type TherapistReview,
  type TherapistSelfProfile,
  type TherapyApproachId,
} from '../shared/therapists';

interface TherapistPortalPageProps {
  initialSection?: 'apply' | 'desk';
  therapistToken: string | null;
  onSaveTherapistToken: (token: string) => void;
  onNavigateHome: () => void;
  onNavigateSection: (section: 'apply' | 'desk') => void;
  onSwitchToClientView?: () => void;
  onTherapistOnlineChange?: (isOnline: boolean) => void;
}

type DeskWorkspaceTab = 'incoming' | 'schedule' | 'clients' | 'payments';

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

const NO_USER_TOKEN = async () => null;
const ACTIVE_THERAPIST_CALL_STORAGE_KEY = 'stillmind_active_therapist_call_v1';

function loadStoredTherapistCall(): TherapistConnectionInfo | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_THERAPIST_CALL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TherapistConnectionInfo;
    return parsed?.roomCode ? parsed : null;
  } catch {
    return null;
  }
}

function saveStoredTherapistCall(conn: TherapistConnectionInfo | null): void {
  try {
    if (!conn) {
      window.sessionStorage.removeItem(ACTIVE_THERAPIST_CALL_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      ACTIVE_THERAPIST_CALL_STORAGE_KEY,
      JSON.stringify(conn)
    );
  } catch {
    // Ignore storage restriction
  }
}

export function TherapistPortalPage({
  initialSection = 'apply',
  therapistToken,
  onSaveTherapistToken,
  onNavigateHome,
  onNavigateSection,
  onSwitchToClientView,
  onTherapistOnlineChange,
}: TherapistPortalPageProps) {
  const [section, setSection] = useState<'apply' | 'desk'>(initialSection);
  const [deskTab, setDeskTab] = useState<DeskWorkspaceTab>('incoming');
  const [myProfile, setMyProfile] = useState<TherapistSelfProfile | null>(null);
  const [loadingDesk, setLoadingDesk] = useState(false);
  const [deskError, setDeskError] = useState<string | null>(null);
  const [deskNotice, setDeskNotice] = useState<string | null>(null);
  const [incomingCalls, setIncomingCalls] = useState<TherapistConnectionInfo[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [activeCall, setActiveCall] = useState<TherapistConnectionInfo | null>(() =>
    initialSection === 'desk' ? loadStoredTherapistCall() : null
  );
  const [myReviews, setMyReviews] = useState<TherapistReview[]>([]);
  const [earnings, setEarnings] = useState<TherapistEarningsSummary | null>(null);

  // Payment & strict UPI QR controls
  const [customFeeInput, setCustomFeeInput] = useState<string>('0');
  const [upiIdInput, setUpiIdInput] = useState<string>('');
  const [paymentSettingsError, setPaymentSettingsError] = useState<string | null>(null);
  const [paymentSettingsBanner, setPaymentSettingsBanner] = useState<string | null>(null);
  const [deskQrPreview, setDeskQrPreview] = useState<{
    upiId: string;
    amountInr: number;
    upiUri: string;
    qrDataUrl: string;
  } | null>(null);
  const [loadingQrPreview, setLoadingQrPreview] = useState(false);
  const [platformSettings, setPlatformSettings] =
    useState<PlatformPaymentSettings | null>(null);
  const [settlingPayouts, setSettlingPayouts] = useState(false);
  const [payoutBanner, setPayoutBanner] = useState<string | null>(null);
  const [allowTestTherapistMode, setAllowTestTherapistMode] = useState(false);
  const [activatingSandbox, setActivatingSandbox] = useState(false);

  // Client Continuity (Case Notes, AI Care Plan, Recurring Appointment Scheduling)
  const [deskClients, setDeskClients] = useState<TherapistDeskClientSummary[]>([]);
  const [selectedClientKey, setSelectedClientKey] = useState<string>('');
  const [careTone, setCareTone] = useState<CommunicationToneOption>('warm_validating');
  const [careGuidanceSummary, setCareGuidanceSummary] = useState('');
  const [careThemesSolutions, setCareThemesSolutions] = useState('');
  const [careCopingInput, setCareCopingInput] = useState('');
  const [careTopicsAvoid, setCareTopicsAvoid] = useState('');
  const [carePlanActive, setCarePlanActive] = useState(true);
  const [savingCarePlan, setSavingCarePlan] = useState(false);
  const [carePlanBanner, setCarePlanBanner] = useState<string | null>(null);
  const [carePlanError, setCarePlanError] = useState<string | null>(null);

  const [clientWorkspaceTab, setClientWorkspaceTab] = useState<'care_plan' | 'clinical_notes'>(
    'clinical_notes'
  );
  const [clinicalHistory, setClinicalHistory] = useState('');
  const [clinicalTriggers, setClinicalTriggers] = useState('');
  const [clinicalProgress, setClinicalProgress] = useState('');
  const [clinicalNextFocus, setClinicalNextFocus] = useState('');
  const [clinicalSafetyFlag, setClinicalSafetyFlag] = useState(false);
  const [clinicalSafetyNote, setClinicalSafetyNote] = useState('');
  const [clinicalAttested, setClinicalAttested] = useState(true);
  const [savingClinicalNote, setSavingClinicalNote] = useState(false);
  const [clinicalBanner, setClinicalBanner] = useState<string | null>(null);
  const [clinicalError, setClinicalError] = useState<string | null>(null);

  // Recurring Appointment Scheduling state
  const [schedCadence, setSchedCadence] = useState<RecurringCadence>('weekly');
  const [schedDay, setSchedDay] = useState<string>('Tuesday');
  const [schedTime, setSchedTime] = useState<string>('5:00 PM');
  const [schedChannel, setSchedChannel] = useState<RecurringChannel>('video');
  const [schedGoals, setSchedGoals] = useState('');
  const [schedContactNote, setSchedContactNote] = useState('');
  const [schedChemistryDone, setSchedChemistryDone] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleBanner, setScheduleBanner] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const deskWsRef = useRef<WebSocket | null>(null);
  const sentOfflineBeaconRef = useRef(false);
  const expiredRefreshKeyRef = useRef<string>('');

  const syncSelectedClientForms = useCallback((client: TherapistDeskClientSummary | null) => {
    if (!client) return;
    const plan = client.carePlan;
    setCareTone(plan?.communicationTone ?? 'warm_validating');
    setCareGuidanceSummary(plan?.sessionGuidanceSummary ?? '');
    setCareThemesSolutions(plan?.keyThemesAndSolutions ?? '');
    setCareCopingInput(
      plan?.copingExercises?.length ? plan.copingExercises.join('\n') : ''
    );
    setCareTopicsAvoid(plan?.topicsToAvoid ?? '');
    setCarePlanActive(plan ? plan.isActive : true);

    const note = client.clinicalNote;
    setClinicalHistory(note?.presentingHistory ?? '');
    setClinicalTriggers(note?.triggersAndPatterns ?? '');
    setClinicalProgress(note?.progressNotes ?? '');
    setClinicalNextFocus(note?.nextSessionFocus ?? '');
    setClinicalSafetyFlag(Boolean(note?.safetyFlag));
    setClinicalSafetyNote(note?.safetyFlagNote ?? '');
    setClinicalAttested(note ? note.confidentialityAttested : true);

    setSchedCadence(client.recurringCadence || 'weekly');
    setSchedDay(client.recurringDay || 'Tuesday');
    setSchedTime(client.recurringTime || '5:00 PM');
    setSchedChannel(client.preferredChannel || 'video');
    setSchedGoals(client.highLevelGoals || '');
    setSchedContactNote(client.whatsappOrPhoneNote || '');
    setSchedChemistryDone(Boolean(client.chemistryCallCompleted));
  }, []);

  useEffect(() => {
    onTherapistOnlineChange?.(Boolean(myProfile?.isAvailableNow));
    if (myProfile?.isAvailableNow) {
      sentOfflineBeaconRef.current = false;
    }
  }, [myProfile?.isAvailableNow, onTherapistOnlineChange]);

  useEffect(() => {
    if (myProfile) {
      setCustomFeeInput(String(myProfile.sessionFeeInr));
      setUpiIdInput(myProfile.upiId ?? '');
    }
  }, [myProfile?.sessionFeeInr, myProfile?.upiId]);

  useEffect(() => {
    if (section !== 'desk') return;
    let active = true;
    fetch('/api/platform-payment-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.settings) {
          setPlatformSettings(d.settings as PlatformPaymentSettings);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [section]);

  // Strict server QR generation synced to normalized valid UPI ID and current fee
  const parsedDraftFee = Math.max(
    0,
    Math.min(25000, Math.round(Number(customFeeInput) || 0))
  );
  const normalizedDraftUpi = normalizeUpiId(upiIdInput);
  const draftUpiValid = isValidUpiId(normalizedDraftUpi);
  const activeQrUpiId = draftUpiValid
    ? normalizedDraftUpi
    : normalizeUpiId(myProfile?.upiId || '');
  const activeQrAmount = Number.isFinite(Number(customFeeInput))
    ? parsedDraftFee
    : myProfile?.sessionFeeInr ?? 0;

  useEffect(() => {
    if (section !== 'desk' || !myProfile || !therapistToken || !isValidUpiId(activeQrUpiId)) {
      setDeskQrPreview(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingQrPreview(true);
      try {
        const res = await fetch('/api/therapists/me/upi-qr', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            'X-Therapist-Token': therapistToken,
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            upiId: activeQrUpiId,
            amountInr: activeQrAmount,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && data?.qrDataUrl && data?.upiUri) {
          setDeskQrPreview({
            upiId: data.upiId,
            amountInr: data.amountInr,
            upiUri: data.upiUri,
            qrDataUrl: data.qrDataUrl,
          });
        }
      } catch {
        // Fallback handled directly by UpiQrCard client QR generation
      } finally {
        if (!cancelled) setLoadingQrPreview(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [section, myProfile?.id, therapistToken, activeQrUpiId, activeQrAmount]);

  useEffect(() => {
    saveStoredTherapistCall(activeCall);
  }, [activeCall]);

  useEffect(() => {
    if (!activeCall || !therapistToken) return;
    let cancelled = false;
    const verifyRoom = async () => {
      try {
        const res = await fetch(
          `/api/therapist-connections/${encodeURIComponent(activeCall.roomCode)}`,
          {
            credentials: 'include',
            headers: {
              'X-Therapist-Token': therapistToken,
              'X-Requested-With': 'XMLHttpRequest',
            },
          }
        );
        if (cancelled) return;
        if (res.status === 404 || res.status === 403) {
          setActiveCall(null);
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data.connection?.status === 'ended' || data.connection?.status === 'missed') {
            setActiveCall(null);
          }
        }
      } catch {
        // Keep active call mounted if transient error
      }
    };
    void verifyRoom();
    return () => {
      cancelled = true;
    };
  }, [activeCall?.roomCode, therapistToken]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.allowTestTherapistMode === 'boolean') {
          setAllowTestTherapistMode(data.allowTestTherapistMode);
        }
      })
      .catch(() => {
        // Ignore health probe error
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const switchSection = (next: 'apply' | 'desk') => {
    setSection(next);
    onNavigateSection(next);
  };

  const loadMyTherapistProfile = useCallback(async () => {
    if (!therapistToken) {
      setMyProfile(null);
      setIncomingCalls([]);
      setLoadingDesk(false);
      return;
    }

    setLoadingDesk(true);
    setDeskError(null);
    try {
      const headers: Record<string, string> = {
        'X-Therapist-Token': therapistToken,
        'X-Requested-With': 'XMLHttpRequest',
      };
      const res = await fetch('/api/therapists/me', {
        credentials: 'include',
        headers,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load Therapist Desk.');
      }
      setMyProfile(data.therapist ?? null);

      if (data.therapist) {
        const [incRes, revRes, earnRes, careRes] = await Promise.all([
          fetch('/api/therapists/me/incoming', {
            credentials: 'include',
            headers,
          }),
          fetch(`/api/therapists/${data.therapist.id}/reviews`),
          fetch('/api/therapists/me/earnings', {
            credentials: 'include',
            headers,
          }),
          fetch('/api/therapists/me/care-plans', {
            credentials: 'include',
            headers,
          }),
        ]);
        if (incRes.ok) {
          const incData = await incRes.json();
          setIncomingCalls(
            Array.isArray(incData.connections) ? incData.connections : []
          );
        }
        if (revRes.ok) {
          const revData = await revRes.json();
          setMyReviews(Array.isArray(revData.reviews) ? revData.reviews : []);
        }
        if (earnRes.ok) {
          const earnData = await earnRes.json();
          setEarnings(earnData.earnings ?? null);
        }
        if (careRes.ok) {
          const careData = await careRes.json();
          const clients: TherapistDeskClientSummary[] = Array.isArray(
            careData.clients
          )
            ? careData.clients
            : [];
          setDeskClients(clients);
          if (clients.length > 0) {
            setSelectedClientKey((prev) => {
              const matched =
                clients.find(
                  (c) => `${c.clientUserId ?? ''}|${c.lastRoomCode}` === prev
                ) ?? clients[0];
              syncSelectedClientForms(matched);
              return `${matched.clientUserId ?? ''}|${matched.lastRoomCode}`;
            });
          }
        }
      }
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to load Therapist Desk.'
      );
    } finally {
      setLoadingDesk(false);
    }
  }, [therapistToken, syncSelectedClientForms]);

  useEffect(() => {
    if (section === 'desk' && !activeCall) {
      void loadMyTherapistProfile();
    }
  }, [section, activeCall, loadMyTherapistProfile]);

  useEffect(() => {
    if (section !== 'desk' || !myProfile || !therapistToken || activeCall) {
      if (deskWsRef.current) {
        try {
          deskWsRef.current.close();
        } catch {
          // Ignore
        }
        deskWsRef.current = null;
      }
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/therapist-call`);
    deskWsRef.current = ws;
    let wsPingTimer: number | null = null;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'therapist_listen',
          idToken: '',
          therapistToken,
        })
      );
      wsPingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'incoming_snapshot' && Array.isArray(msg.connections)) {
          setIncomingCalls(msg.connections);
        } else if (msg.type === 'incoming_call' && msg.connection) {
          setDeskNotice(null);
          setIncomingCalls((prev) => [
            msg.connection,
            ...prev.filter((c) => c.roomCode !== msg.connection.roomCode),
          ]);
        } else if (msg.type === 'call_expired' && msg.roomCode) {
          setIncomingCalls((prev) =>
            prev.filter((c) => c.roomCode !== msg.roomCode)
          );
          setDeskNotice(
            'An unanswered client call request expired after 10 minutes and any held escrow payment was automatically refunded.'
          );
          fetch('/api/therapists/me/earnings', {
            credentials: 'include',
            headers: {
              'X-Therapist-Token': therapistToken,
              'X-Requested-With': 'XMLHttpRequest',
            },
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.earnings) setEarnings(d.earnings);
            })
            .catch(() => undefined);
        } else if (msg.type === 'call_ended' && msg.roomCode) {
          setIncomingCalls((prev) =>
            prev.filter((c) => c.roomCode !== msg.roomCode)
          );
        }
      } catch {
        // Ignore malformed WS message
      }
    };

    return () => {
      if (wsPingTimer !== null) {
        window.clearInterval(wsPingTimer);
      }
      try {
        ws.close();
      } catch {
        // Ignore
      }
      deskWsRef.current = null;
    };
  }, [section, myProfile, therapistToken, activeCall]);

  // 1-second live countdown tick for 10-minute Answer Call window
  useEffect(() => {
    const waitingCalls = incomingCalls.filter(
      (c) => c.status === 'waiting' && c.expiresAt
    );
    if (waitingCalls.length === 0) return;

    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const justExpired = waitingCalls.find((c) => {
        const exp = c.expiresAt ? Date.parse(c.expiresAt) : NaN;
        return Number.isFinite(exp) && exp <= now;
      });
      if (justExpired && expiredRefreshKeyRef.current !== justExpired.roomCode) {
        expiredRefreshKeyRef.current = justExpired.roomCode;
        void loadMyTherapistProfile();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [incomingCalls, loadMyTherapistProfile]);

  // Therapist heartbeat (every 15s) while Online on Desk
  useEffect(() => {
    if (!myProfile?.isAvailableNow || !therapistToken || activeCall) return;
    const sendHeartbeat = () => {
      fetch('/api/therapists/me/heartbeat', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
        },
        body: JSON.stringify({ therapistToken }),
      }).catch(() => undefined);
    };
    sendHeartbeat();
    const id = window.setInterval(sendHeartbeat, 15000);
    return () => window.clearInterval(id);
  }, [myProfile?.isAvailableNow, therapistToken, activeCall]);

  // Automatic Offline / Not Available on tab or browser close (pagehide + beforeunload)
  useEffect(() => {
    if (!myProfile?.isAvailableNow || !therapistToken) return;
    const sendOfflineBeacon = () => {
      if (sentOfflineBeaconRef.current) return;
      sentOfflineBeaconRef.current = true;
      if (navigator.sendBeacon) {
        try {
          navigator.sendBeacon(
            '/api/therapists/me/offline',
            new Blob([JSON.stringify({ therapistToken })], {
              type: 'application/json',
            })
          );
          return;
        } catch {
          // Fall through to keepalive fetch
        }
      }
      fetch('/api/therapists/me/offline', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
        },
        body: JSON.stringify({ therapistToken }),
      }).catch(() => undefined);
    };

    window.addEventListener('pagehide', sendOfflineBeacon);
    window.addEventListener('beforeunload', sendOfflineBeacon);
    return () => {
      window.removeEventListener('pagehide', sendOfflineBeacon);
      window.removeEventListener('beforeunload', sendOfflineBeacon);
    };
  }, [myProfile?.isAvailableNow, therapistToken]);

  const handleUpdateAvailability = async (patch: {
    isAvailableNow?: boolean;
    supportsVideo?: boolean;
    supportsVoice?: boolean;
    sessionFeeInr?: number;
    offersDiscoveryCall?: boolean;
    upiId?: string;
    therapyApproaches?: TherapyApproachId[];
  }) => {
    if (!myProfile || !therapistToken || updatingAvailability) return false;
    setUpdatingAvailability(true);
    setDeskError(null);
    try {
      const res = await fetch('/api/therapists/me/availability', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not update availability.');
      }
      if (data.therapist) {
        setMyProfile(data.therapist);
      }
      return true;
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to update availability.'
      );
      return false;
    } finally {
      setUpdatingAvailability(false);
    }
  };

  const handleSavePaymentAndUpi = async (overrideFee?: number) => {
    if (!myProfile || !therapistToken || updatingAvailability) return;
    setPaymentSettingsError(null);
    setPaymentSettingsBanner(null);

    const parsedFee = Math.max(
      0,
      Math.min(
        25000,
        Math.round(
          typeof overrideFee === 'number' ? overrideFee : Number(customFeeInput) || 0
        )
      )
    );
    const normalizedUpi = normalizeUpiId(upiIdInput);
    if (!isValidUpiId(normalizedUpi)) {
      setPaymentSettingsError(
        'Please enter a valid UPI ID (for example: ananya@okaxis or name@upi) so StillMind can generate your exact QR code.'
      );
      return;
    }

    setCustomFeeInput(String(parsedFee));
    setUpiIdInput(normalizedUpi);
    const ok = await handleUpdateAvailability({
      sessionFeeInr: parsedFee,
      upiId: normalizedUpi,
    });
    if (ok) {
      setPaymentSettingsBanner(
        parsedFee > 0
          ? `Saved UPI ID (${normalizedUpi}) and live fee ₹${parsedFee}. Client payment QR updated immediately.`
          : `Saved UPI ID (${normalizedUpi}) and ₹0 (Free / Sliding) rate.`
      );
      window.setTimeout(() => setPaymentSettingsBanner(null), 4500);
    }
  };

  const selectedDeskClient =
    deskClients.find(
      (c) => `${c.clientUserId ?? ''}|${c.lastRoomCode}` === selectedClientKey
    ) ?? deskClients[0] ?? null;

  const handleSelectCareClient = (client: TherapistDeskClientSummary) => {
    const key = `${client.clientUserId ?? ''}|${client.lastRoomCode}`;
    setSelectedClientKey(key);
    setCarePlanBanner(null);
    setCarePlanError(null);
    setClinicalBanner(null);
    setClinicalError(null);
    setScheduleBanner(null);
    setScheduleError(null);
    syncSelectedClientForms(client);
  };

  const handleSaveRecurringAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile || !therapistToken || !selectedDeskClient || savingSchedule) return;
    setScheduleBanner(null);
    setScheduleError(null);

    if (!selectedDeskClient.hasSignedInAccount || !selectedDeskClient.clientUserId) {
      setScheduleError(
        'This caller joined as a guest without signing in. Recurring weekly appointments can be scheduled once the client signs into their StillMind account.'
      );
      return;
    }

    setSavingSchedule(true);
    try {
      const res = await fetch('/api/therapists/me/appointments', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          clientUserId: selectedDeskClient.clientUserId,
          recurringDay: schedDay,
          recurringTime: schedTime,
          recurringCadence: schedCadence,
          preferredChannel: schedChannel,
          highLevelGoals: schedGoals.trim(),
          whatsappOrPhoneNote: schedContactNote.trim(),
          chemistryCallCompleted: schedChemistryDone,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save recurring appointment.');
      }

      if (data.appointment) {
        const appt = data.appointment as {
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
        setDeskClients((prev) =>
          prev.map((c) =>
            c.clientUserId === appt.clientUserId
              ? {
                  ...c,
                  recurringDay: appt.recurringDay,
                  recurringTime: appt.recurringTime,
                  recurringCadence: appt.recurringCadence,
                  preferredChannel: appt.preferredChannel,
                  recurringSummary: appt.recurringSummary,
                  highLevelGoals: appt.highLevelGoals,
                  whatsappOrPhoneNote: appt.whatsappOrPhoneNote,
                  chemistryCallCompleted: appt.chemistryCallCompleted,
                }
              : c
          )
        );
        setScheduleBanner(
          `Scheduled ${selectedDeskClient.clientAlias}: ${appt.recurringSummary}. Synced automatically to the client's Kept Therapist panel.`
        );
        window.setTimeout(() => setScheduleBanner(null), 5000);
      }
    } catch (err: unknown) {
      setScheduleError(
        err instanceof Error ? err.message : 'Unable to save appointment schedule.'
      );
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSaveClinicalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile || !therapistToken || !selectedDeskClient || savingClinicalNote) return;
    if (!clinicalAttested) {
      setClinicalError(
        'Please confirm confidentiality attestation before saving private clinical notes.'
      );
      return;
    }
    setSavingClinicalNote(true);
    setClinicalBanner(null);
    setClinicalError(null);
    try {
      const res = await fetch('/api/therapists/me/clinical-notes', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          clientUserId: selectedDeskClient.clientUserId,
          roomCode: selectedDeskClient.lastRoomCode,
          clientAlias: selectedDeskClient.clientAlias,
          presentingHistory: clinicalHistory.trim(),
          triggersAndPatterns: clinicalTriggers.trim(),
          progressNotes: clinicalProgress.trim(),
          nextSessionFocus: clinicalNextFocus.trim(),
          safetyFlag: clinicalSafetyFlag,
          safetyFlagNote: clinicalSafetyFlag ? clinicalSafetyNote.trim() : '',
          confidentialityAttested: clinicalAttested,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save confidential clinical notes.');
      }
      if (data.clinicalNote) {
        setDeskClients((prev) =>
          prev.map((c) =>
            c.lastRoomCode === selectedDeskClient.lastRoomCode &&
            c.clientUserId === selectedDeskClient.clientUserId
              ? { ...c, clinicalNote: data.clinicalNote }
              : c
          )
        );
      }
      setClinicalBanner(
        `Saved encrypted therapist-only case notes for ${selectedDeskClient.clientAlias}. Clients and AI companions cannot read these notes.`
      );
      window.setTimeout(() => setClinicalBanner(null), 5000);
    } catch (err: unknown) {
      setClinicalError(
        err instanceof Error ? err.message : 'Unable to save confidential clinical notes.'
      );
    } finally {
      setSavingClinicalNote(false);
    }
  };

  const handleSaveClientCarePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile || !therapistToken || !selectedDeskClient || savingCarePlan) return;
    setSavingCarePlan(true);
    setCarePlanBanner(null);
    setCarePlanError(null);
    try {
      const copingExercises = careCopingInput
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      const res = await fetch('/api/therapists/me/care-plans', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          clientUserId: selectedDeskClient.clientUserId,
          roomCode: selectedDeskClient.lastRoomCode,
          clientAlias: selectedDeskClient.clientAlias,
          communicationTone: careTone,
          sessionGuidanceSummary: careGuidanceSummary.trim(),
          keyThemesAndSolutions: careThemesSolutions.trim(),
          copingExercises,
          topicsToAvoid: careTopicsAvoid.trim(),
          isActive: carePlanActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save client AI care plan.');
      }
      if (data.carePlan) {
        setDeskClients((prev) =>
          prev.map((c) =>
            c.lastRoomCode === selectedDeskClient.lastRoomCode &&
            c.clientUserId === selectedDeskClient.clientUserId
              ? { ...c, carePlan: data.carePlan }
              : c
          )
        );
      }
      setCarePlanBanner(
        selectedDeskClient.hasSignedInAccount
          ? `Saved between-session AI guidance for ${selectedDeskClient.clientAlias}. Their AI companion will follow this automatically.`
          : `Saved guidance notes for ${selectedDeskClient.clientAlias}. Once they sign into StillMind, their AI companion will follow this automatically.`
      );
      window.setTimeout(() => setCarePlanBanner(null), 5000);
    } catch (err: unknown) {
      setCarePlanError(
        err instanceof Error ? err.message : 'Unable to save client AI care plan.'
      );
    } finally {
      setSavingCarePlan(false);
    }
  };

  const handleSettlePayouts = async () => {
    if (!myProfile || !therapistToken || settlingPayouts) return;
    setSettlingPayouts(true);
    setDeskError(null);
    setPayoutBanner(null);
    try {
      const res = await fetch('/api/therapists/me/payouts/settle', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not settle payouts.');
      }
      if (data.summary) {
        setEarnings(data.summary);
      }
      setPayoutBanner(
        data.settledCount > 0
          ? `Settled ${data.settledCount} completed session${data.settledCount === 1 ? '' : 's'} (₹${data.settledAmountInr} net) to your payout account.`
          : 'No pending captured earnings to settle right now.'
      );
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to settle payouts.'
      );
    } finally {
      setSettlingPayouts(false);
    }
  };

  const handleOpenSandboxDesk = async () => {
    if (!allowTestTherapistMode || activatingSandbox) return;
    setActivatingSandbox(true);
    setDeskError(null);
    try {
      const res = await fetch('/api/therapists/sandbox/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start Test Therapist Desk.');
      }
      if (data.therapistToken) {
        onSaveTherapistToken(data.therapistToken);
      }
      if (data.therapist) {
        setMyProfile(data.therapist);
      }
      switchSection('desk');
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to enter sandbox mode.'
      );
    } finally {
      setActivatingSandbox(false);
    }
  };

  const scheduledClients = deskClients.filter((c) => Boolean(c.recurringSummary));
  const hasUnsavedPaymentChanges = Boolean(
    myProfile &&
      (normalizeUpiId(upiIdInput) !== normalizeUpiId(myProfile.upiId || '') ||
        parsedDraftFee !== myProfile.sessionFeeInr)
  );
  const topUrgentCall = incomingCalls[0] ?? null;
  const topUrgentRemainingSec =
    topUrgentCall?.status === 'waiting' && topUrgentCall.expiresAt
      ? Math.max(0, Math.ceil((Date.parse(topUrgentCall.expiresAt) - nowMs) / 1000))
      : null;

  return (
    <div className="min-h-screen bg-[#F7F9FC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Three-zone Top Navigation Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 sm:gap-8 border-b border-slate-200 dark:border-slate-800/70">
        <button
          type="button"
          onClick={onNavigateHome}
          aria-label="Back to StillMind Home"
          className="whitespace-nowrap shrink-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600 dark:focus-visible:outline-[#5EEAD4]"
        >
          <StillMindLogo size="md" />
        </button>

        <nav
          aria-label="Therapist portal navigation"
          className="order-3 sm:order-2 w-full sm:w-auto flex items-center gap-6 text-sm font-medium overflow-x-auto snap-x no-scrollbar"
        >
          <button
            type="button"
            onClick={() => switchSection('apply')}
            className={`whitespace-nowrap shrink-0 snap-start transition-colors cursor-pointer pb-1 border-b-2 ${
              section === 'apply'
                ? 'text-teal-700 border-teal-700 dark:text-[#5EEAD4] dark:border-[#5EEAD4]'
                : 'text-slate-600 border-transparent hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Application
          </button>
          <button
            type="button"
            onClick={() => switchSection('desk')}
            className={`whitespace-nowrap shrink-0 snap-start transition-colors cursor-pointer pb-1 border-b-2 ${
              section === 'desk'
                ? 'text-teal-700 border-teal-700 dark:text-[#5EEAD4] dark:border-[#5EEAD4]'
                : 'text-slate-600 border-transparent hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Therapist Desk
          </button>
        </nav>

        <div className="order-2 sm:order-3 flex items-center gap-2.5 shrink-0">
          <ThemeToggle compact />
          <button
            type="button"
            onClick={onNavigateHome}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-[#172033] text-xs sm:text-sm font-medium dark:text-slate-200 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
        {activeCall ? (
          <TherapistCallRoom
            connection={activeCall}
            role="therapist"
            getIdToken={NO_USER_TOKEN}
            therapistToken={therapistToken}
            onCallEnded={(reason) => {
              setActiveCall(null);
              if (reason === 'expired') {
                setDeskNotice(
                  'That call request expired after the 10-minute answer window and was automatically refunded.'
                );
              }
              void loadMyTherapistProfile();
            }}
          />
        ) : section === 'apply' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-8">
              <div>
                <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4] mb-2">
                  Independent Therapist Portal
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight leading-tight text-balance">
                  Apply as a Freelance Therapist
                </h1>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 mt-3">
                  Join StillMind as an independent certified practitioner. Offer
                  15-minute discovery calls or full video and voice sessions with
                  automatic client reflection context.
                </p>
              </div>

              <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800/80 text-xs text-slate-700 dark:text-slate-300">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    01. Verified Credentials &amp; Licensing
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Clinical psychologists submit active RCI or state board
                    registration numbers. Counselors submit Master’s degrees and
                    supervised clinical hours.
                  </p>
                </div>
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    02. Strict Ethical &amp; Legal Standards
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Accept binding client confidentiality over automatically shared
                    reflection memories, continuity of care, and crisis duty of
                    care.
                  </p>
                </div>
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    03. Live Video &amp; Voice Sessions
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Toggle your live availability in Therapist Desk anytime you
                    are ready to accept direct client video or voice calls.
                  </p>
                </div>
              </div>

              {therapistToken && (
                <button
                  type="button"
                  onClick={() => switchSection('desk')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-teal-500/50 bg-white hover:bg-teal-50 text-teal-700 dark:border-[#5EEAD4]/50 dark:bg-[#121827] dark:hover:bg-[#172033] text-xs font-semibold dark:text-[#5EEAD4] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Stethoscope className="w-4 h-4" />
                  <span>Open Your Therapist Desk</span>
                </button>
              )}
            </div>

            <div className="lg:col-span-8">
              <TherapistApplyForm
                defaultEmail=""
                getIdToken={NO_USER_TOKEN}
                onApplied={(res) => {
                  onSaveTherapistToken(res.therapistToken);
                  setMyProfile(res.therapist);
                }}
                onOpenDesk={() => switchSection('desk')}
              />
            </div>
          </div>
        ) : (
          /* THERAPIST DESK VIEW */
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800/80">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight">
                  Therapist Desk
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Answer incoming client calls, schedule recurring appointments, manage confidential case notes, and configure your live UPI QR &amp; pricing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                {onSwitchToClientView && (
                  <button
                    type="button"
                    onClick={onSwitchToClientView}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-teal-600/40 bg-teal-50 hover:bg-teal-100 text-teal-800 dark:border-[#5EEAD4]/40 dark:bg-[#5EEAD4]/10 dark:hover:bg-[#5EEAD4]/15 text-xs font-semibold dark:text-[#5EEAD4] cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Switch to Client View</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchSection('apply')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-[#172033] text-xs font-medium dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
                  <span>Update Credentials</span>
                </button>
              </div>
            </div>

            {deskError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/35 px-4 py-3 text-xs dark:text-rose-200"
              >
                {deskError}
              </div>
            )}

            {deskNotice && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 border border-amber-300 text-amber-900 dark:bg-amber-500/10 dark:border-amber-400/40 px-4 py-3 text-xs dark:text-amber-200"
              >
                {deskNotice}
              </div>
            )}

            {loadingDesk ? (
              <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
                Loading your Therapist Desk...
              </div>
            ) : !myProfile ? (
              <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-8 sm:p-10 text-center space-y-5 shadow-xs dark:shadow-none">
                <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-700 dark:bg-[#161E31] dark:text-[#5EEAD4] mx-auto flex items-center justify-center">
                  <Stethoscope className="w-6 h-6" />
                </div>
                <div className="max-w-md mx-auto space-y-2">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Submit your therapist application first
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Once your clinical license or counseling credentials pass
                    verification, your Therapist Desk unlocks live availability
                    and incoming call queues here.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => switchSection('apply')}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Go to Application Form
                  </button>

                  {allowTestTherapistMode && (
                    <button
                      type="button"
                      disabled={activatingSandbox}
                      onClick={() => void handleOpenSandboxDesk()}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-amber-500/50 bg-amber-50 hover:bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <FlaskConical className="w-4 h-4" />
                      <span>
                        {activatingSandbox
                          ? 'Opening Sandbox...'
                          : 'Enter Test Therapist Desk (Sandbox)'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {myProfile.credentialStatus === 'test_sandbox' && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                    <div>
                      <span className="font-semibold">[Test Mode] Sandbox Therapist Active:</span>{' '}
                      Your friend or second tab can enable <strong>Test Therapist Mode</strong> in Client View and call or message you right now.
                    </div>
                  </div>
                )}

                {/* Practitioner Verification & Live Availability Card */}
                <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-xs dark:shadow-none">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {myProfile.credentialStatus === 'test_sandbox' ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-semibold">
                          <FlaskConical className="w-4 h-4" />
                          <span>[Test Mode] Sandbox Practitioner</span>
                        </span>
                      ) : myProfile.credentialStatus === 'verified_licensed' ||
                        myProfile.credentialStatus === 'verified_counselor' ? (
                        <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-[#5EEAD4] font-semibold">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {myProfile.credentialStatus === 'verified_licensed'
                              ? 'Verified Licensed Practitioner'
                              : 'Verified Counseling Practitioner'}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-semibold">
                          <ShieldAlert className="w-4 h-4" />
                          <span>Pending Credential Review</span>
                        </span>
                      )}
                      <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                        ·
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {myProfile.licenseNumber}
                      </span>
                      <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {myProfile.licenseBody}
                      </span>
                    </div>

                    <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                      {myProfile.fullName}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        {PRACTICE_TYPE_LABELS[myProfile.practiceType]} ·{' '}
                        {myProfile.qualification} · {myProfile.region}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {myProfile.sessionsCompleted} completed sessions
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>
                          {myProfile.averageRating !== null && myProfile.reviewCount > 0
                            ? `${myProfile.averageRating.toFixed(1)} (${myProfile.reviewCount} reviews)`
                            : 'No reviews yet'}
                        </span>
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={updatingAvailability}
                      onClick={() =>
                        void handleUpdateAvailability({
                          isAvailableNow: !myProfile.isAvailableNow,
                        })
                      }
                      className={`min-h-[42px] px-4.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        myProfile.isAvailableNow
                          ? 'bg-teal-700 text-white hover:bg-teal-600 dark:bg-[#5EEAD4] dark:text-[#0B0F19] dark:hover:bg-[#82F0DF]'
                          : 'bg-slate-100 text-slate-800 border border-slate-300 hover:border-slate-400 dark:bg-[#172033] dark:text-slate-200 dark:border-slate-700 dark:hover:border-slate-500'
                      }`}
                    >
                      {myProfile.isAvailableNow
                        ? 'Status: Available Now'
                        : 'Status: Offline (Go Online)'}
                    </button>

                    <button
                      type="button"
                      disabled={updatingAvailability}
                      onClick={() =>
                        void handleUpdateAvailability({
                          supportsVideo: !myProfile.supportsVideo,
                        })
                      }
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer whitespace-nowrap ${
                        myProfile.supportsVideo
                          ? 'border-violet-500 bg-violet-50 text-violet-900 dark:border-[#A78BFA]/60 dark:bg-[#A78BFA]/15 dark:text-slate-100'
                          : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#0B0F19] dark:text-slate-400'
                      }`}
                    >
                      Video {myProfile.supportsVideo ? 'On' : 'Off'}
                    </button>

                    <button
                      type="button"
                      disabled={updatingAvailability}
                      onClick={() =>
                        void handleUpdateAvailability({
                          supportsVoice: !myProfile.supportsVoice,
                        })
                      }
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer whitespace-nowrap ${
                        myProfile.supportsVoice
                          ? 'border-teal-500 bg-teal-50 text-teal-900 dark:border-[#5EEAD4]/60 dark:bg-[#5EEAD4]/15 dark:text-slate-100'
                          : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#0B0F19] dark:text-slate-400'
                      }`}
                    >
                      Voice {myProfile.supportsVoice ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>

                {/* Persistent Urgent Incoming Call Alert Strip (Always Visible Across All Tabs) */}
                {topUrgentCall && deskTab !== 'incoming' && (
                  <div
                    role="status"
                    className="rounded-2xl border border-teal-500/50 dark:border-[#5EEAD4]/50 bg-teal-50/90 dark:bg-[#5EEAD4]/[0.11] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs dark:shadow-none"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-teal-700 dark:bg-[#5EEAD4] text-white dark:text-[#0B0F19] flex items-center justify-center shrink-0">
                        {topUrgentCall.callMode === 'video' ? (
                          <Video className="w-4 h-4" />
                        ) : (
                          <Phone className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 text-xs">
                        <div className="font-semibold text-teal-950 dark:text-slate-100 flex flex-wrap items-center gap-2">
                          <span>
                            Incoming {topUrgentCall.callMode === 'video' ? 'Video' : 'Voice'} Call from{' '}
                            {topUrgentCall.clientAlias}
                          </span>
                          {topUrgentRemainingSec !== null && (
                            <span className="font-mono tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-[#0B0F19] border border-teal-400/50 text-teal-800 dark:text-[#5EEAD4]">
                              Answer within {formatCountdown(topUrgentRemainingSec)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-teal-900/80 dark:text-slate-300 mt-0.5">
                          {incomingCalls.length === 1
                            ? 'Client is waiting in the encrypted room right now.'
                            : `${incomingCalls.length} clients are currently waiting in your incoming call queue.`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={topUrgentRemainingSec === 0}
                        onClick={() => setActiveCall(topUrgentCall)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#0B0F19] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {topUrgentCall.callMode === 'video' ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : (
                          <Phone className="w-3.5 h-3.5" />
                        )}
                        <span>Answer Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeskTab('incoming')}
                        className="min-h-[38px] px-3.5 py-2 rounded-xl border border-teal-700/35 dark:border-[#5EEAD4]/40 bg-white/80 dark:bg-[#0B0F19]/80 text-teal-900 dark:text-[#5EEAD4] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        View Queue ({incomingCalls.length})
                      </button>
                    </div>
                  </div>
                )}

                {/* Dedicated Desk Workspace Tabs */}
                <div
                  role="tablist"
                  aria-label="Therapist Desk workspace sections"
                  className="flex items-center gap-2 overflow-x-auto snap-x no-scrollbar border-b border-slate-200 dark:border-slate-800 pb-3"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === 'incoming'}
                    onClick={() => setDeskTab('incoming')}
                    className={`snap-start min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      deskTab === 'incoming'
                        ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19]'
                        : 'bg-white dark:bg-[#101626] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Incoming Calls ({incomingCalls.length})</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === 'schedule'}
                    onClick={() => setDeskTab('schedule')}
                    className={`snap-start min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      deskTab === 'schedule'
                        ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#0B0F19]'
                        : 'bg-white dark:bg-[#101626] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>Schedule &amp; Appointments ({scheduledClients.length})</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === 'clients'}
                    onClick={() => setDeskTab('clients')}
                    className={`snap-start min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      deskTab === 'clients'
                        ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#0B0F19]'
                        : 'bg-white dark:bg-[#101626] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Clients &amp; Case Notes ({deskClients.length})</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === 'payments'}
                    onClick={() => setDeskTab('payments')}
                    className={`snap-start min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      deskTab === 'payments'
                        ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#0B0F19]'
                        : 'bg-white dark:bg-[#101626] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Payments &amp; UPI QR</span>
                  </button>
                </div>

                {/* SECTION 1: INCOMING CLIENT CALLS */}
                {deskTab === 'incoming' && (
                  <section
                    aria-label="Incoming Client Calls"
                    className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-4 shadow-xs dark:shadow-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                      <div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          Incoming Client Calls Queue
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          Clients ringing right now appear here with their 10-minute answer countdown, escrow confirmation, and shared reflection summary.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadMyTherapistProfile()}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 dark:border-slate-700/80 dark:bg-[#141B2D] dark:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Refresh Queue</span>
                      </button>
                    </div>

                    {incomingCalls.length === 0 ? (
                      <div className="py-10 text-center space-y-3">
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                          {myProfile.isAvailableNow
                            ? 'No clients are ringing right now. Keep this Desk tab open—new paid video, voice, and 15-minute Chemistry Calls appear here in real time.'
                            : 'You are currently Offline. Click "Status: Offline (Go Online)" above so clients can ring your Desk.'}
                        </p>
                        {!myProfile.isAvailableNow && (
                          <button
                            type="button"
                            disabled={updatingAvailability}
                            onClick={() =>
                              void handleUpdateAvailability({ isAvailableNow: true })
                            }
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] text-white dark:text-[#0B0F19] text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Go Online Now
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {incomingCalls.map((conn) => {
                          const expiresMs = conn.expiresAt ? Date.parse(conn.expiresAt) : NaN;
                          const remainingSec =
                            conn.status === 'waiting' && Number.isFinite(expiresMs)
                              ? Math.max(0, Math.ceil((expiresMs - nowMs) / 1000))
                              : null;
                          const urgentWindow =
                            remainingSec !== null && remainingSec <= 120;
                          return (
                            <div
                              key={conn.roomCode}
                              className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                            >
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  <span>{conn.clientAlias}</span>
                                  <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                                    ·
                                  </span>
                                  <span className="text-xs text-teal-700 dark:text-[#5EEAD4]">
                                    {conn.callMode === 'video'
                                      ? 'Video Call Request'
                                      : 'Voice Call Request'}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                                    ·
                                  </span>
                                  <span className="text-xs font-normal text-slate-600 dark:text-slate-400 tabular-nums">
                                    {conn.sharedMemorySnapshot?.reflections.length ?? 0}{' '}
                                    reflection cards attached
                                  </span>
                                  {remainingSec !== null && (
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold border tabular-nums ${
                                        urgentWindow
                                          ? 'bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-500/15 dark:border-rose-400/40 dark:text-rose-200'
                                          : 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/40 dark:text-amber-200'
                                      }`}
                                    >
                                      <Clock className="w-3 h-3" />
                                      <span>
                                        {remainingSec > 0
                                          ? `Answer within ${formatCountdown(remainingSec)}`
                                          : 'Expiring...'}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                {conn.sharedMemorySnapshot?.sessionIntent === 'chemistry_call' && (
                                  <p className="text-[11px] font-semibold text-violet-700 dark:text-[#A78BFA]">
                                    15-Min Chemistry Call · Vibe check &amp; high-level goals
                                  </p>
                                )}
                                {conn.sharedMemorySnapshot?.highLevelGoals && (
                                  <p className="text-xs text-slate-700 dark:text-slate-300">
                                    Goals: {conn.sharedMemorySnapshot.highLevelGoals}
                                  </p>
                                )}
                                {conn.sharedMemorySnapshot?.preferredContactNote && (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                    WhatsApp / phone preference:{' '}
                                    {conn.sharedMemorySnapshot.preferredContactNote}
                                  </p>
                                )}
                                {conn.sharedMemorySnapshot?.mindsetLabel && (
                                  <p className="text-xs text-slate-700 dark:text-slate-300">
                                    Mindset: {conn.sharedMemorySnapshot.mindsetLabel}
                                    {conn.sharedMemorySnapshot.primaryReason
                                      ? ` · ${conn.sharedMemorySnapshot.primaryReason}`
                                      : ''}
                                  </p>
                                )}
                                {conn.paymentSummary && (
                                  <div className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-[#5EEAD4]/10 border border-teal-300/60 dark:border-[#5EEAD4]/30 text-teal-800 dark:text-[#5EEAD4]">
                                    <Lock className="w-3 h-3" />
                                    <span>
                                      {conn.paymentSummary.grossAmountInr > 0
                                        ? `Escrow ₹${conn.paymentSummary.grossAmountInr} · Your Net ₹${conn.paymentSummary.therapistNetInr}`
                                        : '15-Min Chemistry Call (₹0)'}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-col sm:items-end gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={remainingSec === 0}
                                  onClick={() => setActiveCall(conn)}
                                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-600 disabled:opacity-50 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {conn.callMode === 'video' ? (
                                    <Video className="w-4 h-4" />
                                  ) : (
                                    <Phone className="w-4 h-4" />
                                  )}
                                  <span>
                                    {conn.callMode === 'video'
                                      ? 'Answer Video Call'
                                      : 'Answer Voice Call'}
                                  </span>
                                </button>
                                {conn.callMode === 'video' ? (
                                  <span className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">
                                    Therapist camera required on join
                                  </span>
                                ) : remainingSec !== null ? (
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Auto-refunds if unanswered in 10m
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* SECTION 2: SCHEDULE & RECURRING APPOINTMENTS */}
                {deskTab === 'schedule' && (
                  <section
                    aria-label="Schedule and Recurring Client Appointments"
                    className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-6 shadow-xs dark:shadow-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                      <div>
                        <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                          <CalendarClock className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
                          <span>Recurring Client Appointments &amp; Weekly Calendar</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          Assign or adjust weekly or biweekly session slots with clients who keep you as their dedicated therapist. Changes sync straight to the client’s dashboard.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadMyTherapistProfile()}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#141B2D] text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sync Clients</span>
                      </button>
                    </div>

                    {deskClients.length === 0 ? (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 py-8 text-center">
                        No matched clients yet. Once a client locks you as their dedicated therapist or connects with you, you can schedule recurring weekly appointments here.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                        {/* Left Column: Client Roster & Upcoming Recurring Slots */}
                        <div className="lg:col-span-5 space-y-3">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            Select Recurring Client ({deskClients.length})
                          </div>
                          <div className="space-y-2">
                            {deskClients.map((client) => {
                              const key = `${client.clientUserId ?? ''}|${client.lastRoomCode}`;
                              const active =
                                selectedDeskClient &&
                                `${selectedDeskClient.clientUserId ?? ''}|${selectedDeskClient.lastRoomCode}` ===
                                  key;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => handleSelectCareClient(client)}
                                  className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                                    active
                                      ? 'bg-violet-50 border-violet-500 dark:bg-[#A78BFA]/15 dark:border-[#A78BFA]'
                                      : 'bg-slate-50 dark:bg-[#131A2C] border-slate-200 dark:border-slate-800 hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {client.clientAlias}
                                    </span>
                                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                      {client.sessionsCount} session
                                      {client.sessionsCount === 1 ? '' : 's'}
                                    </span>
                                  </div>
                                  {client.recurringSummary ? (
                                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                                      <Calendar className="w-3 h-3 shrink-0" />
                                      <span>{client.recurringSummary}</span>
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {client.hasSignedInAccount
                                        ? 'No recurring slot set yet — click to schedule'
                                        : 'Guest session (needs signed-in account for recurring schedule)'}
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Right Column: Schedule Appointment Editor */}
                        {selectedDeskClient && (
                          <form
                            onSubmit={handleSaveRecurringAppointment}
                            className="lg:col-span-7 rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-5 space-y-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                              <div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  Schedule for {selectedDeskClient.clientAlias}
                                </div>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                  {selectedDeskClient.chemistryCallCompleted
                                    ? '15-min Chemistry Call completed · Recurring full sessions'
                                    : 'Chemistry Call stage or direct recurring slot'}
                                </p>
                              </div>
                              {selectedDeskClient.recurringSummary && (
                                <span className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                                  Current: {selectedDeskClient.recurringSummary}
                                </span>
                              )}
                            </div>

                            {!selectedDeskClient.hasSignedInAccount && (
                              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                                Guest session — recurring appointments require the client to be signed into a StillMind account so they retain their schedule across visits.
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="desk-sched-cadence"
                                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                                >
                                  Cadence
                                </label>
                                <select
                                  id="desk-sched-cadence"
                                  value={schedCadence}
                                  onChange={(e) =>
                                    setSchedCadence(e.target.value as RecurringCadence)
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  <option value="weekly">Every week</option>
                                  <option value="biweekly">Every 2 weeks</option>
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="desk-sched-day"
                                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                                >
                                  Day of Week
                                </label>
                                <select
                                  id="desk-sched-day"
                                  value={schedDay}
                                  onChange={(e) => setSchedDay(e.target.value)}
                                  className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  {RECURRING_DAYS_OF_WEEK.map((day) => (
                                    <option key={day} value={day}>
                                      {day}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="desk-sched-time"
                                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                                >
                                  Session Time Slot
                                </label>
                                <select
                                  id="desk-sched-time"
                                  value={schedTime}
                                  onChange={(e) => setSchedTime(e.target.value)}
                                  className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  {RECURRING_TIME_SLOTS.map((slot) => (
                                    <option key={slot} value={slot}>
                                      {slot}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="desk-sched-channel"
                                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                                >
                                  Session Channel
                                </label>
                                <select
                                  id="desk-sched-channel"
                                  value={schedChannel}
                                  onChange={(e) =>
                                    setSchedChannel(e.target.value as RecurringChannel)
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  <option value="video">Video Call</option>
                                  <option value="voice">Voice Call</option>
                                  <option value="whatsapp_phone">WhatsApp / Phone</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="desk-sched-goals"
                                className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                              >
                                High-Level Shared Session Goals
                              </label>
                              <input
                                id="desk-sched-goals"
                                type="text"
                                maxLength={500}
                                value={schedGoals}
                                onChange={(e) => setSchedGoals(e.target.value)}
                                placeholder="e.g., Weekly stress check-in, work boundary confidence, sleep pacing"
                                className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="desk-sched-contact"
                                className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                              >
                                Appointment / WhatsApp / Phone Reminder Note
                              </label>
                              <input
                                id="desk-sched-contact"
                                type="text"
                                maxLength={150}
                                value={schedContactNote}
                                onChange={(e) => setSchedContactNote(e.target.value)}
                                placeholder="Optional scheduling note visible to this client"
                                className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                              />
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={schedChemistryDone}
                                onChange={(e) => setSchedChemistryDone(e.target.checked)}
                                className="h-4 w-4 accent-teal-600 dark:accent-[#5EEAD4]"
                              />
                              <span>
                                Mark 15-min Chemistry Call completed for this client
                              </span>
                            </label>

                            {scheduleError && (
                              <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                                {scheduleError}
                              </p>
                            )}
                            {scheduleBanner && (
                              <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                                {scheduleBanner}
                              </p>
                            )}

                            <div className="flex justify-end pt-1">
                              <button
                                type="submit"
                                disabled={savingSchedule || !selectedDeskClient.hasSignedInAccount}
                                className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                <span>
                                  {savingSchedule
                                    ? 'Saving Appointment...'
                                    : `Save Appointment for ${selectedDeskClient.clientAlias}`}
                                </span>
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {/* SECTION 3: CLIENTS, CASE NOTES, AI CARE PLAN & REVIEWS */}
                {deskTab === 'clients' && (
                  <div className="space-y-6">
                    <section
                      aria-label="Client Continuity: Confidential Case Notes & AI Care Plan"
                      className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-5 shadow-xs dark:shadow-none"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                        <div>
                          <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                            <FileText className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                            <span>Client Data: Confidential Case Notes &amp; AI Care Plan</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Keep private clinical case notes so you pick up right where you left off each week, and configure how each client’s between-session AI stays aligned.
                          </p>
                        </div>
                      </div>

                      {deskClients.length === 0 ? (
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 py-5 text-center">
                          No connected clients yet. Once a client books a Chemistry Call or recurring session with you, their client data, confidential case notes, and AI Care Plan appear here.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center gap-2">
                            {deskClients.map((client) => {
                              const key = `${client.clientUserId ?? ''}|${client.lastRoomCode}`;
                              const active =
                                selectedDeskClient &&
                                `${selectedDeskClient.clientUserId ?? ''}|${selectedDeskClient.lastRoomCode}` ===
                                  key;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => handleSelectCareClient(client)}
                                  className={`min-h-[38px] px-3.5 py-2 rounded-xl border text-xs font-medium text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#050507] font-semibold'
                                      : 'bg-slate-50 dark:bg-[#131A2C] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <span>{client.clientAlias}</span>
                                  {client.recurringSummary && (
                                    <span
                                      className={`ml-1.5 text-[10px] ${
                                        active
                                          ? 'text-white/90 dark:text-[#050507]/85'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      · {client.recurringSummary}
                                    </span>
                                  )}
                                  {client.clinicalNote && (
                                    <span
                                      className={`ml-1.5 text-[10px] ${
                                        active
                                          ? 'text-white/90 dark:text-[#050507]/85'
                                          : 'text-teal-700 dark:text-[#5EEAD4]'
                                      }`}
                                    >
                                      · Notes saved
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          {selectedDeskClient && (
                            <div className="space-y-4">
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 px-4 py-3">
                                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2">
                                    <span>{selectedDeskClient.clientAlias}</span>
                                    <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                      · {selectedDeskClient.sessionsCount} session
                                      {selectedDeskClient.sessionsCount === 1 ? '' : 's'} together
                                      {selectedDeskClient.chemistryCallCompleted
                                        ? ' · Chemistry Call completed'
                                        : ' · Chemistry stage'}
                                    </span>
                                  </div>
                                  {selectedDeskClient.recurringSummary && (
                                    <div className="flex items-center gap-1.5 text-[11px] text-teal-700 dark:text-[#5EEAD4] font-medium">
                                      <Calendar className="w-3.5 h-3.5" />
                                      <span>Recurring slot: {selectedDeskClient.recurringSummary}</span>
                                    </div>
                                  )}
                                </div>

                                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setClientWorkspaceTab('clinical_notes')}
                                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                                      clientWorkspaceTab === 'clinical_notes'
                                        ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#050507] font-semibold'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>Confidential Case Notes</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setClientWorkspaceTab('care_plan')}
                                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                                      clientWorkspaceTab === 'care_plan'
                                        ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#050507] font-semibold'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>Between-Session AI Plan</span>
                                  </button>
                                </div>
                              </div>

                              {clientWorkspaceTab === 'clinical_notes' ? (
                                <form onSubmit={handleSaveClinicalNote} className="space-y-4">
                                  <div className="rounded-xl bg-teal-50/70 dark:bg-[#5EEAD4]/[0.07] border border-teal-200 dark:border-[#5EEAD4]/25 px-4 py-3 flex items-start gap-2.5 text-xs text-teal-900 dark:text-teal-100">
                                    <Lock className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4] shrink-0 mt-0.5" />
                                    <p className="leading-relaxed">
                                      <strong>Strictly Confidential (Therapist-Only):</strong> These clinical case notes are protected under professional ethics and privacy laws. They are never shown to the client, their AI companion, or any other person unless there is an immediate safety risk.
                                    </p>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                      <label
                                        htmlFor="desk-clinical-history"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Presenting History &amp; Background Context
                                      </label>
                                      <textarea
                                        id="desk-clinical-history"
                                        rows={3}
                                        maxLength={2000}
                                        value={clinicalHistory}
                                        onChange={(e) => setClinicalHistory(e.target.value)}
                                        placeholder="Key life background, history, and continuity details so the client never has to repeat their story..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4] resize-y"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="desk-clinical-triggers"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Observed Triggers &amp; Recurring Patterns
                                      </label>
                                      <textarea
                                        id="desk-clinical-triggers"
                                        rows={3}
                                        maxLength={1500}
                                        value={clinicalTriggers}
                                        onChange={(e) => setClinicalTriggers(e.target.value)}
                                        placeholder="Stressors, cognitive loops, relational dynamics, or nervous-system cues..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4] resize-y"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                      <label
                                        htmlFor="desk-clinical-progress"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Progress &amp; Session-to-Session Notes
                                      </label>
                                      <textarea
                                        id="desk-clinical-progress"
                                        rows={3}
                                        maxLength={2000}
                                        value={clinicalProgress}
                                        onChange={(e) => setClinicalProgress(e.target.value)}
                                        placeholder="What shifted since last session, breakthroughs, and therapeutic alliance notes..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4] resize-y"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="desk-clinical-next"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Next Session Opening Focus
                                      </label>
                                      <textarea
                                        id="desk-clinical-next"
                                        rows={3}
                                        maxLength={1000}
                                        value={clinicalNextFocus}
                                        onChange={(e) => setClinicalNextFocus(e.target.value)}
                                        placeholder="Exact thread to pick up next Tuesday / upcoming session..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4] resize-y"
                                      />
                                    </div>
                                  </div>

                                  <div className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5 space-y-2.5">
                                    <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={clinicalSafetyFlag}
                                        onChange={(e) => setClinicalSafetyFlag(e.target.checked)}
                                        className="h-4 w-4 accent-rose-600"
                                      />
                                      <span className="inline-flex items-center gap-1.5">
                                        <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                        <span>
                                          Immediate Safety Risk Exception (document duty-of-care safety action)
                                        </span>
                                      </span>
                                    </label>

                                    {clinicalSafetyFlag && (
                                      <input
                                        type="text"
                                        maxLength={800}
                                        value={clinicalSafetyNote}
                                        onChange={(e) => setClinicalSafetyNote(e.target.value)}
                                        placeholder="Document immediate risk factor, emergency contact or safety plan escalation..."
                                        className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-rose-300 dark:border-rose-500/40 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-rose-500"
                                      />
                                    )}
                                  </div>

                                  <label className="inline-flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={clinicalAttested}
                                      onChange={(e) => setClinicalAttested(e.target.checked)}
                                      className="mt-0.5 h-4 w-4 accent-teal-600 dark:accent-[#5EEAD4]"
                                    />
                                    <span>
                                      I attest that these case notes remain strictly confidential under clinical ethics and privacy laws (shared only under an immediate safety risk exception).
                                    </span>
                                  </label>

                                  {clinicalError && (
                                    <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                                      {clinicalError}
                                    </p>
                                  )}
                                  {clinicalBanner && (
                                    <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                                      {clinicalBanner}
                                    </p>
                                  )}

                                  <div className="flex justify-end">
                                    <button
                                      type="submit"
                                      disabled={savingClinicalNote}
                                      className="min-h-[40px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>
                                        {savingClinicalNote
                                          ? 'Saving Confidential Notes...'
                                          : `Save Private Case Notes for ${selectedDeskClient.clientAlias}`}
                                      </span>
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <form onSubmit={handleSaveClientCarePlan} className="space-y-4">
                                  {!selectedDeskClient.hasSignedInAccount && (
                                    <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                                      Guest session — notes save to this client record, and automatic AI companion sync activates when the client signs into their StillMind account.
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                      <label
                                        htmlFor="desk-care-tone"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Between-Session AI Tone
                                      </label>
                                      <select
                                        id="desk-care-tone"
                                        value={careTone}
                                        onChange={(e) =>
                                          setCareTone(e.target.value as CommunicationToneOption)
                                        }
                                        className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                                      >
                                        {COMMUNICATION_TONE_OPTIONS.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.label} — {t.aiGuidance}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="flex items-end">
                                      <label className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800 inline-flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={carePlanActive}
                                          onChange={(e) => setCarePlanActive(e.target.checked)}
                                          className="h-4 w-4 accent-teal-600 dark:accent-[#5EEAD4]"
                                        />
                                        <span>
                                          Enable therapist-guided AI personalization for this client
                                        </span>
                                      </label>
                                    </div>
                                  </div>

                                  <div>
                                    <label
                                      htmlFor="desk-care-summary"
                                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                    >
                                      Mindset &amp; Session Guidance Summary
                                    </label>
                                    <textarea
                                      id="desk-care-summary"
                                      rows={2}
                                      maxLength={2000}
                                      value={careGuidanceSummary}
                                      onChange={(e) => setCareGuidanceSummary(e.target.value)}
                                      placeholder="What did you observe about their mindset, and what steadying perspective should the AI hold?"
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-y"
                                    />
                                  </div>

                                  <div>
                                    <label
                                      htmlFor="desk-care-solutions"
                                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                    >
                                      Key Themes &amp; Agreed Practical Solutions
                                    </label>
                                    <textarea
                                      id="desk-care-solutions"
                                      rows={2}
                                      maxLength={2000}
                                      value={careThemesSolutions}
                                      onChange={(e) => setCareThemesSolutions(e.target.value)}
                                      placeholder="Practical next steps, reframes, or boundaries you and the client agreed on in session..."
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-y"
                                    />
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                      <label
                                        htmlFor="desk-care-coping"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Coping Exercises to Reinforce (comma or line separated)
                                      </label>
                                      <textarea
                                        id="desk-care-coping"
                                        rows={2}
                                        maxLength={800}
                                        value={careCopingInput}
                                        onChange={(e) => setCareCopingInput(e.target.value)}
                                        placeholder="4-7-8 exhale breathing, 5-minute worry dump before bed..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="desk-care-avoid"
                                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                      >
                                        Topics or Approaches to Avoid
                                      </label>
                                      <textarea
                                        id="desk-care-avoid"
                                        rows={2}
                                        maxLength={1000}
                                        value={careTopicsAvoid}
                                        onChange={(e) => setCareTopicsAvoid(e.target.value)}
                                        placeholder="e.g., Avoid toxic positivity, pushing family reconciliation, or productivity pressure..."
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
                                      />
                                    </div>
                                  </div>

                                  {carePlanError && (
                                    <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                                      {carePlanError}
                                    </p>
                                  )}
                                  {carePlanBanner && (
                                    <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                                      {carePlanBanner}
                                    </p>
                                  )}

                                  <div className="flex justify-end">
                                    <button
                                      type="submit"
                                      disabled={savingCarePlan}
                                      className="min-h-[40px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer"
                                    >
                                      {savingCarePlan
                                        ? 'Saving AI Care Plan...'
                                        : `Save Care Plan for ${selectedDeskClient.clientAlias}`}
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {/* Client Ratings & Reviews Feed */}
                    <section
                      aria-label="Client Ratings and Reviews"
                      className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-4 shadow-xs dark:shadow-none"
                    >
                      <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                        <div>
                          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            Client Ratings &amp; Reviews
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Verified client feedback submitted after video or voice sessions.
                          </p>
                        </div>
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300/60 dark:border-amber-400/30 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums shrink-0">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span>
                            {myProfile.averageRating !== null && myProfile.reviewCount > 0
                              ? `${myProfile.averageRating.toFixed(1)} · ${myProfile.reviewCount} review${myProfile.reviewCount === 1 ? '' : 's'}`
                              : 'No reviews yet'}
                          </span>
                        </div>
                      </div>

                      {myReviews.length === 0 ? (
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 py-5 text-center">
                          No client ratings or reviews yet. After ending a call, clients are prompted to leave feedback here.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {myReviews.map((rev) => (
                            <div
                              key={rev.id}
                              className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-4 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {rev.reviewerAlias}
                                </span>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  {[1, 2, 3, 4, 5].map((s) => (
                                    <Star
                                      key={s}
                                      className={`w-3.5 h-3.5 ${
                                        s <= rev.rating
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-300 dark:text-slate-700'
                                      }`}
                                    />
                                  ))}
                                </div>
                              </div>
                              {rev.tags.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {rev.tags.map((tag) => (
                                    <span
                                      key={tag}
                                      className="px-2 py-0.5 rounded-md bg-white dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] text-[10px] font-medium text-slate-700 dark:text-slate-300"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {rev.comment && (
                                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                  {rev.comment}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* SECTION 4: PAYMENTS, STRICT UPI QR & ESCROW LEDGER */}
                {deskTab === 'payments' && (
                  <section
                    aria-label="Payments, Strict UPI QR Code & Escrow Ledger"
                    className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-5 shadow-xs dark:shadow-none"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                      <div>
                        <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                          <Wallet className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                          <span>Payments, Receiving UPI QR &amp; Payout Ledger</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          Your client checkout QR code generates strictly from your Receiving UPI ID and live session fee, tracking StillMind’s {STILLMIND_PLATFORM_FEE_PERCENT}% platform share and your 85% payout.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={settlingPayouts || !earnings || earnings.pendingPayoutInr <= 0}
                        onClick={() => void handleSettlePayouts()}
                        className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 disabled:cursor-not-allowed text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Banknote className="w-4 h-4" />
                        <span>
                          {settlingPayouts
                            ? 'Settling...'
                            : earnings && earnings.pendingPayoutInr > 0
                              ? `Settle Pending ₹${earnings.pendingPayoutInr}`
                              : 'No Pending Payout'}
                        </span>
                      </button>
                    </div>

                    {/* Unified Rate + Receiving UPI ID + Live QR Card */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await handleSavePaymentAndUpi();
                        }}
                        className="lg:col-span-7 rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Receiving UPI ID &amp; Session Fee Settings
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">
                              Currently active for clients:{' '}
                              <span className="font-mono text-teal-700 dark:text-[#5EEAD4]">
                                {myProfile.upiId || 'Not set'} ·{' '}
                                {myProfile.sessionFeeInr > 0
                                  ? `₹${myProfile.sessionFeeInr}/session`
                                  : '₹0 (Free / Sliding)'}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor="desk-upi-id"
                              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                            >
                              Receiving UPI ID (Strict QR Source)
                            </label>
                            <input
                              id="desk-upi-id"
                              type="text"
                              required
                              maxLength={100}
                              value={upiIdInput}
                              onChange={(e) => {
                                setUpiIdInput(e.target.value);
                                setPaymentSettingsError(null);
                                setPaymentSettingsBanner(null);
                              }}
                              placeholder="e.g., ananya@okaxis or name@upi"
                              className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="desk-custom-fee"
                              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                            >
                              Session Rate (₹0 – ₹25,000)
                            </label>
                            <input
                              id="desk-custom-fee"
                              type="number"
                              min={0}
                              max={25000}
                              step={50}
                              value={customFeeInput}
                              onChange={(e) => {
                                setCustomFeeInput(e.target.value);
                                setPaymentSettingsError(null);
                                setPaymentSettingsBanner(null);
                              }}
                              className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-[#5EEAD4]"
                            />
                          </div>
                        </div>

                        {/* Quick Rate Presets */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                            Quick fee presets:
                          </span>
                          {TEST_SANDBOX_FEE_PRESETS_INR.map((fee) => {
                            const active = myProfile.sessionFeeInr === fee;
                            return (
                              <button
                                key={fee}
                                type="button"
                                disabled={updatingAvailability}
                                onClick={() => void handleSavePaymentAndUpi(fee)}
                                className={`min-h-[30px] px-2.5 rounded-lg border font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-teal-700 border-teal-700 text-white dark:bg-[#5EEAD4] dark:border-[#5EEAD4] dark:text-[#050507]'
                                    : 'bg-white dark:bg-[#0B0F19] border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-slate-400'
                                }`}
                              >
                                {fee === 0 ? '₹0' : `₹${fee}`}
                              </button>
                            );
                          })}
                        </div>

                        {/* 85 / 15 Live Split Preview */}
                        {(() => {
                          const previewPlatform =
                            parsedDraftFee > 0
                              ? Math.round(
                                  (parsedDraftFee * STILLMIND_PLATFORM_FEE_PERCENT) / 100
                                )
                              : 0;
                          const previewNet = Math.max(0, parsedDraftFee - previewPlatform);
                          return (
                            <div className="text-[11px] text-slate-700 dark:text-slate-300 font-mono tabular-nums pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                              {parsedDraftFee > 0 ? (
                                <span>
                                  Client pays <strong>₹{parsedDraftFee}</strong> → You keep{' '}
                                  <strong className="text-teal-700 dark:text-[#5EEAD4]">
                                    ₹{previewNet} (85%)
                                  </strong>{' '}
                                  · StillMind keeps{' '}
                                  <strong className="text-violet-700 dark:text-[#A78BFA]">
                                    ₹{previewPlatform} ({STILLMIND_PLATFORM_FEE_PERCENT}%)
                                  </strong>
                                </span>
                              ) : (
                                <span>
                                  Free / Sliding rate (₹0) — no platform fee charged.
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Chemistry Call Toggle + Therapy Style */}
                        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={updatingAvailability}
                              checked={myProfile.offersDiscoveryCall}
                              onChange={(e) =>
                                void handleUpdateAvailability({
                                  offersDiscoveryCall: e.target.checked,
                                })
                              }
                              className="h-3.5 w-3.5 accent-teal-600 dark:accent-[#5EEAD4]"
                            />
                            <span>Offer 15-min Free Chemistry Call before full sessions</span>
                          </label>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mr-1">
                              Therapy Style:
                            </span>
                            {THERAPY_APPROACH_OPTIONS.map((approach) => {
                              const selected = (myProfile.therapyApproaches ?? []).includes(
                                approach.id
                              );
                              return (
                                <button
                                  key={approach.id}
                                  type="button"
                                  disabled={updatingAvailability}
                                  onClick={() => {
                                    const current = (myProfile.therapyApproaches ??
                                      []) as TherapyApproachId[];
                                    const next: TherapyApproachId[] = selected
                                      ? current.filter((a) => a !== approach.id)
                                      : [...current, approach.id].slice(0, 4);
                                    void handleUpdateAvailability({
                                      therapyApproaches: next,
                                    });
                                  }}
                                  className={`min-h-[28px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                    selected
                                      ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#050507]'
                                      : 'bg-white dark:bg-[#0B0F19] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {approach.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {paymentSettingsError && (
                          <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                            {paymentSettingsError}
                          </p>
                        )}
                        {paymentSettingsBanner && (
                          <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4]">
                            {paymentSettingsBanner}
                          </p>
                        )}
                        {hasUnsavedPaymentChanges && (
                          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            Unsaved edits — preview shows your typed values. Click Save Payment &amp; UPI Settings to publish them live for clients.
                          </p>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={updatingAvailability}
                            className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>
                              {updatingAvailability
                                ? 'Saving...'
                                : 'Save Payment & UPI Settings'}
                            </span>
                          </button>
                        </div>
                      </form>

                      {/* Right Column: Strict Live UPI QR Preview */}
                      <div className="lg:col-span-5 space-y-2">
                        <UpiQrCard
                          key={`${activeQrUpiId}-${activeQrAmount}`}
                          compact
                          upiId={activeQrUpiId}
                          payeeName={myProfile.fullName}
                          amountInr={activeQrAmount}
                          transactionNote={`StillMind Consultation - ${myProfile.fullName}`}
                          qrDataUrlOverride={
                            deskQrPreview &&
                            deskQrPreview.upiId === activeQrUpiId &&
                            deskQrPreview.amountInr === activeQrAmount
                              ? deskQrPreview.qrDataUrl
                              : null
                          }
                          upiUriOverride={
                            deskQrPreview &&
                            deskQrPreview.upiId === activeQrUpiId &&
                            deskQrPreview.amountInr === activeQrAmount
                              ? deskQrPreview.upiUri
                              : null
                          }
                          title={
                            hasUnsavedPaymentChanges
                              ? 'Preview QR (Unsaved Edit)'
                              : 'Live Client Scan-to-Pay QR'
                          }
                          subtitle={
                            loadingQrPreview
                              ? 'Refreshing server UPI QR payload...'
                              : 'Generated strictly from your Receiving UPI ID and exact session fee.'
                          }
                        />
                      </div>
                    </div>

                    {/* How StillMind Team Gets Money From Users (3-Step Flow) */}
                    <div className="rounded-xl border border-violet-200 dark:border-[#A78BFA]/30 bg-violet-50/50 dark:bg-[#A78BFA]/[0.06] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-violet-900 dark:text-[#DDD6FE]">
                          How the StillMind Team &amp; Therapists Get Paid by Users
                        </div>
                        {platformSettings?.upiId && (
                          <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-md bg-white/80 dark:bg-[#0B0F19]/80 border border-violet-200 dark:border-[#A78BFA]/30 text-violet-800 dark:text-[#DDD6FE]">
                            StillMind Platform Account: {platformSettings.upiId}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] text-slate-700 dark:text-slate-300">
                        <div className="rounded-lg bg-white/80 dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-slate-800 p-2.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            1. User Scans QR &amp; Verifies Payment
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                            Client pays the therapist’s exact session fee by scanning the UPI QR code generated strictly from your UPI ID before unlocking the room.
                          </p>
                        </div>
                        <div className="rounded-lg bg-white/80 dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-slate-800 p-2.5">
                          <div className="font-semibold text-violet-800 dark:text-[#A78BFA]">
                            2. Team Keeps {STILLMIND_PLATFORM_FEE_PERCENT}% Platform Share
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                            {STILLMIND_PLATFORM_FEE_PERCENT}% is tracked to StillMind’s platform account (
                            <span className="font-mono">
                              {platformSettings?.upiId || 'stillmind.platform@upi'}
                            </span>
                            ) for care infrastructure &amp; escrow.
                          </p>
                        </div>
                        <div className="rounded-lg bg-white/80 dark:bg-[#0B0F19]/80 border border-slate-200/80 dark:border-slate-800 p-2.5">
                          <div className="font-semibold text-teal-800 dark:text-[#5EEAD4]">
                            3. Therapist Receives 85% Payout
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                            The remaining 85% moves to your Pending Payout and settles directly to your configured UPI account.
                          </p>
                        </div>
                      </div>
                    </div>

                    {payoutBanner && (
                      <div className="rounded-xl bg-teal-50 dark:bg-[#5EEAD4]/10 border border-teal-300 dark:border-[#5EEAD4]/35 px-4 py-2.5 text-xs font-medium text-teal-800 dark:text-[#5EEAD4]">
                        {payoutBanner}
                      </div>
                    )}

                    {/* Summary Metrics */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Gross Client Payments
                        </div>
                        <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                          ₹{earnings?.totalGrossInr ?? 0}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {earnings?.paidSessionsCount ?? 0} paid · {earnings?.freeDiscoveryCount ?? 0} free
                        </div>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          StillMind Platform ({STILLMIND_PLATFORM_FEE_PERCENT}%)
                        </div>
                        <div className="font-mono text-lg font-semibold text-slate-800 dark:text-slate-200 mt-1 tabular-nums">
                          ₹{earnings?.totalPlatformFeeInr ?? 0}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Care infra &amp; escrow
                        </div>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Held in Active Escrow
                        </div>
                        <div className="font-mono text-lg font-semibold text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                          ₹{earnings?.inEscrowInr ?? 0}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Releases when call ends
                        </div>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Your Net Payout (85%)
                        </div>
                        <div className="font-mono text-lg font-semibold text-teal-700 dark:text-[#5EEAD4] mt-1 tabular-nums">
                          ₹{earnings?.totalNetEarningsInr ?? 0}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          Pending ₹{earnings?.pendingPayoutInr ?? 0} · Settled ₹{earnings?.settledPayoutInr ?? 0}
                        </div>
                      </div>
                    </div>

                    {/* Per-Session Transactions Ledger */}
                    {!earnings || earnings.payments.length === 0 ? (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 py-3 text-center">
                        No session payments recorded yet. Connect from Client View to see live escrow &amp; payout rows appear here.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {earnings.payments.map((p) => (
                          <div
                            key={p.receiptCode}
                            className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {p.clientAlias}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500">
                                  {p.receiptCode}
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
                                    ? 'Escrow Held'
                                    : p.status === 'captured'
                                      ? p.payoutStatus === 'settled_to_therapist'
                                        ? 'Settled'
                                        : 'Captured · Pending Payout'
                                      : p.status === 'refunded'
                                        ? 'Refunded'
                                        : 'Free Discovery'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>
                                  {p.sessionType === 'discovery_free'
                                    ? '15-min Free Discovery'
                                    : 'Full Session'}{' '}
                                  · {p.callMode === 'video' ? 'Video' : 'Voice'} · Method:{' '}
                                  {p.paymentMethod.replace('_sandbox', '').toUpperCase()}
                                </span>
                                {p.paymentReference && (
                                  <span className="font-mono text-slate-700 dark:text-slate-300">
                                    · Ref: {p.paymentReference}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-left md:text-right font-mono text-xs tabular-nums shrink-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Gross ₹{p.grossAmountInr}{' '}
                                <span className="text-slate-400">→</span>{' '}
                                <span className="text-teal-700 dark:text-[#5EEAD4]">
                                  Net ₹{p.therapistNetInr} (85%)
                                </span>
                              </div>
                              {p.grossAmountInr > 0 && (
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  StillMind {STILLMIND_PLATFORM_FEE_PERCENT}% share: ₹{p.platformFeeInr}
                                  {p.platformUpiSnapshot ? ` → ${p.platformUpiSnapshot}` : ''}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 border-t border-slate-200 dark:border-slate-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
          <span>StillMind Freelance Practitioner Portal</span>
        </div>
        <button
          type="button"
          onClick={onNavigateHome}
          className="hover:text-slate-950 dark:hover:text-slate-200 transition-colors cursor-pointer"
        >
          Return to StillMind Homepage
        </button>
      </footer>
    </div>
  );
}
