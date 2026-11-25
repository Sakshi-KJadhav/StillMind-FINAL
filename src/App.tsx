import { useCallback, useEffect, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Shield } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useVoiceCall } from './hooks/useVoiceCall';
import { BreathingOrb } from './components/BreathingOrb';
import { OnboardingModal } from './components/OnboardingModal';
import { EmergencyOverlay } from './components/EmergencyOverlay';
import { ReflectionCard } from './components/ReflectionCard';
import { MemoryDrawer } from './components/MemoryDrawer';
import type { ReflectionReportData } from './utils/exportReport';
import {
  sanitizePreScreeningProfile,
  type PreScreeningProfile,
} from './shared/preScreening';

const PRESCREENING_STORAGE_KEY = 'stillmind_prescreening_v1';

function loadStoredPreScreening(): PreScreeningProfile | null {
  try {
    const raw = window.localStorage.getItem(PRESCREENING_STORAGE_KEY);
    if (!raw) return null;
    return sanitizePreScreeningProfile(JSON.parse(raw));
  } catch {
    return null;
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

  const [manualEmergencyOpen, setManualEmergencyOpen] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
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
  } = useVoiceCall(getIdToken);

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
  };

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

  const handleEndCall = useCallback(async () => {
    const result = endCall();
    setLastCallPayload(result);
    await requestReflection(result);
  }, [endCall, requestReflection]);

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
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex flex-col relative overflow-hidden">
      {/* Subtle midnight ambient gradient */}
      <div
        className="pointer-events-none fixed inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(167,139,250,0.08) 0%, rgba(94,234,212,0.04) 35%, rgba(11,15,25,0) 70%)',
        }}
      />

      {/* Discreet Privacy Header */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-6">
        <span className="font-display text-xl font-medium tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          StillMind
        </span>

        <div className="flex items-center gap-3 shrink-0">
          {!user && (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="hidden sm:inline-flex min-h-[40px] items-center px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Sign in for Memory
            </button>
          )}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-800/90 bg-[#111726]/80 hover:bg-[#161E31] text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Shield className="w-3.5 h-3.5 text-[#5EEAD4]" />
            <span>Memory &amp; Privacy</span>
          </button>
        </div>
      </header>

      {/* Main Call Canvas */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 pb-12 pt-4">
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
        <div className="min-h-[3.5rem] max-w-md w-full text-center mt-5 mb-8 px-4 flex flex-col items-center justify-center gap-2">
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
                  ? `Ready whenever you are, ${preScreeningProfile.preferredName}. Tap below to begin your private voice call.`
                  : user
                    ? 'Tap below to begin a private voice call. Past session context is ready.'
                    : 'Tap below to begin a private voice call anytime you need to talk.'}
              </p>
              <button
                type="button"
                onClick={() => setShowOnboarding(true)}
                className="text-xs text-slate-400 hover:text-[#5EEAD4] transition-colors cursor-pointer"
              >
                {preScreeningProfile ? (
                  <>
                    <span>{preScreeningProfile.mindsetLabel}</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-600">
                      ·
                    </span>
                    <span className="underline underline-offset-4 decoration-slate-700 hover:decoration-[#5EEAD4]">
                      Update check-in
                    </span>
                  </>
                ) : (
                  <span className="underline underline-offset-4 decoration-slate-700 hover:decoration-[#5EEAD4]">
                    Complete pre-screening check-in
                  </span>
                )}
              </button>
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
              onClick={() => startCall(preScreeningProfile)}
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

      {/* Modals & Overlays */}
      <OnboardingModal
        open={showOnboarding}
        initialProfile={preScreeningProfile}
        allowClose={preScreeningProfile !== null}
        onComplete={handleCompletePreScreening}
        onTriggerEmergency={handleTriggerPreScreenEmergency}
        onClose={() => setShowOnboarding(false)}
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

      <MemoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        user={user}
        getIdToken={getIdToken}
        onSignIn={signInWithGoogle}
        onSignOut={signOutUser}
        refreshKey={memoryRefreshKey}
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
