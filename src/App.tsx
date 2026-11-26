import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle,
  Mic,
  MicOff,
  PanelLeft,
  Phone,
  PhoneOff,
  UserCircle2,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useVoiceCall } from './hooks/useVoiceCall';
import { BreathingOrb } from './components/BreathingOrb';
import { ChatWorkspace } from './components/ChatWorkspace';
import { AccountSection } from './components/AccountSection';
import { OnboardingModal } from './components/OnboardingModal';
import { EmergencyOverlay } from './components/EmergencyOverlay';
import { ReflectionCard } from './components/ReflectionCard';
import { MemorySidebar } from './components/MemorySidebar';
import type { ReflectionReportData } from './utils/exportReport';
import {
  sanitizePreScreeningProfile,
  type CompanionVoice,
  type PreScreeningProfile,
} from './shared/preScreening';
import type { ConversationMessage } from './shared/conversation';
import type { TranscriptEntry } from './db/schema';

const PRESCREENING_STORAGE_KEY = 'stillmind_prescreening_v1';
const THREAD_STORAGE_KEY = 'stillmind_thread_v1';

function loadStoredPreScreening(): PreScreeningProfile | null {
  try {
    const raw = window.localStorage.getItem(PRESCREENING_STORAGE_KEY);
    if (!raw) return null;
    return sanitizePreScreeningProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

function loadStoredThread(): ConversationMessage[] {
  try {
    const raw = window.localStorage.getItem(THREAD_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ConversationMessage =>
          m &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          typeof m.text === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          (m.channel === 'chat' || m.channel === 'call')
      )
      .slice(-80);
  } catch {
    return [];
  }
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function VoiceCompanionApp() {
  const { user, signInWithGoogle, signOutUser, getIdToken } = useAuth();

  const [preScreeningProfile, setPreScreeningProfile] =
    useState<PreScreeningProfile | null>(() => loadStoredPreScreening());

  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    return loadStoredPreScreening() === null;
  });
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3 | 4 | undefined>(
    undefined
  );

  const [manualEmergencyOpen, setManualEmergencyOpen] = useState(false);

  const [activeMode, setActiveMode] = useState<'call' | 'chat' | 'account'>(
    'call'
  );
  const [conversationThread, setConversationThread] = useState<
    ConversationMessage[]
  >(() => loadStoredThread());
  const conversationThreadRef = useRef<ConversationMessage[]>(conversationThread);
  useEffect(() => {
    conversationThreadRef.current = conversationThread;
    try {
      window.localStorage.setItem(
        THREAD_STORAGE_KEY,
        JSON.stringify(conversationThread.slice(-80))
      );
    } catch {
      // Ignore storage restriction
    }
  }, [conversationThread]);

  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [memorySidebarOpen, setMemorySidebarOpen] = useState<boolean>(() => {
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
      setConversationThread((prev) => {
        const prefix = `call-${callId}-`;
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
    []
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

  const handleCompletePreScreening = (profile: PreScreeningProfile) => {
    setPreScreeningProfile(profile);
    try {
      window.localStorage.setItem(
        PRESCREENING_STORAGE_KEY,
        JSON.stringify(profile)
      );
      window.localStorage.setItem('stillmind_disclaimer_v1', 'accepted');
    } catch {
      // Ignore storage restriction
    }
    setShowOnboarding(false);
    setOnboardingStep(undefined);
  };

  const handleSaveProfile = useCallback((profile: PreScreeningProfile) => {
    setPreScreeningProfile(profile);
    try {
      window.localStorage.setItem(
        PRESCREENING_STORAGE_KEY,
        JSON.stringify(profile)
      );
      window.localStorage.setItem('stillmind_disclaimer_v1', 'accepted');
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const handleQuickVoiceChange = useCallback(
    (voice: CompanionVoice) => {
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
          PRESCREENING_STORAGE_KEY,
          JSON.stringify(updated)
        );
      } catch {
        // Ignore storage restriction
      }
    },
    [preScreeningProfile]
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
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch('/api/sessions/reflect', {
          method: 'POST',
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

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetch('/api/messages', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (Array.isArray(data.messages) && data.messages.length > 0 && !cancelled) {
          setConversationThread((prev) => {
            if (prev.length === 0) return data.messages;
            const seenKeys = new Set(
              data.messages.map((m: ConversationMessage) => `${m.role}:${m.text}`)
            );
            const unsavedLocal = prev.filter(
              (m) => !m.callDivider && !seenKeys.has(`${m.role}:${m.text}`)
            );
            return [...data.messages, ...unsavedLocal].slice(-80);
          });
        }
      } catch {
        // Keep local synced thread
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, getIdToken]);

  const handleEndCall = useCallback(async () => {
    const result = endCall();
    if (result.transcript.length > 0) {
      setConversationThread((prev) => [
        ...prev,
        {
          id: `divider-${Date.now()}`,
          role: 'assistant',
          channel: 'call',
          callDivider: true,
          text: `Voice call · ${formatTimer(result.durationSeconds)}`,
          timestamp: new Date().toISOString(),
        },
      ]);

      try {
        const token = await getIdToken();
        if (token) {
          void fetch('/api/messages/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              messages: result.transcript.map((entry, idx) => ({
                id: `sync-${Date.now()}-${idx}`,
                role: entry.role,
                text: entry.text,
                channel: 'call',
                timestamp: entry.timestamp,
              })),
            }),
          });
        }
      } catch {
        // Non-fatal sync
      }
    }

    setLastCallPayload(result);
    await requestReflection(result);
  }, [endCall, getIdToken, requestReflection]);

  const handleSendChatMessage = useCallback(
    async (text: string) => {
      setChatError(null);
      const userMsgId = `chat-${Date.now()}-u`;
      const nowIso = new Date().toISOString();
      const historySnapshot = conversationThreadRef.current
        .filter((m) => !m.callDivider)
        .slice(-24);

      setConversationThread((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: 'user',
          text,
          channel: 'chat',
          timestamp: nowIso,
        },
      ]);
      setIsSendingChat(true);

      try {
        const token = await getIdToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch('/api/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: text,
            history: historySnapshot,
            preScreening: preScreeningProfile,
          }),
        });

        const rawBody = await res.text();
        let data: {
          reply?: string;
          timestamp?: string;
          crisis?: boolean;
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

        setConversationThread((prev) => [
          ...prev,
          {
            id: `chat-${Date.now()}-a`,
            role: 'assistant',
            text: replyText,
            channel: 'chat',
            timestamp: data.timestamp || new Date().toISOString(),
          },
        ]);
      } catch (err: unknown) {
        setChatError(
          err instanceof Error ? err.message : 'Unable to send message.'
        );
      } finally {
        setIsSendingChat(false);
      }
    },
    [getIdToken, preScreeningProfile]
  );

  const handleSwitchFromChatToCall = useCallback(() => {
    setActiveMode('call');
    if (callState === 'idle') {
      void startCall(
        preScreeningProfile,
        conversationThreadRef.current.filter((m) => !m.callDivider)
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

  return (
    <div className="h-screen bg-[#0B0F19] text-slate-100 flex relative overflow-hidden">
      {/* Subtle midnight ambient gradient */}
      <div
        className="pointer-events-none fixed inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(167,139,250,0.08) 0%, rgba(94,234,212,0.04) 35%, rgba(11,15,25,0) 70%)',
        }}
      />

      {/* Dedicated Left Memory Sidebar */}
      <MemorySidebar
        open={memorySidebarOpen}
        onClose={() => setMemorySidebarOpen(false)}
        user={user}
        getIdToken={getIdToken}
        onSignIn={signInWithGoogle}
        onOpenAccount={() => {
          setActiveMode('account');
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setMemorySidebarOpen(false);
          }
        }}
        refreshKey={memoryRefreshKey}
        onMemoriesCleared={() => {
          setConversationThread([]);
          try {
            window.localStorage.removeItem(THREAD_STORAGE_KEY);
          } catch {
            // Ignore
          }
        }}
      />

      {/* Main Content Shell */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar: Brand + Memory Toggle — Voice/Chat/Account Switch — Account Profile */}
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sm:gap-6 shrink-0 border-b border-slate-800/60">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMemorySidebarOpen((prev) => !prev)}
              aria-label={
                memorySidebarOpen ? 'Hide Memory sidebar' : 'Show Memory sidebar'
              }
              aria-expanded={memorySidebarOpen}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                memorySidebarOpen
                  ? 'border-[#5EEAD4]/40 bg-[#5EEAD4]/10 text-[#99F6E4]'
                  : 'border-slate-800/90 bg-[#111726]/80 text-slate-300 hover:text-white hover:bg-[#161E31]'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Memory</span>
            </button>

            <span className="font-display text-xl font-medium tracking-tight text-slate-100 whitespace-nowrap shrink-0">
              StillMind
            </span>
          </div>

          {/* Unified Voice Call | Chat | Account Switch */}
          <div
            role="tablist"
            aria-label="Workspace sections"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#111726]/90 border border-slate-800/90 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'call'}
              onClick={() => setActiveMode('call')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'call'
                  ? 'bg-[#A78BFA] text-[#0B0F19] font-semibold'
                  : 'text-slate-300 hover:text-white'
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
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'chat'
                  ? 'bg-[#A78BFA] text-[#0B0F19] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'account'}
              onClick={() => setActiveMode('account')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeMode === 'account'
                  ? 'bg-[#A78BFA] text-[#0B0F19] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <UserCircle2 className="w-3.5 h-3.5" />
              <span>Account</span>
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveMode('account')}
              className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="max-w-[120px] truncate">
                {preScreeningProfile?.preferredName &&
                preScreeningProfile.preferredName !== 'Friend'
                  ? preScreeningProfile.preferredName
                  : user
                    ? 'Profile'
                    : 'Guest Profile'}
              </span>
            </button>
          </div>
        </header>

        {activeMode === 'chat' ? (
          <main className="flex-1 flex flex-col px-4 sm:px-6 pb-5 pt-3 min-h-0">
            <ChatWorkspace
              messages={conversationThread}
              isSending={isSendingChat}
              error={chatError}
              preScreening={preScreeningProfile}
              isCallActive={isActiveCall}
              onSendMessage={handleSendChatMessage}
              onSwitchToCall={handleSwitchFromChatToCall}
            />
          </main>
        ) : activeMode === 'account' ? (
          <main className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10 pt-3 min-h-0">
            <AccountSection
              user={user}
              profile={preScreeningProfile}
              onSignIn={signInWithGoogle}
              onSignOut={signOutUser}
              onSaveProfile={handleSaveProfile}
              onRetakeCheckIn={() => {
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
              ? 'bg-[#A78BFA]/12 border-[#A78BFA]/35 text-[#DDD6FE]'
              : callState === 'listening'
                ? 'bg-[#5EEAD4]/10 border-[#5EEAD4]/30 text-[#99F6E4]'
                : callState === 'connecting'
                  ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                  : 'bg-[#111726] border-slate-800/90 text-slate-400'
          }`}
        >
          {isActiveCall && (
            <span
              className={`w-2 h-2 rounded-full ${
                callState === 'speaking'
                  ? 'bg-[#A78BFA]'
                  : callState === 'listening'
                    ? 'bg-[#5EEAD4]'
                    : 'bg-slate-400 animate-pulse'
              }`}
            />
          )}
          <span>{statusLabel}</span>
          {isActiveCall && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-300">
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
            <p className="text-sm leading-relaxed text-slate-400 line-clamp-2">
              {liveCaption ||
                (callState === 'connecting'
                  ? 'Connecting your quiet line...'
                  : 'Speak naturally in Hinglish or English — I am listening.')}
            </p>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-slate-400 text-balance">
                {preScreeningProfile
                  ? `Ready whenever you are, ${preScreeningProfile.preferredName}. Tap below to talk with ${preScreeningProfile.companionName || 'StillMind'}.`
                  : user
                    ? 'Tap below to begin a private voice call. Past session context is ready.'
                    : 'Tap below to begin a private voice call anytime you need to talk.'}
              </p>

              {/* Quick Voice Choice & Check-In Trigger */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                {preScreeningProfile && (
                  <div
                    role="group"
                    aria-label="Companion voice"
                    className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#111726]/90 border border-slate-800/90"
                  >
                    <button
                      type="button"
                      onClick={() => handleQuickVoiceChange('female')}
                      aria-pressed={preScreeningProfile.companionVoice !== 'male'}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        preScreeningProfile.companionVoice !== 'male'
                          ? 'bg-[#A78BFA]/20 text-[#DDD6FE]'
                          : 'text-slate-400 hover:text-slate-200'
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
                          ? 'bg-[#A78BFA]/20 text-[#DDD6FE]'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Male voice
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setActiveMode('account')}
                  className="text-xs text-slate-400 hover:text-[#5EEAD4] transition-colors cursor-pointer"
                >
                  {preScreeningProfile ? (
                    <span className="underline underline-offset-4 decoration-slate-700 hover:decoration-[#5EEAD4]">
                      Edit profile &amp; companion
                    </span>
                  ) : (
                    <span className="underline underline-offset-4 decoration-slate-700 hover:decoration-[#5EEAD4]">
                      Set up profile in Account
                    </span>
                  )}
                </button>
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
                ? 'opacity-30 border-slate-800 text-slate-500 cursor-not-allowed'
                : isMuted
                  ? 'bg-amber-500/15 border-amber-400/50 text-amber-300 hover:bg-amber-500/25 cursor-pointer'
                  : 'bg-[#121827] border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-600 cursor-pointer'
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
              className="w-20 h-20 rounded-full flex flex-col items-center justify-center bg-rose-500 hover:bg-rose-400 active:scale-95 text-white shadow-lg shadow-rose-500/25 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-300"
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
                  conversationThreadRef.current.filter((m) => !m.callDivider)
                )
              }
              aria-label="Start Call"
              className="w-20 h-20 rounded-full flex flex-col items-center justify-center bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-95 text-[#0B0F19] shadow-lg shadow-[#A78BFA]/25 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5EEAD4]"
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
            className="mt-6 max-w-md px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 text-center flex flex-col items-center gap-2.5"
          >
            <span>{errorMessage || reflectionError}</span>
            {reflectionError && lastCallPayload && (
              <button
                type="button"
                disabled={isGeneratingReflection}
                onClick={() => requestReflection(lastCallPayload)}
                className="px-3.5 py-1.5 rounded-lg bg-[#A78BFA] hover:bg-[#B79CFF] disabled:opacity-50 text-[#0B0F19] font-semibold text-xs transition-colors cursor-pointer"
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
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <VoiceCompanionApp />
    </AuthProvider>
  );
}
