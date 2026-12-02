import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Mic,
  MicOff,
  PhoneOff,
  ShieldCheck,
  Video,
  VideoOff,
} from 'lucide-react';
import type { TherapistConnectionInfo } from '../shared/therapists';

interface TherapistCallRoomProps {
  connection: TherapistConnectionInfo;
  role: 'client' | 'therapist';
  getIdToken: () => Promise<string | null>;
  therapistToken?: string | null;
  clientRoomToken?: string | null;
  onCallEnded: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function TherapistCallRoom({
  connection,
  role,
  getIdToken,
  therapistToken,
  clientRoomToken,
  onCallEnded,
}: TherapistCallRoomProps) {
  const [peerState, setPeerState] = useState<
    'connecting_media' | 'waiting_peer' | 'negotiating' | 'connected' | 'ended'
  >('connecting_media');
  const [statusNote, setStatusNote] = useState('Preparing camera and microphone...');
  const [error, setError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(connection.callMode === 'voice');
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const cleanedUpRef = useRef(false);

  const cleanup = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
  }, []);

  useEffect(() => {
    cleanedUpRef.current = false;
    let active = true;

    const setupCall = async () => {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video:
              connection.callMode === 'video'
                ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
                : false,
          });
        } catch (mediaErr) {
          if (connection.callMode === 'video') {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (active) {
              setCameraOff(true);
              setStatusNote('Camera unavailable — continuing with live voice.');
            }
          } else {
            throw mediaErr;
          }
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        setHasLocalVideo(stream.getVideoTracks().length > 0);
        if (localVideoRef.current && stream.getVideoTracks().length > 0) {
          localVideoRef.current.srcObject = stream;
        }

        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });

        pc.ontrack = (event) => {
          const [remoteStream] = event.streams;
          if (!remoteStream) return;
          if (remoteStream.getVideoTracks().length > 0) {
            setHasRemoteVideo(true);
            if (remoteVideoRef.current) {
              remoteVideoRef.current.srcObject = remoteStream;
            }
          }
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;
          }
        };

        pc.onconnectionstatechange = () => {
          if (!active) return;
          if (pc.connectionState === 'connected') {
            setPeerState('connected');
            setStatusNote('Connected live');
          } else if (
            pc.connectionState === 'disconnected' ||
            pc.connectionState === 'failed'
          ) {
            setStatusNote('Connection interrupted — trying to recover...');
          }
        };

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/therapist-call`);
        wsRef.current = ws;

        pc.onicecandidate = (event) => {
          if (event.candidate && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'signal',
                roomCode: connection.roomCode,
                payload: { kind: 'ice', candidate: event.candidate },
              })
            );
          }
        };

        const idToken = await getIdToken();

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'join',
              roomCode: connection.roomCode,
              role,
              idToken: idToken ?? '',
              therapistToken: therapistToken ?? '',
              clientRoomToken: clientRoomToken ?? '',
            })
          );
        };

        const createAndSendOffer = async () => {
          if (!pcRef.current || ws.readyState !== WebSocket.OPEN) return;
          setPeerState('negotiating');
          setStatusNote('Connecting audio & video...');
          const offer = await pcRef.current.createOffer();
          await pcRef.current.setLocalDescription(offer);
          ws.send(
            JSON.stringify({
              type: 'signal',
              roomCode: connection.roomCode,
              payload: { kind: 'offer', sdp: offer },
            })
          );
        };

        const flushIce = async () => {
          if (!pcRef.current) return;
          while (pendingIceRef.current.length > 0) {
            const candidate = pendingIceRef.current.shift();
            if (candidate) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
            }
          }
        };

        ws.onmessage = async (event) => {
          let msg: {
            type?: string;
            peerPresent?: boolean;
            message?: string;
            payload?: {
              kind?: string;
              sdp?: RTCSessionDescriptionInit;
              candidate?: RTCIceCandidateInit;
            };
          };
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }

          if (msg.type === 'error') {
            setError(msg.message || 'Could not join therapist call.');
            return;
          }

          if (msg.type === 'joined') {
            startTimeRef.current = Date.now();
            timerRef.current = window.setInterval(() => {
              setElapsedSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000));
            }, 1000);

            if (msg.peerPresent) {
              if (role === 'client') {
                await createAndSendOffer();
              } else {
                setPeerState('negotiating');
                setStatusNote('Connecting with client...');
              }
            } else {
              setPeerState('waiting_peer');
              setStatusNote(
                role === 'client'
                  ? `Waiting for ${connection.therapistName} to join...`
                  : `Joining ${connection.clientAlias}'s session...`
              );
            }
            return;
          }

          if (msg.type === 'peer_joined') {
            if (role === 'client') {
              await createAndSendOffer();
            } else {
              setPeerState('negotiating');
              setStatusNote('Peer joined — establishing call...');
            }
            return;
          }

          if (msg.type === 'signal' && msg.payload && pcRef.current) {
            const p = msg.payload;
            if (p.kind === 'offer' && p.sdp) {
              setPeerState('negotiating');
              await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
              await flushIce();
              const answer = await pcRef.current.createAnswer();
              await pcRef.current.setLocalDescription(answer);
              ws.send(
                JSON.stringify({
                  type: 'signal',
                  roomCode: connection.roomCode,
                  payload: { kind: 'answer', sdp: answer },
                })
              );
            } else if (p.kind === 'answer' && p.sdp) {
              await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
              await flushIce();
            } else if (p.kind === 'ice' && p.candidate) {
              if (pcRef.current.remoteDescription) {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate));
              } else {
                pendingIceRef.current.push(p.candidate);
              }
            }
            return;
          }

          if (msg.type === 'peer_left') {
            setHasRemoteVideo(false);
            setPeerState('waiting_peer');
            setStatusNote(
              role === 'client'
                ? `${connection.therapistName} stepped out of the room.`
                : `${connection.clientAlias} left the call.`
            );
            return;
          }

          if (msg.type === 'call_ended') {
            setPeerState('ended');
            cleanup();
            onCallEnded();
          }
        };
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Microphone/camera access is needed to connect.'
        );
      }
    };

    void setupCall();

    return () => {
      active = false;
      cleanup();
    };
  }, [
    connection.roomCode,
    connection.callMode,
    connection.therapistName,
    connection.clientAlias,
    role,
    getIdToken,
    therapistToken,
    clientRoomToken,
    cleanup,
    onCallEnded,
  ]);

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraOff(next);
  };

  const handleEndCall = async () => {
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      if (therapistToken) headers['X-Therapist-Token'] = therapistToken;
      if (clientRoomToken) headers['X-Room-Client-Token'] = clientRoomToken;

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'end_call',
            roomCode: connection.roomCode,
            durationSeconds: elapsedSeconds,
          })
        );
      }

      await fetch(
        `/api/therapist-connections/${encodeURIComponent(connection.roomCode)}/end`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ durationSeconds: elapsedSeconds }),
        }
      );
    } catch {
      // Proceed with local cleanup
    } finally {
      cleanup();
      onCallEnded();
    }
  };

  const snapshot = connection.sharedMemorySnapshot;
  const peerDisplayName =
    role === 'client' ? connection.therapistName : connection.clientAlias;

  return (
    <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 py-2">
      {/* Live Video / Voice Call Stage */}
      <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 overflow-hidden flex flex-col shadow-xs dark:shadow-none">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {peerDisplayName}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 mt-0.5">
              <span>
                {connection.callMode === 'video' ? 'Video session' : 'Voice session'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-teal-700 dark:text-[#5EEAD4] font-medium">
                {statusNote}
              </span>
            </div>
          </div>

          <div className="font-mono tabular-nums text-sm text-slate-800 dark:text-slate-200 shrink-0">
            {formatTimer(elapsedSeconds)}
          </div>
        </div>

        <div className="relative flex-1 min-h-[340px] sm:min-h-[420px] bg-[#0B101B] flex items-center justify-center overflow-hidden">
          <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

          {connection.callMode === 'video' && (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${
                hasRemoteVideo ? 'block' : 'hidden'
              }`}
            />
          )}

          {(!hasRemoteVideo || connection.callMode === 'voice') && (
            <div className="text-center px-6 py-10 space-y-3">
              <div
                className="w-24 h-24 rounded-full mx-auto flex items-center justify-center font-display text-3xl text-[#0B0F19]"
                style={{
                  background:
                    'radial-gradient(circle at 35% 35%, #5EEAD4 0%, #A78BFA 78%)',
                }}
              >
                {peerDisplayName.charAt(0).toUpperCase()}
              </div>
              <div className="text-base font-medium text-slate-100">
                {peerDisplayName}
              </div>
              <p className="text-xs text-slate-300 max-w-xs mx-auto">
                {peerState === 'connected'
                  ? connection.callMode === 'voice'
                    ? 'Private encrypted voice call connected.'
                    : 'Connected — remote camera is off.'
                  : statusNote}
              </p>
            </div>
          )}

          {/* Local PiP Camera View */}
          {connection.callMode === 'video' && hasLocalVideo && !cameraOff && (
            <div className="absolute bottom-4 right-4 w-36 sm:w-44 aspect-video rounded-xl overflow-hidden border border-slate-700/90 bg-[#121827] shadow-xl">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {error && (
            <div className="absolute inset-x-4 top-4 p-3 rounded-xl bg-rose-500/20 border border-rose-500/50 text-xs text-rose-100 text-center">
              {error}
            </div>
          )}
        </div>

        {/* Call Controls */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B] flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={toggleMic}
            aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`min-h-[46px] min-w-[46px] px-4 rounded-full border inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
              micMuted
                ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-200'
                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100 dark:bg-[#161E31] dark:border-slate-700 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{micMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          {connection.callMode === 'video' && hasLocalVideo && (
            <button
              type="button"
              onClick={toggleCamera}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              className={`min-h-[46px] min-w-[46px] px-4 rounded-full border inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
                cameraOff
                  ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-200'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100 dark:bg-[#161E31] dark:border-slate-700 dark:text-slate-200 dark:hover:text-white'
              }`}
            >
              {cameraOff ? (
                <VideoOff className="w-4 h-4" />
              ) : (
                <Video className="w-4 h-4" />
              )}
              <span>{cameraOff ? 'Camera Off' : 'Camera On'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleEndCall}
            className="min-h-[46px] px-6 rounded-full bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-lg shadow-rose-500/20"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End Session</span>
          </button>
        </div>
      </div>

      {/* Shared Reflection Memory Context Panel */}
      <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-5 flex flex-col gap-4 max-h-[600px] overflow-y-auto shadow-xs dark:shadow-none">
        <div className="pb-3.5 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
            <BookOpen className="w-4 h-4" />
            <span>Shared Reflection Memory</span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
            Automatically shared with {connection.therapistName} under StillMind
            Terms &amp; Conditions for session continuity.
          </p>
        </div>

        <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
          <div>
            <span className="text-slate-500 dark:text-slate-400">
              Client Alias:{' '}
            </span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {snapshot?.clientAlias || connection.clientAlias}
            </span>
          </div>
          {snapshot?.mindsetLabel && (
            <div>
              <span className="text-slate-500 dark:text-slate-400">
                Mindset Check-In:{' '}
              </span>
              <span className="text-teal-700 dark:text-[#5EEAD4] font-medium">
                {snapshot.mindsetLabel}
              </span>
            </div>
          )}
          {snapshot?.primaryReason && (
            <div>
              <span className="text-slate-500 dark:text-slate-400">
                Current Focus:{' '}
              </span>
              <span className="text-slate-800 dark:text-slate-200">
                {snapshot.primaryReason}
              </span>
            </div>
          )}
          {snapshot?.reasonDetails && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
              “{snapshot.reasonDetails}”
            </p>
          )}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
            <span>Recent AI Reflection Summaries</span>
          </div>

          {!snapshot?.reflections || snapshot.reflections.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              No prior saved reflection cards yet — only the client’s current
              mindset check-in note was attached.
            </p>
          ) : (
            snapshot.reflections.map((ref) => (
              <div
                key={ref.id}
                className="pb-3 border-b border-slate-200 dark:border-slate-800/70 last:border-b-0 space-y-1.5"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                  <span>
                    {new Date(ref.startedAt).toLocaleDateString('en-IN', {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                  {ref.moodScore !== null && (
                    <span className="font-mono tabular-nums text-teal-700 dark:text-[#5EEAD4] font-medium">
                      Mood {ref.moodScore}/10
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {ref.moodLabel || 'Session Reflection'}
                </div>
                {ref.summary && (
                  <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                    {ref.summary}
                  </p>
                )}
                {ref.takeaways.length > 0 && (
                  <ul className="space-y-0.5">
                    {ref.takeaways.slice(0, 3).map((t, i) => (
                      <li
                        key={i}
                        className="text-[11px] text-slate-600 dark:text-slate-400"
                      >
                        • {t}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
