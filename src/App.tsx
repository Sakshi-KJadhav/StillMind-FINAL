import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle,
  Mic,
  MicOff,
  PanelLeft,
  Phone,
  PhoneOff,
  Stethoscope,
  UserCircle2,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { useVoiceCall } from './hooks/useVoiceCall';
import { BreathingOrb } from './components/BreathingOrb';
import { ChatWorkspace } from './components/ChatWorkspace';
import { AccountSection, type AccountSectionTab } from './components/AccountSection';
import { AuthModal, type AuthModalTab } from './components/AuthModal';
import { HomePage } from './components/HomePage';
import { StillMindLogo } from './components/StillMindLogo';
import { ThemeToggle } from './components/ThemeToggle';
import { OnboardingModal } from './components/OnboardingModal';
import { EmergencyOverlay } from './components/EmergencyOverlay';
import { ReflectionCard } from './components/ReflectionCard';
import { ChatHistorySidebar } from './components/ChatHistorySidebar';
import { TherapistsHub } from './components/TherapistsHub';
import { TherapistPortalPage } from './components/TherapistPortalPage';
import type { ReflectionReportData } from './utils/exportReport';
import {
  sanitizePreScreeningProfile,
  type CompanionVoice,
  type PreScreeningProfile,
} from './shared/preScreening';
import {
  type ChatThreadSummary,
  type ConversationMessage,
} from './shared/conversation';
import {
  COMMUNICATION_TONE_OPTIONS,
  type ClientAiCarePlan,
} from './shared/therapists';
import type { TranscriptEntry } from './db/schema';

const LEGACY_PRESCREENING_KEY = 'stillmind_prescreening_v1';
const LEGACY_THREAD_STORAGE_KEY = 'stillmind_thread_v1';
const LOCAL_THREADS_STORAGE_KEY = 'stillmind_threads_v2';
const THERAPIST_TOKEN_STORAGE_KEY = 'stillmind_therapist_token_v1';

function loadStoredTherapistToken(): string | null {
  try {
    const val = window.localStorage.getItem(THERAPIST_TOKEN_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function hasStoredClientCall(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem('stillmind_active_client_call_v1'));
  } catch {
    return false;
  }
}

function getUserPreScreeningKey(uid: string): string {
  return `stillmind_prescreening_u_${uid}`;
}

function loadStoredPreScreeningForUser(uid: string): PreScreeningProfile | null {
  try {
    const raw = window.localStorage.getItem(getUserPreScreeningKey(uid));
    if (!raw) return null;
    return sanitizePreScreeningProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

function clearLegacyUnscopedLocalData(): void {
  try {
    window.localStorage.removeItem(LEGACY_PRESCREENING_KEY);
    window.localStorage.removeItem(LOCAL_THREADS_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_THREAD_STORAGE_KEY);
    window.localStorage.removeItem('stillmind_disclaimer_v1');
  } catch {
    // Ignore storage restriction
  }
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function VoiceCompanionApp() {
  const {
    user,
    loading,
    authError,
    emailOtpConfigured,
    clearAuthError,
    signInWithGoogle,
    signInWithEmail,
    requestSignupOtp,
    verifySignupOtp,
    requestResetOtp,
    verifyResetOtp,
    requestAccountPasswordOtp,
    verifyAccountSetPassword,
    signOutUser,
    getIdToken,
  } = useAuth();

  const [hasEnteredApp, setHasEnteredApp] = useState(() => hasStoredClientCall());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('signin');

  useEffect(() => {
    if (user) {
      setHasEnteredApp(true);
      setAuthModalOpen(false);
    }
  }, [user]);

  const [preScreeningProfile, setPreScreeningProfile] =
    useState<PreScreeningProfile | null>(null);

  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  useEffect(() => {
    clearLegacyUnscopedLocalData();
  }, []);

  useEffect(() => {
    if (!user) {
      setPreScreeningProfile(null);
      setShowOnboarding(false);
      return;
    }
    const stored = loadStoredPreScreeningForUser(user.uid);
    setPreScreeningProfile(stored);
    setShowOnboarding(stored === null);
  }, [user]);
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3 | 4 | undefined>(
    undefined
  );

  const [manualEmergencyOpen, setManualEmergencyOpen] = useState(false);

  const [currentPath, setCurrentPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPath = useCallback((path: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setCurrentPath(path);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const [activeMode, setActiveMode] = useState<
    'call' | 'chat' | 'therapists' | 'account'
  >(() => (hasStoredClientCall() ? 'therapists' : 'call'));
  const [therapistToken, setTherapistToken] = useState<string | null>(() =>
    loadStoredTherapistToken()
  );
  const [therapistIsOnline, setTherapistIsOnline] = useState(false);

  // If a therapist went Online and switched views within the same tab, keep heartbeat alive and set Offline on tab close
  useEffect(() => {
    if (!therapistToken || !therapistIsOnline) return;
    if (currentPath === '/apply-therapist' || currentPath === '/therapist-desk') {
      return;
    }

    const pingHeartbeat = () => {
      fetch('/api/therapists/me/heartbeat', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Therapist-Token': therapistToken,
        },
        body: JSON.stringify({ therapistToken }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && d.isAvailableNow === false) {
            setTherapistIsOnline(false);
          }
        })
        .catch(() => undefined);
    };
    const id = window.setInterval(pingHeartbeat, 15000);

    let sent = false;
    const sendOfflineBeacon = () => {
      if (sent) return;
      sent = true;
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
          // Fall through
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
      window.clearInterval(id);
      window.removeEventListener('pagehide', sendOfflineBeacon);
      window.removeEventListener('beforeunload', sendOfflineBeacon);
    };
  }, [therapistToken, therapistIsOnline, currentPath]);
  const [accountSection, setAccountSection] =
    useState<AccountSectionTab>('profile');

  const [remoteThreads, setRemoteThreads] = useState<ChatThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [activeCarePlans, setActiveCarePlans] = useState<ClientAiCarePlan[]>([]);

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const activeThreadIdRef = useRef<string | null>(activeThreadId);
  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  const [conversationThread, setConversationThread] = useState<
    ConversationMessage[]
  >([]);
  const conversationThreadRef = useRef<ConversationMessage[]>(conversationThread);
  useEffect(() => {
    conversationThreadRef.current = conversationThread;
  }, [conversationThread]);

  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [chatSidebarOpen, setChatSidebarOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth >= 1024;
  });
  const [memoryRefreshKey, setMemoryRefreshKey] = useState(0);
  const [isGeneratingReflection, setIsGeneratingReflection] = useState(false);
  const [reflectionReport, setReflectionReport] =
    useState<ReflectionReportData | null>(null);
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [reflectionError, setReflectionError] = useState<string | null>(null);
  const [lastCallPayload, setLastCallPayload] = useState<{
    transcript: Array<{ role: 'user' | 'assistant'; text: string; timestamp: string }>;
    durationSeconds: number;
    crisisFlagged: boolean;
  } | null>(null);

  const handleCallTranscriptSync = useCallback(
    (entries: TranscriptEntry[], callId: string) => {
      if (!user) return;
      const prefix = `call-${callId}-`;
      setConversationThread((prev) => {
        const withoutThisCall = prev.filter((item) => !item.id.startsWith(prefix));
        const syncedEntries: ConversationMessage[] = entries.map((entry, idx) => ({
          id: `${prefix}${idx}`,
          role: entry.role,
          text: entry.text,
          channel: 'call',
          timestamp: entry.timestamp,
        }));
        return [...withoutThisCall, ...syncedEntries].slice(-80);
      });
    },
    [user]
  );

  const {
    callState,
    isMuted,
    durationSeconds,
    micVolumeRef,
    aiVolumeRef,
    liveCaption,
    errorMessage,
    crisisInfo,
    startCall,
    endCall,
    toggleMute,
    dismissCrisis,
    clearError,
  } = useVoiceCall(getIdToken, handleCallTranscriptSync);

  const isActiveCall =
    callState === 'connecting' ||
    callState === 'listening' ||
    callState === 'speaking';

  const syncReflectionConsentToServer = useCallback(
    async (accepted: boolean) => {
      if (!user) return;
      try {
        const token = await getIdToken();
        await fetch('/api/users/reflection-consent', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ accepted }),
        });
      } catch {
        // Non-fatal consent sync
      }
    },
    [user, getIdToken]
  );

  const handleSaveTherapistToken = useCallback((token: string) => {
    setTherapistToken(token);
    try {
      window.localStorage.setItem(THERAPIST_TOKEN_STORAGE_KEY, token);
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const handleAcceptReflectionConsent = useCallback(
    async (accepted: boolean) => {
      if (!user) return;
      setPreScreeningProfile((prev) => {
        if (!prev) return prev;
        const next: PreScreeningProfile = {
          ...prev,
          reflectionShareConsent: accepted,
        };
        try {
          window.localStorage.setItem(
            getUserPreScreeningKey(user.uid),
            JSON.stringify(next)
          );
        } catch {
          // Ignore
        }
        return next;
      });
      await syncReflectionConsentToServer(accepted);
    },
    [user, syncReflectionConsentToServer]
  );

  const handleCompletePreScreening = (profile: PreScreeningProfile) => {
    if (!user) {
      setShowOnboarding(false);
      return;
    }
    setPreScreeningProfile(profile);
    try {
      window.localStorage.setItem(
        getUserPreScreeningKey(user.uid),
        JSON.stringify(profile)
      );
    } catch {
      // Ignore storage restriction
    }
    setShowOnboarding(false);
    setOnboardingStep(undefined);
    if (profile.reflectionShareConsent) {
      void syncReflectionConsentToServer(true);
    }
  };

  const handleSaveProfile = useCallback(
    (profile: PreScreeningProfile) => {
      if (!user) return;
      setPreScreeningProfile(profile);
      try {
        window.localStorage.setItem(
          getUserPreScreeningKey(user.uid),
          JSON.stringify(profile)
        );
      } catch {
        // Ignore storage restriction
      }
      if (typeof profile.reflectionShareConsent === 'boolean') {
        void syncReflectionConsentToServer(profile.reflectionShareConsent);
      }
    },
    [user, syncReflectionConsentToServer]
  );

  const handleQuickVoiceChange = useCallback(
    (voice: CompanionVoice) => {
      if (!user) {
        setAuthModalTab('signin');
        setAuthModalOpen(true);
        return;
      }
      if (!preScreeningProfile) {
        setShowOnboarding(true);
        return;
      }
      const updated: PreScreeningProfile = {
        ...preScreeningProfile,
        companionVoice: voice,
      };
      setPreScreeningProfile(updated);
      try {
        window.localStorage.setItem(
          getUserPreScreeningKey(user.uid),
          JSON.stringify(updated)
        );
      } catch {
        // Ignore storage restriction
      }
    },
    [user, preScreeningProfile]
  );

  const handleTriggerPreScreenEmergency = () => {
    setShowOnboarding(false);
    setManualEmergencyOpen(true);
  };

  const requestReflection = useCallback(
    async (payload: {
      transcript: Array<{ role: 'user' | 'assistant'; text: string; timestamp: string }>;
      durationSeconds: number;
      crisisFlagged: boolean;
    }) => {
      setReflectionError(null);
      setIsGeneratingReflection(true);
      setReflectionReport(null);

      try {
        const token = await getIdToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch('/api/sessions/reflect', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(payload),
        });

        const rawBody = await res.text();
        let data: { session?: Partial<ReflectionReportData>; savedToMemory?: boolean; error?: string } = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          throw new Error(
            'Reflection service returned an unexpected response. Please try again.'
          );
        }

        if (!res.ok) {
          throw new Error(
            typeof data?.error === 'string' && data.error
              ? data.error
              : 'Could not generate session reflection.'
          );
        }

        const session = data?.session;
        if (!session || typeof session !== 'object') {
          throw new Error(
            'Reflection summary was incomplete. Please try again.'
          );
        }

        setReflectionReport({
          startedAt: session.startedAt ?? new Date().toISOString(),
          durationSeconds:
            typeof session.durationSeconds === 'number'
              ? session.durationSeconds
              : payload.durationSeconds,
          moodScore:
            typeof session.moodScore === 'number' ? session.moodScore : 5,
          moodLabel: session.moodLabel || 'Quiet Reflection',
          summary: session.summary || '',
          takeaways: Array.isArray(session.takeaways) ? session.takeaways : [],
        });
        setSavedToMemory(Boolean(data.savedToMemory));
        setLastCallPayload(null);
        if (data.savedToMemory) {
          setMemoryRefreshKey((k) => k + 1);
        }
      } catch (err: unknown) {
        setReflectionError(
          err instanceof Error ? err.message : 'Unable to summarize call.'
        );
      } finally {
        setIsGeneratingReflection(false);
      }
    },
    [getIdToken]
  );

  const upsertRemoteThread = useCallback((thread: ChatThreadSummary | null) => {
    if (!thread) return;
    setRemoteThreads((prev) => [
      thread,
      ...prev.filter((t) => t.id !== thread.id),
    ]);
  }, []);

  useEffect(() => {
    if (!user) {
      setRemoteThreads([]);
      setThreadsLoading(false);
      setActiveCarePlans([]);
      setActiveThreadId(null);
      activeThreadIdRef.current = null;
      setConversationThread([]);
      return;
    }

    let cancelled = false;
    setThreadsLoading(true);
    (async () => {
      try {
        const token = await getIdToken();
        if (cancelled) return;
        const authHeaders: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        };
        const [chatsRes, careRes] = await Promise.all([
          fetch('/api/chats', {
            credentials: 'include',
            headers: authHeaders,
          }),
          fetch('/api/care-plan', {
            credentials: 'include',
            headers: authHeaders,
          }),
        ]);
        if (careRes.ok && !cancelled) {
          const careData = await careRes.json();
          setActiveCarePlans(
            Array.isArray(careData.carePlans) ? careData.carePlans : []
          );
        }
        if (!chatsRes.ok || cancelled) return;
        const chatsData = await chatsRes.json();
        const threads: ChatThreadSummary[] = Array.isArray(chatsData.threads)
          ? chatsData.threads
          : [];
        if (cancelled) return;
        setRemoteThreads(threads);

        if (threads.length > 0) {
          const latest = threads[0];
          setActiveThreadId(latest.id);
          const msgRes = await fetch(
            `/api/chats/${encodeURIComponent(latest.id)}/messages`,
            {
              credentials: 'include',
              headers: authHeaders,
            }
          );
          if (msgRes.ok && !cancelled) {
            const msgData = await msgRes.json();
            if (Array.isArray(msgData.messages)) {
              setConversationThread(msgData.messages);
            }
          }
        } else {
          setActiveThreadId(null);
          setConversationThread([]);
        }
      } catch {
        // Keep current thread state on network hiccup
      } finally {
        if (!cancelled) {
          setThreadsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, getIdToken]);

  const handleEndCall = useCallback(async () => {
    const result = endCall();
    if (user && result.transcript.length > 0) {
      const divider: ConversationMessage = {
        id: `divider-${Date.now()}`,
        role: 'assistant',
        channel: 'call',
        callDivider: true,
        text: `Voice call · ${formatTimer(result.durationSeconds)}`,
        timestamp: new Date().toISOString(),
      };
      setConversationThread((prev) => [...prev, divider]);

      try {
        const token = await getIdToken();
        const syncRes = await fetch('/api/messages/sync', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            threadId: activeThreadIdRef.current,
            messages: result.transcript.map((entry, idx) => ({
              id: `sync-${Date.now()}-${idx}`,
              role: entry.role,
              text: entry.text,
              channel: 'call',
              timestamp: entry.timestamp,
            })),
          }),
        });
        if (syncRes.ok) {
          const syncData = await syncRes.json();
          if (syncData.thread) {
            setActiveThreadId(syncData.thread.id);
            upsertRemoteThread(syncData.thread);
          }
        }
      } catch {
        // Non-fatal sync
      }
    }

    setLastCallPayload(result);
    await requestReflection(result);
  }, [
    endCall,
    getIdToken,
    requestReflection,
    user,
    upsertRemoteThread,
  ]);

  const handleSendChatMessage = useCallback(
    async (text: string) => {
      if (!user) {
        setChatError('Please log in to view or send chats.');
        setAuthModalTab('signin');
        setAuthModalOpen(true);
        return;
      }
      setChatError(null);
      const userMsgId = `chat-${Date.now()}-u`;
      const nowIso = new Date().toISOString();
      const historySnapshot = conversationThreadRef.current
        .filter((m) => !m.callDivider)
        .slice(-24);

      const userEntry: ConversationMessage = {
        id: userMsgId,
        role: 'user',
        text,
        channel: 'chat',
        timestamp: nowIso,
      };

      setConversationThread((prev) => [...prev, userEntry]);
      setIsSendingChat(true);

      try {
        const token = await getIdToken();
        const res = await fetch('/api/chat', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            message: text,
            history: historySnapshot,
            preScreening: preScreeningProfile,
            threadId: activeThreadIdRef.current,
          }),
        });

        const rawBody = await res.text();
        let data: {
          reply?: string;
          timestamp?: string;
          crisis?: boolean;
          thread?: ChatThreadSummary | null;
          error?: string;
        } = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          throw new Error('Unexpected response from StillMind chat.');
        }

        if (!res.ok) {
          throw new Error(
            typeof data.error === 'string' && data.error
              ? data.error
              : 'Could not send message right now.'
          );
        }

        if (data.crisis) {
          setManualEmergencyOpen(true);
          return;
        }

        const replyText = typeof data.reply === 'string' ? data.reply.trim() : '';
        if (!replyText) {
          throw new Error('Received an empty reply. Please try sending again.');
        }

        const assistantEntry: ConversationMessage = {
          id: `chat-${Date.now()}-a`,
          role: 'assistant',
          text: replyText,
          channel: 'chat',
          timestamp: data.timestamp || new Date().toISOString(),
        };

        setConversationThread((prev) => [...prev, assistantEntry]);

        if (data.thread) {
          setActiveThreadId(data.thread.id);
          upsertRemoteThread(data.thread);
        }
      } catch (err: unknown) {
        setChatError(
          err instanceof Error ? err.message : 'Unable to send message.'
        );
      } finally {
        setIsSendingChat(false);
      }
    },
    [
      getIdToken,
      preScreeningProfile,
      user,
      upsertRemoteThread,
    ]
  );

  const handleNewChat = useCallback(() => {
    setChatError(null);
    setActiveThreadId(null);
    activeThreadIdRef.current = null;
    setConversationThread([]);
    setActiveMode('chat');
  }, []);

  const handleSelectThread = useCallback(
    async (threadId: string) => {
      if (!user) return;
      setChatError(null);
      setActiveThreadId(threadId);
      activeThreadIdRef.current = threadId;
      setActiveMode('chat');

      try {
        const token = await getIdToken();
        const res = await fetch(
          `/api/chats/${encodeURIComponent(threadId)}/messages`,
          {
            credentials: 'include',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          }
        );
        if (!res.ok) {
          throw new Error('Could not load that conversation.');
        }
        const data = await res.json();
        if (Array.isArray(data.messages)) {
          setConversationThread(data.messages);
        }
      } catch (err: unknown) {
        setChatError(
          err instanceof Error ? err.message : 'Unable to load chat history.'
        );
      }
    },
    [user, getIdToken]
  );

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      if (!user) return;
      const token = await getIdToken();
      const res = await fetch(`/api/chats/${encodeURIComponent(threadId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.ok) {
        setRemoteThreads((prev) => prev.filter((t) => t.id !== threadId));
        if (activeThreadIdRef.current === threadId) {
          setActiveThreadId(null);
          setConversationThread([]);
        }
      }
    },
    [user, getIdToken]
  );

  const handleClearAllChats = useCallback(async () => {
    setChatError(null);
    if (!user) return;
    const token = await getIdToken();
    const res = await fetch('/api/chats', {
      method: 'DELETE',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (res.ok) {
      setRemoteThreads([]);
      setActiveThreadId(null);
      setConversationThread([]);
    }
  }, [user, getIdToken]);

  const handleSwitchFromChatToCall = useCallback(() => {
    setActiveMode('call');
    if (callState === 'idle') {
      void startCall(
        preScreeningProfile,
        conversationThreadRef.current.filter((m) => !m.callDivider),
        activeThreadIdRef.current
      );
    }
  }, [callState, preScreeningProfile, startCall]);

  useEffect(() => {
    if (errorMessage) {
      const timer = window.setTimeout(clearError, 7000);
      return () => window.clearTimeout(timer);
    }
  }, [errorMessage, clearError]);

  const statusLabel =
    callState === 'connecting'
      ? 'Connecting...'
      : callState === 'speaking'
        ? 'Speaking...'
        : callState === 'listening'
          ? isMuted
            ? 'Muted'
            : 'Listening...'
          : 'Ready when you are';

  if (currentPath === '/apply-therapist' || currentPath === '/therapist-desk') {
    return (
      <TherapistPortalPage
        initialSection={currentPath === '/therapist-desk' ? 'desk' : 'apply'}
        therapistToken={therapistToken}
        onSaveTherapistToken={handleSaveTherapistToken}
        onNavigateHome={() => navigateToPath('/')}
        onNavigateSection={(sec) =>
          navigateToPath(sec === 'desk' ? '/therapist-desk' : '/apply-therapist')
        }
        onSwitchToClientView={() => {
          setShowOnboarding(false);
          setActiveMode('therapists');
          setHasEnteredApp(true);
          navigateToPath('/');
        }}
        onTherapistOnlineChange={setTherapistIsOnline}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 flex items-center justify-center transition-colors">
        <StillMindLogo size="lg" />
      </div>
    );
  }

  if (!user && !hasEnteredApp) {
    return (
      <>
        <HomePage
          authError={authError}
          hasTherapistProfile={Boolean(therapistToken)}
          onSignIn={async () => {
            const signedInUser = await signInWithGoogle();
            if (signedInUser) {
              setHasEnteredApp(true);
            }
          }}
          onOpenEmailAuth={(tab) => {
            clearAuthError();
            setAuthModalTab(tab);
            setAuthModalOpen(true);
          }}
          onContinueAsGuest={() => setHasEnteredApp(true)}
          onConnectTherapists={() => {
            setShowOnboarding(false);
            setActiveMode('therapists');
            setHasEnteredApp(true);
          }}
          onOpenApplyTherapistPage={() => navigateToPath('/apply-therapist')}
          onOpenTherapistDesk={() => navigateToPath('/therapist-desk')}
        />
        <AuthModal
          open={authModalOpen}
          initialTab={authModalTab}
          googleAuthError={authError}
          emailOtpConfigured={emailOtpConfigured}
          onClearAuthError={clearAuthError}
          onClose={() => {
            clearAuthError();
            setAuthModalOpen(false);
          }}
          onGoogleSignIn={signInWithGoogle}
          onSignInWithEmail={signInWithEmail}
          onRequestSignupOtp={requestSignupOtp}
          onVerifySignupOtp={verifySignupOtp}
          onRequestResetOtp={requestResetOtp}
          onVerifyResetOtp={verifyResetOtp}
          onSuccess={() => {
            clearAuthError();
            setAuthModalOpen(false);
            setHasEnteredApp(true);
          }}
        />
      </>
    );
  }

  const sidebarThreads: ChatThreadSummary[] = user ? remoteThreads : [];

  return (
    <div className="h-screen bg-[#F7F9FC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 flex relative overflow-hidden transition-colors">
      {/* Subtle ambient gradient */}
      <div
        className="pointer-events-none fixed inset-0 opacity-60 dark:opacity-60"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(124,58,237,0.08) 0%, rgba(13,148,136,0.05) 35%, rgba(11,15,25,0) 70%)',
        }}
      />

      {/* Dedicated Left Chat History Sidebar */}
      <ChatHistorySidebar
        open={chatSidebarOpen}
        onClose={() => setChatSidebarOpen(false)}
        user={user}
        threads={sidebarThreads}
        activeThreadId={activeThreadId}
        loading={threadsLoading}
        onSelectThread={handleSelectThread}
        onNewChat={handleNewChat}
        onDeleteThread={handleDeleteThread}
        onClearAllChats={handleClearAllChats}
        onSignIn={signInWithGoogle}
        authError={authError}
        onOpenEmailAuth={(tab) => {
          clearAuthError();
          setAuthModalTab(tab);
          setAuthModalOpen(true);
        }}
        onOpenReflections={() => {
          setAccountSection('memory');
          setActiveMode('account');
        }}
      />

      {/* Main Content Shell */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar: Brand + Chat History Toggle — Voice/Chat/Therapists/Account Switch — Theme + Profile */}
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5 sm:gap-4 shrink-0 border-b border-slate-200 dark:border-slate-800/60">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setChatSidebarOpen((prev) => !prev)}
              aria-label={
                chatSidebarOpen
                  ? 'Hide Chat History sidebar'
                  : 'Show Chat History sidebar'
              }
              aria-expanded={chatSidebarOpen}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chatSidebarOpen
                  ? 'border-teal-600/40 bg-teal-50 text-teal-800 dark:border-[#5EEAD4]/40 dark:bg-[#5EEAD4]/10 dark:text-[#99F6E4]'
                  : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:bg-slate-100 dark:border-slate-800/90 dark:bg-[#111726]/80 dark:text-slate-300 dark:hover:text-white dark:hover:bg-[#161E31]'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Chats</span>
            </button>

            {!user ? (
              <button
                type="button"
                onClick={() => setHasEnteredApp(false)}
                title="Back to Home"
                className="cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 dark:focus-visible:outline-[#5EEAD4]"
              >
                <StillMindLogo size="sm" />
              </button>
            ) : (
              <StillMindLogo size="sm" />
            )}
          </div>

          {/* Unified Horizontally Swipeable Mode Switch */}
          <div
            role="tablist"
            aria-label="Workspace sections"
            className="order-3 md:order-2 w-full md:w-auto flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#111726]/90 border border-slate-200 dark:border-slate-800/90 overflow-x-auto snap-x no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'call'}
              onClick={() => setActiveMode('call')}
              className={`min-h-[36px] snap-start inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'call'
                  ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Voice Call</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'chat'}
              onClick={() => setActiveMode('chat')}
              className={`min-h-[36px] snap-start inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'chat'
                  ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'therapists'}
              onClick={() => setActiveMode('therapists')}
              className={`min-h-[36px] snap-start inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'therapists'
                  ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Therapists</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'account'}
              onClick={() => setActiveMode('account')}
              className={`min-h-[36px] snap-start inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'account'
                  ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <UserCircle2 className="w-3.5 h-3.5" />
              <span>Account</span>
            </button>
          </div>

          <div className="order-2 md:order-3 flex items-center gap-2 shrink-0">
            <ThemeToggle compact />
            {user ? (
              <button
                type="button"
                onClick={() => setActiveMode('account')}
                className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="max-w-[110px] truncate">
                  {preScreeningProfile?.preferredName &&
                  preScreeningProfile.preferredName !== 'Friend'
                    ? preScreeningProfile.preferredName
                    : 'Profile'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  setAuthModalTab('signin');
                  setAuthModalOpen(true);
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Login</span>
              </button>
            )}
          </div>
        </header>

        {activeMode === 'chat' ? (
          <main className="flex-1 flex flex-col px-4 sm:px-6 pb-5 pt-3 min-h-0">
            <ChatWorkspace
              user={user}
              messages={conversationThread}
              isSending={isSendingChat}
              error={chatError}
              preScreening={preScreeningProfile}
              activeCarePlans={activeCarePlans}
              isCallActive={isActiveCall}
              onSendMessage={handleSendChatMessage}
              onNewChat={async () => handleNewChat()}
              onSwitchToCall={handleSwitchFromChatToCall}
              onSignIn={signInWithGoogle}
              authError={authError}
              onOpenEmailAuth={(tab) => {
                clearAuthError();
                setAuthModalTab(tab);
                setAuthModalOpen(true);
              }}
            />
          </main>
        ) : activeMode === 'therapists' ? (
          <main className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10 pt-3 min-h-0">
            <TherapistsHub
              user={user}
              preScreening={preScreeningProfile}
              getIdToken={getIdToken}
              onAcceptReflectionConsent={handleAcceptReflectionConsent}
              onSaveTherapistToken={handleSaveTherapistToken}
              onOpenTherapistDesk={() => navigateToPath('/therapist-desk')}
            />
          </main>
        ) : activeMode === 'account' ? (
          <main className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10 pt-3 min-h-0">
            <AccountSection
              user={user}
              profile={preScreeningProfile}
              activeSection={accountSection}
              onChangeSection={setAccountSection}
              getIdToken={getIdToken}
              memoryRefreshKey={memoryRefreshKey}
              onSignIn={signInWithGoogle}
              authError={authError}
              onOpenEmailAuth={(tab) => {
                clearAuthError();
                setAuthModalTab(tab);
                setAuthModalOpen(true);
              }}
              onRequestPasswordOtp={requestAccountPasswordOtp}
              onVerifySetPassword={verifyAccountSetPassword}
              onSignOut={async () => {
                setPreScreeningProfile(null);
                setRemoteThreads([]);
                setActiveCarePlans([]);
                setActiveThreadId(null);
                activeThreadIdRef.current = null;
                setConversationThread([]);
                clearLegacyUnscopedLocalData();
                await signOutUser();
                setHasEnteredApp(false);
              }}
              onSaveProfile={handleSaveProfile}
              onRetakeCheckIn={() => {
                if (!user) return;
                setOnboardingStep(3);
                setShowOnboarding(true);
              }}
            />
          </main>
        ) : (
          /* Main Call Canvas */
          <main className="flex-1 flex flex-col items-center justify-center px-6 pb-10 pt-4 overflow-y-auto min-h-0">
        {/* Live Status Pill */}
        <div
          className={`inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full text-xs font-medium border transition-colors mb-8 ${
            callState === 'speaking'
              ? 'bg-violet-50 border-violet-300 text-violet-800 dark:bg-[#A78BFA]/12 dark:border-[#A78BFA]/35 dark:text-[#DDD6FE]'
              : callState === 'listening'
                ? 'bg-teal-50 border-teal-300 text-teal-800 dark:bg-[#5EEAD4]/10 dark:border-[#5EEAD4]/30 dark:text-[#99F6E4]'
                : callState === 'connecting'
                  ? 'bg-slate-100 border-slate-300 text-slate-800 dark:bg-slate-800/70 dark:border-slate-700 dark:text-slate-200'
                  : 'bg-white border-slate-200 text-slate-600 shadow-xs dark:shadow-none dark:bg-[#111726] dark:border-slate-800/90 dark:text-slate-400'
          }`}
        >
          {isActiveCall && (
            <span
              className={`w-2 h-2 rounded-full ${
                callState === 'speaking'
                  ? 'bg-violet-600 dark:bg-[#A78BFA]'
                  : callState === 'listening'
                    ? 'bg-teal-600 dark:bg-[#5EEAD4]'
                    : 'bg-slate-400 animate-pulse'
              }`}
            />
          )}
          <span>{statusLabel}</span>
          {isActiveCall && (
            <>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {formatTimer(durationSeconds)}
              </span>
            </>
          )}
        </div>

        {/* Centerpiece Breathing-Sync Orb */}
        <BreathingOrb
          callState={callState}
          micVolumeRef={micVolumeRef}
          aiVolumeRef={aiVolumeRef}
          isMuted={isMuted}
        />

        {/* Subtle Whispered Line or Gentle Prompt */}
        <div className="min-h-[3.5rem] max-w-md w-full text-center mt-5 mb-8 px-4 flex flex-col items-center justify-center gap-3">
          {isActiveCall ? (
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-2">
              {liveCaption ||
                (callState === 'connecting'
                  ? 'Connecting your quiet line...'
                  : 'Speak naturally in any language — I am listening.')}
            </p>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400 text-balance">
                {user && preScreeningProfile
                  ? `Ready whenever you are, ${preScreeningProfile.preferredName}. Tap below to talk with ${preScreeningProfile.companionName || 'StillMind'}.`
                  : user
                    ? 'Tap below to begin a private voice call. Past session context is ready.'
                    : 'Tap below to start a live voice call. Log in to view chats, user profile data, and saved reflections.'}
              </p>

              {activeCarePlans.length > 0 && (() => {
                const plan = activeCarePlans[0];
                const tone = COMMUNICATION_TONE_OPTIONS.find(
                  (t) => t.id === plan.communicationTone
                );
                return (
                  <p className="text-xs text-teal-700 dark:text-[#5EEAD4] font-medium">
                    Care guidance active from {plan.therapistName}
                    {tone ? ` · ${tone.label}` : ''}
                  </p>
                );
              })()}

              {/* Quick Voice Choice & Check-In Trigger */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                {user && preScreeningProfile && (
                  <div
                    role="group"
                    aria-label="Companion voice"
                    className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#111726]/90 border border-slate-200 dark:border-slate-800/90 shadow-xs dark:shadow-none"
                  >
                    <button
                      type="button"
                      onClick={() => handleQuickVoiceChange('female')}
                      aria-pressed={preScreeningProfile.companionVoice !== 'male'}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        preScreeningProfile.companionVoice !== 'male'
                          ? 'bg-violet-100 text-violet-800 dark:bg-[#A78BFA]/20 dark:text-[#DDD6FE]'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Female voice
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickVoiceChange('male')}
                      aria-pressed={preScreeningProfile.companionVoice === 'male'}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        preScreeningProfile.companionVoice === 'male'
                          ? 'bg-violet-100 text-violet-800 dark:bg-[#A78BFA]/20 dark:text-[#DDD6FE]'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Male voice
                    </button>
                  </div>
                )}

                {user ? (
                  <button
                    type="button"
                    onClick={() => setActiveMode('account')}
                    className="text-xs text-slate-600 hover:text-teal-700 dark:text-slate-400 dark:hover:text-[#5EEAD4] transition-colors cursor-pointer"
                  >
                    {preScreeningProfile ? (
                      <span className="underline underline-offset-4 decoration-slate-300 hover:decoration-teal-600 dark:decoration-slate-700 dark:hover:decoration-[#5EEAD4]">
                        Edit profile &amp; companion
                      </span>
                    ) : (
                      <span className="underline underline-offset-4 decoration-slate-300 hover:decoration-teal-600 dark:decoration-slate-700 dark:hover:decoration-[#5EEAD4]">
                        Set up profile in Account
                      </span>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      clearAuthError();
                      setAuthModalTab('signin');
                      setAuthModalOpen(true);
                    }}
                    className="text-xs text-slate-700 hover:text-teal-700 dark:text-slate-300 dark:hover:text-[#5EEAD4] transition-colors cursor-pointer"
                  >
                    <span className="underline underline-offset-4 decoration-slate-300 hover:decoration-teal-600 dark:decoration-slate-700 dark:hover:decoration-[#5EEAD4]">
                      Log in to view chats &amp; profile
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Call Controls */}
        <div className="flex items-center justify-center gap-6">
          {/* Subtle Mute Toggle */}
          <button
            type="button"
            onClick={toggleMute}
            disabled={!isActiveCall}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            aria-pressed={isMuted}
            className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all ${
              !isActiveCall
                ? 'opacity-40 border-slate-300 text-slate-400 dark:border-slate-800 dark:text-slate-500 cursor-not-allowed'
                : isMuted
                  ? 'bg-amber-50 border-amber-400 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-300 dark:hover:bg-amber-500/25 cursor-pointer'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400 dark:bg-[#121827] dark:border-slate-700/80 dark:text-slate-300 dark:hover:text-white dark:hover:border-slate-600 cursor-pointer'
            }`}
          >
            {isMuted ? (
              <MicOff className="w-5 h-5" />
            ) : (
              <Mic className="w-5 h-5" />
            )}
          </button>

          {/* Primary Start / End Call Circular Button */}
          {isActiveCall ? (
            <button
              type="button"
              onClick={handleEndCall}
              aria-label="End Call"
              className="w-20 h-20 rounded-full flex flex-col items-center justify-center bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 active:scale-95 text-white shadow-lg shadow-rose-500/25 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-300"
            >
              <PhoneOff className="w-6 h-6" />
              <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
                End Call
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                startCall(
                  preScreeningProfile,
                  conversationThreadRef.current.filter((m) => !m.callDivider),
                  activeThreadIdRef.current
                )
              }
              aria-label="Start Call"
              className="w-20 h-20 rounded-full flex flex-col items-center justify-center bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] active:scale-95 shadow-lg shadow-violet-700/25 dark:shadow-[#A78BFA]/25 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600 dark:focus-visible:outline-[#5EEAD4]"
            >
              <Phone className="w-6 h-6" />
              <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
                Start Call
              </span>
            </button>
          )}

          {/* Spacer to keep Start/End Call centered symmetrically */}
          <div className="w-12 h-12" aria-hidden="true" />
        </div>

        {/* Inline Error Toast */}
        {(errorMessage || reflectionError) && (
          <div
            role="status"
            className="mt-6 max-w-md px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200 text-center flex flex-col items-center gap-2.5"
          >
            <span>{errorMessage || reflectionError}</span>
            {reflectionError && lastCallPayload && (
              <button
                type="button"
                disabled={isGeneratingReflection}
                onClick={() => requestReflection(lastCallPayload)}
                className="px-3.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] disabled:opacity-50 font-semibold text-xs transition-colors cursor-pointer"
              >
                {isGeneratingReflection ? 'Retrying...' : 'Retry Reflection'}
              </button>
            )}
          </div>
        )}
        </main>
        )}
      </div>

      {/* Modals & Overlays */}
      <OnboardingModal
        open={showOnboarding}
        initialProfile={preScreeningProfile}
        initialStep={onboardingStep}
        allowClose={preScreeningProfile !== null}
        onComplete={handleCompletePreScreening}
        onTriggerEmergency={handleTriggerPreScreenEmergency}
        onClose={() => {
          setShowOnboarding(false);
          setOnboardingStep(undefined);
        }}
      />

      <EmergencyOverlay
        open={crisisInfo.triggered || manualEmergencyOpen}
        onDismiss={() => {
          dismissCrisis();
          setManualEmergencyOpen(false);
        }}
      />

      <ReflectionCard
        report={reflectionReport}
        savedToMemory={savedToMemory}
        isGenerating={isGeneratingReflection}
        onClose={() => setReflectionReport(null)}
        onSignInToSave={!user ? signInWithGoogle : undefined}
      />

      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab}
        googleAuthError={authError}
        emailOtpConfigured={emailOtpConfigured}
        onClearAuthError={clearAuthError}
        onClose={() => {
          clearAuthError();
          setAuthModalOpen(false);
        }}
        onGoogleSignIn={signInWithGoogle}
        onSignInWithEmail={signInWithEmail}
        onRequestSignupOtp={requestSignupOtp}
        onVerifySignupOtp={verifySignupOtp}
        onRequestResetOtp={requestResetOtp}
        onVerifyResetOtp={verifyResetOtp}
        onSuccess={() => {
          clearAuthError();
          setAuthModalOpen(false);
          setHasEnteredApp(true);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <VoiceCompanionApp />
      </AuthProvider>
    </ThemeProvider>
  );
}
