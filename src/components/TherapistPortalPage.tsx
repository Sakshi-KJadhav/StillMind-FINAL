import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Video,
} from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import { ThemeToggle } from './ThemeToggle';
import { TherapistApplyForm } from './TherapistApplyForm';
import { TherapistCallRoom } from './TherapistCallRoom';
import therapistUntanglingImg from '../assets/images/therapist_untangling_thoughts_1795782890072.jpg';
import {
  PRACTICE_TYPE_LABELS,
  type TherapistConnectionInfo,
  type TherapistSelfProfile,
} from '../shared/therapists';

interface TherapistPortalPageProps {
  initialSection?: 'apply' | 'desk';
  therapistToken: string | null;
  onSaveTherapistToken: (token: string) => void;
  onNavigateHome: () => void;
  onNavigateSection: (section: 'apply' | 'desk') => void;
}

const NO_USER_TOKEN = async () => null;

export function TherapistPortalPage({
  initialSection = 'apply',
  therapistToken,
  onSaveTherapistToken,
  onNavigateHome,
  onNavigateSection,
}: TherapistPortalPageProps) {
  const [section, setSection] = useState<'apply' | 'desk'>(initialSection);
  const [myProfile, setMyProfile] = useState<TherapistSelfProfile | null>(null);
  const [loadingDesk, setLoadingDesk] = useState(false);
  const [deskError, setDeskError] = useState<string | null>(null);
  const [incomingCalls, setIncomingCalls] = useState<TherapistConnectionInfo[]>([]);
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [activeCall, setActiveCall] = useState<TherapistConnectionInfo | null>(null);

  const deskWsRef = useRef<WebSocket | null>(null);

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
        const incRes = await fetch('/api/therapists/me/incoming', {
          credentials: 'include',
          headers,
        });
        if (incRes.ok) {
          const incData = await incRes.json();
          setIncomingCalls(
            Array.isArray(incData.connections) ? incData.connections : []
          );
        }
      }
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to load Therapist Desk.'
      );
    } finally {
      setLoadingDesk(false);
    }
  }, [therapistToken]);

  useEffect(() => {
    if (section === 'desk') {
      void loadMyTherapistProfile();
    }
  }, [section, loadMyTherapistProfile]);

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

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'therapist_listen',
          idToken: '',
          therapistToken,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'incoming_snapshot' && Array.isArray(msg.connections)) {
          setIncomingCalls(msg.connections);
        } else if (msg.type === 'incoming_call' && msg.connection) {
          setIncomingCalls((prev) => [
            msg.connection,
            ...prev.filter((c) => c.roomCode !== msg.connection.roomCode),
          ]);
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
      try {
        ws.close();
      } catch {
        // Ignore
      }
      deskWsRef.current = null;
    };
  }, [section, myProfile, therapistToken, activeCall]);

  const handleUpdateAvailability = async (patch: {
    isAvailableNow?: boolean;
    supportsVideo?: boolean;
    supportsVoice?: boolean;
  }) => {
    if (!myProfile || !therapistToken || updatingAvailability) return;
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
    } catch (err: unknown) {
      setDeskError(
        err instanceof Error ? err.message : 'Unable to update availability.'
      );
    } finally {
      setUpdatingAvailability(false);
    }
  };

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

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-10 sm:py-14">
        {activeCall ? (
          <TherapistCallRoom
            connection={activeCall}
            role="therapist"
            getIdToken={NO_USER_TOKEN}
            therapistToken={therapistToken}
            onCallEnded={() => {
              setActiveCall(null);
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

              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800/90 aspect-[4/3] bg-slate-100 dark:bg-[#101626] shadow-xs dark:shadow-none">
                <img
                  src={therapistUntanglingImg}
                  alt="Illustration of a compassionate therapist gently helping a client untangle complex knotted thoughts into calm ribbons"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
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
                  Manage your live call availability and answer incoming client
                  video or voice calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchSection('apply')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 dark:border-slate-700/80 dark:bg-[#121827] dark:hover:bg-[#172033] text-xs font-medium dark:text-slate-200 cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
                <span>Update Credentials</span>
              </button>
            </div>

            {deskError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/35 px-4 py-3 text-xs dark:text-rose-200"
              >
                {deskError}
              </div>
            )}

            {loadingDesk ? (
              <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
                Loading your Therapist Desk...
              </div>
            ) : !myProfile ? (
              <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-8 sm:p-10 text-center space-y-4 shadow-xs dark:shadow-none">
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
                <button
                  type="button"
                  onClick={() => switchSection('apply')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Go to Application Form
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Practitioner Verification & Live Availability Card */}
                <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xs dark:shadow-none">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {myProfile.credentialStatus === 'verified_licensed' ||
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
                      <span
                        aria-hidden="true"
                        className="text-slate-400 dark:text-slate-600"
                      >
                        ·
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {myProfile.licenseNumber}
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-slate-400 dark:text-slate-600"
                      >
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {myProfile.licenseBody}
                      </span>
                    </div>

                    <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                      {myProfile.fullName}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {PRACTICE_TYPE_LABELS[myProfile.practiceType]} ·{' '}
                      {myProfile.qualification} · {myProfile.region} ·{' '}
                      <span className="tabular-nums">
                        {myProfile.sessionsCompleted} completed sessions
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <button
                      type="button"
                      disabled={updatingAvailability}
                      onClick={() =>
                        void handleUpdateAvailability({
                          isAvailableNow: !myProfile.isAvailableNow,
                        })
                      }
                      className={`min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer whitespace-nowrap ${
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
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer whitespace-nowrap ${
                        myProfile.supportsVoice
                          ? 'border-teal-500 bg-teal-50 text-teal-900 dark:border-[#5EEAD4]/60 dark:bg-[#5EEAD4]/15 dark:text-slate-100'
                          : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#0B0F19] dark:text-slate-400'
                      }`}
                    >
                      Voice {myProfile.supportsVoice ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>

                {/* Incoming Client Calls Queue */}
                <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-6 space-y-4 shadow-xs dark:shadow-none">
                  <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800/80">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Incoming Client Sessions
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        Each connected client automatically shares their saved
                        AI reflection memory and mindset check-in.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadMyTherapistProfile()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 dark:border-slate-700/80 dark:bg-[#141B2D] dark:text-slate-200 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {incomingCalls.length === 0 ? (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 py-6 text-center">
                      {myProfile.isAvailableNow
                        ? 'Waiting for a client to connect. New video and voice requests appear here automatically.'
                        : 'You are currently Offline. Toggle "Go Online" above so clients can reach you.'}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {incomingCalls.map((conn) => (
                        <div
                          key={conn.roomCode}
                          className="rounded-xl bg-slate-50 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800/90 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                              <span>{conn.clientAlias}</span>
                              <span
                                aria-hidden="true"
                                className="text-slate-400 dark:text-slate-500"
                              >
                                ·
                              </span>
                              <span className="text-xs text-teal-700 dark:text-[#5EEAD4]">
                                {conn.callMode === 'video'
                                  ? 'Video Call Request'
                                  : 'Voice Call Request'}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-slate-400 dark:text-slate-500"
                              >
                                ·
                              </span>
                              <span className="text-xs font-normal text-slate-600 dark:text-slate-400 tabular-nums">
                                {conn.sharedMemorySnapshot?.reflections
                                  .length ?? 0}{' '}
                                reflection cards attached
                              </span>
                            </div>
                            {conn.sharedMemorySnapshot?.mindsetLabel && (
                              <p className="text-xs text-slate-700 dark:text-slate-300">
                                Mindset:{' '}
                                {conn.sharedMemorySnapshot.mindsetLabel}
                                {conn.sharedMemorySnapshot.primaryReason
                                  ? ` · ${conn.sharedMemorySnapshot.primaryReason}`
                                  : ''}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setActiveCall(conn)}
                            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-600 text-white dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
                        </div>
                      ))}
                    </div>
                  )}
                </div>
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
