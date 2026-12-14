import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  FileText,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  COMMUNICATION_TONE_OPTIONS,
  type CommunicationToneOption,
  type SharedReflectionSnapshot,
  type TherapistCallMode,
  type TherapistConnectionInfo,
  type TherapistRoomMessage,
} from '../shared/therapists';

interface TherapistCallRoomProps {
  connection: TherapistConnectionInfo;
  role: 'client' | 'therapist';
  getIdToken: () => Promise<string | null>;
  therapistToken?: string | null;
  clientRoomToken?: string | null;
  demoMode?: boolean;
  onCallEnded: (reason?: 'ended' | 'expired') => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 2,
};

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function describeMediaError(err: unknown): string {
  const name =
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera/microphone permission was denied. Allow camera & mic in your browser address bar, then click Turn On Camera.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera device was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is currently in use by another app or tab. Close other video apps and try again.';
  }
  return err instanceof Error
    ? err.message
    : 'Unable to access camera or microphone.';
}

export function TherapistCallRoom({
  connection,
  role,
  getIdToken,
  therapistToken,
  clientRoomToken,
  demoMode = false,
  onCallEnded,
}: TherapistCallRoomProps) {
  const [demoRole, setDemoRole] = useState<'client' | 'therapist'>(role);
  const [demoCallMode, setDemoCallMode] = useState<TherapistCallMode>(
    connection.callMode
  );

  const effectiveRole = demoMode ? demoRole : role;
  const effectiveCallMode = demoMode ? demoCallMode : connection.callMode;
  const isTherapistCameraRequired = effectiveCallMode === 'video' && effectiveRole === 'therapist';

  const [peerState, setPeerState] = useState<
    'connecting_media' | 'waiting_peer' | 'negotiating' | 'connected' | 'ended'
  >('connecting_media');
  const [statusNote, setStatusNote] = useState('Preparing camera and microphone...');
  const [error, setError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(effectiveCallMode === 'voice');
  const [startingCamera, setStartingCamera] = useState(
    effectiveCallMode === 'video'
  );
  const [hasLocalAudio, setHasLocalAudio] = useState(false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteAudio, setHasRemoteAudio] = useState(false);
  const [peerCameraOn, setPeerCameraOn] = useState<boolean | null>(null);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  const callStartStorageKey = `stillmind_call_started_${connection.roomCode}`;
  const initialSavedStartMs = (() => {
    if (demoMode) return null;
    try {
      const raw = window.sessionStorage.getItem(callStartStorageKey);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= Date.now()) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage restriction
    }
    if (connection.status === 'active') {
      const dbMs = Date.parse(connection.startedAt);
      if (Number.isFinite(dbMs) && dbMs > 0 && dbMs <= Date.now()) {
        return dbMs;
      }
    }
    return null;
  })();

  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    initialSavedStartMs
      ? Math.max(0, Math.floor((Date.now() - initialSavedStartMs) / 1000))
      : 0
  );
  const [expiresAtIso, setExpiresAtIso] = useState<string | null>(
    connection.expiresAt ?? null
  );
  const [answerSecondsLeft, setAnswerSecondsLeft] = useState<number | null>(() => {
    if (!connection.expiresAt) return null;
    const ms = Date.parse(connection.expiresAt) - Date.now();
    return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : null;
  });

  const [videoZoom, setVideoZoom] = useState(1);
  const [videoPan, setVideoPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);
  const [isCallExpanded, setIsCallExpanded] = useState(false);
  const [swapVideoFeeds, setSwapVideoFeeds] = useState(false);

  const [liveSnapshot, setLiveSnapshot] = useState<SharedReflectionSnapshot | null>(
    connection.sharedMemorySnapshot
  );
  const [showShareReflectionForm, setShowShareReflectionForm] = useState(false);
  const [newRefTitle, setNewRefTitle] = useState('');
  const [newRefScore, setNewRefScore] = useState(6);
  const [newRefSummary, setNewRefSummary] = useState('');

  const [roomMessages, setRoomMessages] = useState<TherapistRoomMessage[]>(() =>
    demoMode
      ? [
          {
            id: 'demo-welcome-1',
            senderRole: 'therapist',
            senderName: connection.therapistName,
            text: 'Welcome to the session preview. Your shared reflection context is visible on the right—feel free to send a message or switch roles above.',
            timestamp: new Date().toISOString(),
          },
        ]
      : []
  );
  const [draftMessage, setDraftMessage] = useState('');
  const [asideTab, setAsideTab] = useState<'reflections' | 'guidance' | 'clinical_notes'>(
    'reflections'
  );
  const [planTone, setPlanTone] = useState<CommunicationToneOption>('warm_validating');
  const [planGuidance, setPlanGuidance] = useState('');
  const [planSolutions, setPlanSolutions] = useState('');
  const [planCoping, setPlanCoping] = useState('');
  const [planAvoid, setPlanAvoid] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const [matchedClientUserId, setMatchedClientUserId] = useState<number | null>(null);
  const [noteHistory, setNoteHistory] = useState('');
  const [noteTriggers, setNoteTriggers] = useState('');
  const [noteProgress, setNoteProgress] = useState('');
  const [noteNextFocus, setNoteNextFocus] = useState('');
  const [noteSafetyFlag, setNoteSafetyFlag] = useState(false);
  const [noteSafetyNote, setNoteSafetyNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteNotice, setNoteNotice] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const videoDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream>(new MediaStream());
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const mediaAcquirePromiseRef = useRef<Promise<void> | null>(null);

  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const isSettingRemoteAnswerPendingRef = useRef(false);
  const peerPresentRef = useRef(false);

  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(initialSavedStartMs ?? Date.now());
  const cleanedUpRef = useRef(false);
  const micMeterCtxRef = useRef<AudioContext | null>(null);
  const micMeterRafRef = useRef<number | null>(null);
  const wsHeartbeatRef = useRef<number | null>(null);
  const wsReconnectTimerRef = useRef<number | null>(null);
  const peerStateRef = useRef(peerState);
  useEffect(() => {
    peerStateRef.current = peerState;
  }, [peerState]);

  const getIdTokenRef = useRef(getIdToken);
  const onCallEndedRef = useRef(onCallEnded);
  useEffect(() => {
    getIdTokenRef.current = getIdToken;
  }, [getIdToken]);
  useEffect(() => {
    onCallEndedRef.current = onCallEnded;
  }, [onCallEnded]);

  useEffect(() => {
    setLiveSnapshot(connection.sharedMemorySnapshot);
  }, [connection.sharedMemorySnapshot]);

  useEffect(() => {
    if (effectiveRole !== 'therapist' || demoMode || !therapistToken) return;
    let active = true;
    fetch('/api/therapists/me/care-plans', {
      credentials: 'include',
      headers: {
        'X-Therapist-Token': therapistToken,
        'X-Requested-With': 'XMLHttpRequest',
      },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !Array.isArray(d?.clients)) return;
        const match = d.clients.find(
          (c: { lastRoomCode?: string }) => c.lastRoomCode === connection.roomCode
        );
        if (match?.clientUserId) {
          setMatchedClientUserId(match.clientUserId);
        }
        const plan = match?.carePlan;
        if (plan) {
          setPlanTone(plan.communicationTone ?? 'warm_validating');
          setPlanGuidance(plan.sessionGuidanceSummary ?? '');
          setPlanSolutions(plan.keyThemesAndSolutions ?? '');
          setPlanCoping(
            Array.isArray(plan.copingExercises) ? plan.copingExercises.join('\n') : ''
          );
          setPlanAvoid(plan.topicsToAvoid ?? '');
        }
        const note = match?.clinicalNote;
        if (note) {
          setNoteHistory(note.presentingHistory ?? '');
          setNoteTriggers(note.triggersAndPatterns ?? '');
          setNoteProgress(note.progressNotes ?? '');
          setNoteNextFocus(note.nextSessionFocus ?? '');
          setNoteSafetyFlag(Boolean(note.safetyFlag));
          setNoteSafetyNote(note.safetyFlagNote ?? '');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [effectiveRole, demoMode, therapistToken, connection.roomCode]);

  const handleSaveSessionClinicalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteNotice(null);
    setNoteError(null);
    if (demoMode) {
      setNoteNotice(
        'Preview saved! In live sessions, confidential case notes stay strictly therapist-only.'
      );
      return;
    }
    if (!therapistToken) {
      setNoteError('Therapist Desk session token missing.');
      return;
    }
    setSavingNote(true);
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
          clientUserId: matchedClientUserId,
          roomCode: connection.roomCode,
          clientAlias: connection.clientAlias,
          presentingHistory: noteHistory.trim(),
          triggersAndPatterns: noteTriggers.trim(),
          progressNotes: noteProgress.trim(),
          nextSessionFocus: noteNextFocus.trim(),
          safetyFlag: noteSafetyFlag,
          safetyFlagNote: noteSafetyFlag ? noteSafetyNote.trim() : '',
          confidentialityAttested: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save confidential clinical notes.');
      }
      setNoteNotice(
        'Saved strictly confidential case notes. Only you can view or update these notes.'
      );
    } catch (err: unknown) {
      setNoteError(
        err instanceof Error ? err.message : 'Unable to save confidential clinical notes.'
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveSessionCarePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanNotice(null);
    setPlanError(null);
    if (demoMode) {
      setPlanNotice(
        'Preview saved! In live sessions, this updates the client’s between-session StillMind AI companion immediately.'
      );
      return;
    }
    if (!therapistToken) {
      setPlanError('Therapist Desk session token missing.');
      return;
    }
    setSavingPlan(true);
    try {
      const copingExercises = planCoping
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
          roomCode: connection.roomCode,
          clientAlias: connection.clientAlias,
          communicationTone: planTone,
          sessionGuidanceSummary: planGuidance.trim(),
          keyThemesAndSolutions: planSolutions.trim(),
          copingExercises,
          topicsToAvoid: planAvoid.trim(),
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save session AI care plan.');
      }
      setPlanNotice(
        connection.hasSignedInClient
          ? 'Saved! Client’s AI companion now aligns with this guidance between sessions.'
          : 'Saved to client record (AI companion sync activates once the client signs in).'
      );
    } catch (err: unknown) {
      setPlanError(
        err instanceof Error ? err.message : 'Unable to save session AI care plan.'
      );
    } finally {
      setSavingPlan(false);
    }
  };

  // Keep local <video> element srcObject bound cleanly with a live video-only MediaStream
  const syncLocalVideoElement = useCallback((forceRebind = false) => {
    const vidEl = localVideoRef.current;
    const stream = localStreamRef.current;
    if (!vidEl || !stream) return;
    const liveVideoTracks = stream
      .getVideoTracks()
      .filter((t) => t.readyState === 'live');
    if (liveVideoTracks.length === 0) return;

    const currentStream = vidEl.srcObject as MediaStream | null;
    const currentTrackId = currentStream?.getVideoTracks?.()?.[0]?.id;
    if (forceRebind || currentTrackId !== liveVideoTracks[0].id) {
      vidEl.srcObject = new MediaStream(liveVideoTracks);
    }
    vidEl.play().catch(() => {
      // Muted local preview should autoplay cleanly
    });
  }, []);

  const syncRemoteMediaElements = useCallback((forceRebind = false) => {
    const remoteStream = remoteStreamRef.current;
    if (remoteVideoRef.current && remoteStream.getVideoTracks().length > 0) {
      if (forceRebind || remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = null;
        remoteVideoRef.current.srcObject = remoteStream;
      }
      remoteVideoRef.current.play().catch(() => {
        // Remote video is muted; audio plays via remoteAudioRef
      });
    }
    if (remoteAudioRef.current && remoteStream.getAudioTracks().length > 0) {
      if (forceRebind || remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = null;
        remoteAudioRef.current.srcObject = remoteStream;
      }
      remoteAudioRef.current.volume = 1;
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current
        .play()
        .then(() => {
          setAudioPlaybackBlocked(false);
        })
        .catch(() => {
          setAudioPlaybackBlocked(true);
        });
    }
  }, []);

  useEffect(() => {
    if (hasLocalVideo && !cameraOff) {
      syncLocalVideoElement(true);
    }
  }, [hasLocalVideo, cameraOff, effectiveCallMode, effectiveRole, syncLocalVideoElement]);

  useEffect(() => {
    syncRemoteMediaElements();
  }, [hasRemoteVideo, hasRemoteAudio, syncRemoteMediaElements]);

  const stopMicMeter = useCallback(() => {
    if (micMeterRafRef.current !== null) {
      cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = null;
    }
    if (micMeterCtxRef.current) {
      micMeterCtxRef.current.close().catch(() => undefined);
      micMeterCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startMicMeter = useCallback(
    (stream: MediaStream) => {
      stopMicMeter();
      if (stream.getAudioTracks().length === 0) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        micMeterCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (!micMeterCtxRef.current) return;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = data.length > 0 ? sum / data.length : 0;
          setMicLevel(Math.min(100, Math.round((avg / 64) * 100)));
          micMeterRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Non-fatal mic level visualization
      }
    },
    [stopMicMeter]
  );

  const sendMediaState = useCallback(
    (cameraOn: boolean, micOn: boolean) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'media_state',
            roomCode: connection.roomCode,
            payload: { cameraOn, micOn },
          })
        );
      }
    },
    [connection.roomCode]
  );

  const sendOfferNow = useCallback(async () => {
    const pc = pcRef.current;
    const ws = wsRef.current;
    if (!pc || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (makingOfferRef.current) return;
    try {
      makingOfferRef.current = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      ws.send(
        JSON.stringify({
          type: 'signal',
          roomCode: connection.roomCode,
          payload: { kind: 'offer', sdp: pc.localDescription },
        })
      );
    } catch {
      // Non-fatal offer retry handled by negotiation
    } finally {
      makingOfferRef.current = false;
    }
  }, [connection.roomCode]);

  const requestVideoStream = useCallback(async (): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access is not supported in this browser.');
    }

    const getErrName = (err: unknown): string =>
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      typeof (err as { name?: unknown }).name === 'string'
        ? (err as { name: string }).name
        : '';

    const constraintsToTry: MediaStreamConstraints[] = [
      { video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } },
      { video: { width: { ideal: 640 }, height: { ideal: 480 } } },
      { video: true },
    ];

    let lastErr: unknown = null;
    for (const constraints of constraintsToTry) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
        const errName = getErrName(err);
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          throw err;
        }
      }
    }

    // Brief retry delays let the browser finish releasing the camera handle after a page refresh
    const lastErrName = getErrName(lastErr);
    if (
      lastErrName === 'NotReadableError' ||
      lastErrName === 'TrackStartError' ||
      lastErrName === 'AbortError'
    ) {
      for (const delayMs of [450, 850]) {
        await new Promise((resolve) => window.setTimeout(resolve, delayMs));
        try {
          return await navigator.mediaDevices.getUserMedia({ video: true });
        } catch (retryErr) {
          lastErr = retryErr;
        }
      }

      // If default camera is occupied/virtual, try each enumerated video input device explicitly
      if (navigator.mediaDevices.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter(
            (d) => d.kind === 'videoinput' && Boolean(d.deviceId)
          );
          for (const dev of videoInputs) {
            try {
              return await navigator.mediaDevices.getUserMedia({
                video: { deviceId: { exact: dev.deviceId } },
              });
            } catch (devErr) {
              lastErr = devErr;
            }
          }
        } catch {
          // Ignore device enumeration errors
        }
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error('Unable to start camera.');
  }, []);

  const syncCallTimer = useCallback(
    (authoritativeStartMs?: number | null) => {
      if (
        typeof authoritativeStartMs === 'number' &&
        Number.isFinite(authoritativeStartMs) &&
        authoritativeStartMs > 0 &&
        authoritativeStartMs <= Date.now() + 5000
      ) {
        startTimeRef.current = authoritativeStartMs;
        if (!demoMode) {
          try {
            window.sessionStorage.setItem(
              callStartStorageKey,
              String(authoritativeStartMs)
            );
          } catch {
            // Ignore storage restriction
          }
        }
      } else if (!demoMode) {
        try {
          window.sessionStorage.setItem(
            callStartStorageKey,
            String(startTimeRef.current)
          );
        } catch {
          // Ignore storage restriction
        }
      }

      setElapsedSeconds(
        Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000))
      );

      if (timerRef.current === null) {
        timerRef.current = window.setInterval(() => {
          setElapsedSeconds(
            Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000))
          );
        }, 1000);
      }
    },
    [callStartStorageKey, demoMode]
  );

  const clearSavedCallTimer = useCallback(() => {
    if (demoMode) return;
    try {
      window.sessionStorage.removeItem(callStartStorageKey);
    } catch {
      // Ignore
    }
  }, [callStartStorageKey, demoMode]);

  useEffect(() => {
    const releaseMediaOnPageExit = () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (!demoMode && role === 'therapist' && therapistToken && navigator.sendBeacon) {
        try {
          navigator.sendBeacon(
            '/api/therapists/me/offline',
            new Blob([JSON.stringify({ therapistToken })], { type: 'application/json' })
          );
        } catch {
          // Ignore beacon errors
        }
      }
    };
    window.addEventListener('pagehide', releaseMediaOnPageExit);
    window.addEventListener('beforeunload', releaseMediaOnPageExit);
    return () => {
      window.removeEventListener('pagehide', releaseMediaOnPageExit);
      window.removeEventListener('beforeunload', releaseMediaOnPageExit);
    };
  }, [demoMode, role, therapistToken]);

  useEffect(() => {
    if (demoMode || role !== 'therapist' || !therapistToken) return;
    const pingHeartbeat = () => {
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
    pingHeartbeat();
    const id = window.setInterval(pingHeartbeat, 15000);
    return () => window.clearInterval(id);
  }, [demoMode, role, therapistToken]);

  useEffect(() => {
    if (
      demoMode ||
      role !== 'client' ||
      !expiresAtIso ||
      peerState === 'connected' ||
      peerState === 'ended'
    ) {
      setAnswerSecondsLeft(null);
      return;
    }
    const updateRemaining = () => {
      const ms = Date.parse(expiresAtIso) - Date.now();
      if (!Number.isFinite(ms)) {
        setAnswerSecondsLeft(null);
        return;
      }
      setAnswerSecondsLeft(Math.max(0, Math.ceil(ms / 1000)));
    };
    updateRemaining();
    const id = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(id);
  }, [demoMode, role, expiresAtIso, peerState]);

  const cleanup = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;
    stopMicMeter();

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (wsHeartbeatRef.current !== null) {
      window.clearInterval(wsHeartbeatRef.current);
      wsHeartbeatRef.current = null;
    }
    if (wsReconnectTimerRef.current !== null) {
      window.clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    audioSenderRef.current = null;
    videoSenderRef.current = null;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = new MediaStream();

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
  }, [stopMicMeter]);

  // Demo mode lifecycle (local cam/mic preview without WebSocket peer)
  useEffect(() => {
    if (!demoMode) return;
    cleanedUpRef.current = false;
    let active = true;

    const shouldHaveCam = effectiveCallMode === 'video';
    setCameraOff(!shouldHaveCam);
    setStartingCamera(shouldHaveCam);
    setError(null);
    setCameraError(null);
    setHasRemoteVideo(false);
    setPeerState('waiting_peer');
    setStatusNote(
      effectiveRole === 'client'
        ? 'Connecting interactive call preview...'
        : 'Opening practitioner desk preview...'
    );

    const setupDemoMedia = async () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        let audioStream: MediaStream | null = null;
        try {
          audioStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          audioStream = null;
        }

        let videoStream: MediaStream | null = null;
        if (shouldHaveCam) {
          try {
            videoStream = await requestVideoStream();
          } catch (vidErr) {
            if (active) {
              setCameraError(describeMediaError(vidErr));
            }
          }
        }

        if (!active) {
          audioStream?.getTracks().forEach((t) => t.stop());
          videoStream?.getTracks().forEach((t) => t.stop());
          return;
        }

        const combined = new MediaStream([
          ...(audioStream?.getAudioTracks() ?? []),
          ...(videoStream?.getVideoTracks() ?? []),
        ]);
        localStreamRef.current = combined;
        const hasVid = combined.getVideoTracks().length > 0;
        const hasAud = combined.getAudioTracks().length > 0;
        setHasLocalVideo(hasVid);
        setHasLocalAudio(hasAud);
        setCameraOff(!shouldHaveCam || !hasVid);
        if (hasAud) startMicMeter(combined);
        if (hasVid) syncLocalVideoElement(true);
      } finally {
        if (active) {
          setStartingCamera(false);
        }
      }
    };

    const p = setupDemoMedia();
    mediaAcquirePromiseRef.current = p;
    void p.finally(() => {
      if (mediaAcquirePromiseRef.current === p) {
        mediaAcquirePromiseRef.current = null;
      }
    });

    const connectTimer = window.setTimeout(() => {
      if (!active) return;
      setPeerState('connected');
      setStatusNote(
        effectiveCallMode === 'video'
          ? 'Connected · Interactive Video Preview'
          : 'Connected · Interactive Voice Preview'
      );
      if (timerRef.current === null) {
        startTimeRef.current = Date.now();
        timerRef.current = window.setInterval(() => {
          setElapsedSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000));
        }, 1000);
      }
    }, 900);

    return () => {
      active = false;
      window.clearTimeout(connectTimer);
      cleanup();
    };
  }, [
    demoMode,
    effectiveCallMode,
    effectiveRole,
    cleanup,
    startMicMeter,
    syncLocalVideoElement,
  ]);

  // Real live WebRTC + WebSocket signaling lifecycle
  useEffect(() => {
    if (demoMode) return;
    cleanedUpRef.current = false;
    pendingIceRef.current = [];
    peerPresentRef.current = false;
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    isSettingRemoteAnswerPendingRef.current = false;
    remoteStreamRef.current = new MediaStream();

    let active = true;

    const clientInstanceId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `inst_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const polite = role === 'therapist';

    const flushIce = async () => {
      if (!pcRef.current || !pcRef.current.remoteDescription) return;
      while (pendingIceRef.current.length > 0) {
        const candidate = pendingIceRef.current.shift();
        if (candidate) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // Ignore stale ICE candidates from prior descriptions
          }
        }
      }
    };

    const buildPeerConnection = (): RTCPeerConnection => {
      if (pcRef.current) {
        try {
          pcRef.current.onicecandidate = null;
          pcRef.current.onconnectionstatechange = null;
          pcRef.current.oniceconnectionstatechange = null;
          pcRef.current.onnegotiationneeded = null;
          pcRef.current.ontrack = null;
          pcRef.current.close();
        } catch {
          // Ignore close errors
        }
      }

      pendingIceRef.current = [];
      makingOfferRef.current = false;
      ignoreOfferRef.current = false;
      isSettingRemoteAnswerPendingRef.current = false;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const existingStream = localStreamRef.current;
      const liveAudio = existingStream
        ?.getAudioTracks()
        .find((t) => t.readyState === 'live');
      const liveVideo = existingStream
        ?.getVideoTracks()
        .find((t) => t.readyState === 'live');

      const audioTransceiver = pc.addTransceiver(liveAudio ?? 'audio', {
        direction: 'sendrecv',
        streams: existingStream ? [existingStream] : [],
      });
      audioSenderRef.current = audioTransceiver.sender;

      if (connection.callMode === 'video') {
        const videoTransceiver = pc.addTransceiver(liveVideo ?? 'video', {
          direction: 'sendrecv',
          streams: existingStream ? [existingStream] : [],
        });
        videoSenderRef.current = videoTransceiver.sender;
      } else {
        videoSenderRef.current = null;
      }

      pc.ontrack = (event) => {
        const incomingStream = event.streams?.[0];
        const track = event.track;
        const rs = remoteStreamRef.current;

        if (incomingStream) {
          incomingStream.getTracks().forEach((t) => {
            if (!rs.getTracks().some((existing) => existing.id === t.id)) {
              rs.addTrack(t);
            }
          });
        } else if (track) {
          if (!rs.getTracks().some((existing) => existing.id === track.id)) {
            rs.addTrack(track);
          }
        }

        if (track.kind === 'video') {
          setHasRemoteVideo(true);
          if (!track.muted) {
            setPeerCameraOn((prev) => (prev === null ? true : prev));
          }
          track.onunmute = () => {
            setHasRemoteVideo(true);
            setPeerCameraOn(true);
            syncRemoteMediaElements(true);
          };
          track.onended = () => {
            setHasRemoteVideo(
              rs.getVideoTracks().some((t) => t.readyState === 'live')
            );
          };
        }

        if (track.kind === 'audio') {
          setHasRemoteAudio(true);
          track.onunmute = () => {
            setHasRemoteAudio(true);
            syncRemoteMediaElements(true);
          };
        }

        syncRemoteMediaElements(true);
      };

      const updateConnectedState = () => {
        if (!active || pcRef.current !== pc) return;
        const cs = pc.connectionState;
        const ics = pc.iceConnectionState;
        if (cs === 'connected' || ics === 'connected' || ics === 'completed') {
          setPeerState('connected');
          setStatusNote('Connected live');
        } else if (cs === 'failed' || ics === 'failed') {
          setStatusNote('Reconnecting media...');
          try {
            pc.restartIce();
            if (peerPresentRef.current) {
              void sendOfferNow();
            }
          } catch {
            // Ignore
          }
        } else if (cs === 'disconnected' || ics === 'disconnected') {
          setStatusNote('Connection interrupted — recovering...');
        }
      };

      pc.onconnectionstatechange = updateConnectedState;
      pc.oniceconnectionstatechange = updateConnectedState;

      pc.onnegotiationneeded = async () => {
        if (
          pcRef.current !== pc ||
          !peerPresentRef.current ||
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        await sendOfferNow();
      };

      pc.onicecandidate = (event) => {
        if (
          pcRef.current === pc &&
          event.candidate &&
          wsRef.current?.readyState === WebSocket.OPEN
        ) {
          wsRef.current.send(
            JSON.stringify({
              type: 'signal',
              roomCode: connection.roomCode,
              payload: { kind: 'ice', candidate: event.candidate },
            })
          );
        }
      };

      return pc;
    };

    const resetPeerForRestart = (): RTCPeerConnection => {
      remoteStreamRef.current = new MediaStream();
      setHasRemoteVideo(false);
      setHasRemoteAudio(false);
      setPeerCameraOn(null);
      return buildPeerConnection();
    };

    // Start token resolution, RTCPeerConnection/ICE pool, WebSocket signaling, and camera/mic capture in parallel
    const needsAuthToken =
      (role === 'therapist' && !therapistToken) ||
      (role === 'client' && !clientRoomToken);
    const idTokenPromise = needsAuthToken
      ? getIdTokenRef.current().catch(() => null)
      : Promise.resolve<string | null>(null);

    buildPeerConnection();

    const acquireLocalMedia = async () => {
      const wantsVideo = connection.callMode === 'video';
      if (active) {
        setStartingCamera(wantsVideo);
      }
      try {
        let stream: MediaStream | null = null;
        if (navigator.mediaDevices?.getUserMedia) {
          let audioStream: MediaStream | null = null;
          let videoStream: MediaStream | null = null;

          // Acquire audio and video safely (using full fallback + refresh-retry for camera)
          if (wantsVideo) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                },
                video: {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  facingMode: 'user',
                },
              });
            } catch {
              try {
                audioStream = await navigator.mediaDevices.getUserMedia({
                  audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                  },
                });
              } catch {
                audioStream = null;
              }

              try {
                videoStream = await requestVideoStream();
              } catch (vidErr) {
                if (active) {
                  setCameraError(describeMediaError(vidErr));
                }
              }

              if (audioStream || videoStream) {
                stream = new MediaStream([
                  ...(audioStream?.getAudioTracks() ?? []),
                  ...(videoStream?.getVideoTracks() ?? []),
                ]);
                if (active && !videoStream) {
                  setCameraOff(true);
                  setStatusNote((prev) =>
                    prev === 'Connected live'
                      ? prev
                      : role === 'therapist'
                        ? 'Camera is required for therapist video sessions — click Turn On Camera.'
                        : 'Camera unavailable — continuing with voice & messaging.'
                  );
                }
              } else {
                stream = null;
              }
            }
          } else {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                },
                video: false,
              });
            } catch {
              stream = null;
            }
          }
        }

        if (!active) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        const audioTracks = stream?.getAudioTracks() ?? [];
        const videoTracks = stream?.getVideoTracks() ?? [];

        if (stream) {
          localStreamRef.current = stream;
          setHasLocalAudio(audioTracks.length > 0);
          setHasLocalVideo(videoTracks.length > 0);
          setMicMuted(audioTracks.length === 0);
          setCameraOff(connection.callMode === 'voice' || videoTracks.length === 0);
          if (videoTracks.length > 0) {
            setCameraError(null);
          }
          if (audioTracks.length > 0) {
            startMicMeter(stream);
          }
          syncLocalVideoElement(true);

          if (audioTracks[0] && audioSenderRef.current) {
            try {
              await audioSenderRef.current.replaceTrack(audioTracks[0]);
              audioSenderRef.current.setStreams?.(stream);
            } catch {
              // Ignore if PC closed mid-swap
            }
          }
          if (videoTracks[0] && videoSenderRef.current) {
            try {
              await videoSenderRef.current.replaceTrack(videoTracks[0]);
              videoSenderRef.current.setStreams?.(stream);
            } catch {
              // Ignore if PC closed mid-swap
            }
          }
          sendMediaState(videoTracks.length > 0, audioTracks.length > 0);
        } else {
          localStreamRef.current = new MediaStream();
          setHasLocalAudio(false);
          setHasLocalVideo(false);
          setMicMuted(true);
          setCameraOff(true);
          setStatusNote((prev) =>
            prev === 'Connected live'
              ? prev
              : role === 'therapist' && connection.callMode === 'video'
                ? 'Therapist camera & mic required — use controls below to enable.'
                : 'Mic/camera unavailable — live messaging & shared reflections active.'
          );
        }
      } catch (err: unknown) {
        if (!active) return;
        setError(describeMediaError(err));
      } finally {
        if (active) {
          setStartingCamera(false);
        }
      }
    };

    let reconnectAttempt = 0;

    const connectSignaling = () => {
      if (!active || cleanedUpRef.current || peerStateRef.current === 'ended') {
        return;
      }
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/therapist-call`);
      wsRef.current = ws;

      const sendJoin = async () => {
        const resolvedIdToken = await idTokenPromise;
        if (!active || ws.readyState !== WebSocket.OPEN) return;
        reconnectAttempt = 0;
        ws.send(
          JSON.stringify({
            type: 'join',
            roomCode: connection.roomCode,
            role,
            clientInstanceId,
            idToken: resolvedIdToken ?? '',
            therapistToken: therapistToken ?? '',
            clientRoomToken: clientRoomToken ?? '',
          })
        );
        if (wsHeartbeatRef.current !== null) {
          window.clearInterval(wsHeartbeatRef.current);
        }
        wsHeartbeatRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'ping',
                roomCode: connection.roomCode,
              })
            );
          }
        }, 15000);
      };

      if (ws.readyState === WebSocket.OPEN) {
        void sendJoin();
      } else {
        ws.onopen = () => {
          void sendJoin();
        };
      }

      ws.onclose = () => {
        if (wsHeartbeatRef.current !== null) {
          window.clearInterval(wsHeartbeatRef.current);
          wsHeartbeatRef.current = null;
        }
        if (!active || cleanedUpRef.current || peerStateRef.current === 'ended') {
          return;
        }
        const delayMs = Math.min(4000, 600 * Math.pow(2, reconnectAttempt));
        reconnectAttempt += 1;
        wsReconnectTimerRef.current = window.setTimeout(() => {
          connectSignaling();
        }, delayMs);
      };

      ws.onmessage = async (event) => {
        let msg: {
          type?: string;
          peerPresent?: boolean;
          peerRestarted?: boolean;
          callStartedAt?: number | null;
          expiresAt?: string | null;
          reason?: string;
          message?: string | TherapistRoomMessage;
          messages?: TherapistRoomMessage[];
          sharedMemorySnapshot?: SharedReflectionSnapshot | null;
          payload?: {
            kind?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
            cameraOn?: boolean;
            micOn?: boolean;
          };
        };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'pong') {
          return;
        }

        if (msg.type === 'call_expired') {
          clearSavedCallTimer();
          setPeerState('ended');
          cleanup();
          onCallEndedRef.current('expired');
          return;
        }

        if (msg.type === 'error') {
          const errText =
            typeof msg.message === 'string'
              ? msg.message
              : 'Could not join therapist call.';
          if (errText === 'This call session has ended.') {
            clearSavedCallTimer();
            setPeerState('ended');
            cleanup();
            onCallEndedRef.current('ended');
            return;
          }
          setError(errText);
          return;
        }

        if (msg.type === 'reflection_updated' && msg.sharedMemorySnapshot) {
          setLiveSnapshot(msg.sharedMemorySnapshot);
          return;
        }

        if (msg.type === 'media_state' && msg.payload) {
          if (typeof msg.payload.cameraOn === 'boolean') {
            setPeerCameraOn(msg.payload.cameraOn);
          }
          return;
        }

        if (msg.type === 'chat_message' && msg.message && typeof msg.message === 'object') {
          const incomingMsg = msg.message as TherapistRoomMessage;
          setRoomMessages((prev) =>
            prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg]
          );
          return;
        }

        if (msg.type === 'joined') {
          syncCallTimer(msg.callStartedAt);
          if (typeof msg.expiresAt === 'string') {
            setExpiresAtIso(msg.expiresAt);
          }

          if (msg.sharedMemorySnapshot) {
            setLiveSnapshot(msg.sharedMemorySnapshot);
          }

          if (Array.isArray(msg.messages)) {
            setRoomMessages((prev) => {
              const seen = new Set(prev.map((m) => m.id));
              const merged = [...prev];
              for (const item of msg.messages!) {
                if (!seen.has(item.id)) {
                  seen.add(item.id);
                  merged.push(item);
                }
              }
              return merged;
            });
          }

          peerPresentRef.current = Boolean(msg.peerPresent);
          sendMediaState(
            Boolean(
              localStreamRef.current
                ?.getVideoTracks()
                .some((t) => t.readyState === 'live' && t.enabled)
            ),
            Boolean(
              localStreamRef.current
                ?.getAudioTracks()
                .some((t) => t.readyState === 'live' && t.enabled)
            )
          );

          const currentPc = pcRef.current;
          const rtcAlreadyLive =
            currentPc?.connectionState === 'connected' ||
            currentPc?.iceConnectionState === 'connected' ||
            currentPc?.iceConnectionState === 'completed';

          if (msg.peerPresent) {
            if (!rtcAlreadyLive) {
              setPeerState('negotiating');
              setStatusNote('Connecting audio & video...');
              if (role === 'client') {
                await sendOfferNow();
              }
            } else {
              setPeerState('connected');
              setStatusNote('Connected live');
            }
          } else if (!rtcAlreadyLive) {
            setPeerState('waiting_peer');
            setStatusNote(
              role === 'client'
                ? `Waiting for ${connection.therapistName} to join (you can message below)...`
                : `Joining ${connection.clientAlias}'s session...`
            );
          }
          return;
        }

        if (msg.type === 'peer_joined') {
          peerPresentRef.current = true;
          if (typeof msg.callStartedAt === 'number') {
            syncCallTimer(msg.callStartedAt);
          }
          const currentPc = msg.peerRestarted
            ? resetPeerForRestart()
            : pcRef.current;
          const rtcAlreadyLive =
            !msg.peerRestarted &&
            (currentPc?.connectionState === 'connected' ||
              currentPc?.iceConnectionState === 'connected' ||
              currentPc?.iceConnectionState === 'completed');

          if (!rtcAlreadyLive) {
            setPeerState('negotiating');
            setStatusNote(
              msg.peerRestarted
                ? 'Peer reconnected — syncing call...'
                : 'Peer joined — establishing call...'
            );
          }
          sendMediaState(
            Boolean(
              localStreamRef.current
                ?.getVideoTracks()
                .some((t) => t.readyState === 'live' && t.enabled)
            ),
            Boolean(
              localStreamRef.current
                ?.getAudioTracks()
                .some((t) => t.readyState === 'live' && t.enabled)
            )
          );
          if (role === 'client' && !rtcAlreadyLive) {
            await sendOfferNow();
          }
          return;
        }

        if (msg.type === 'signal' && msg.payload && pcRef.current) {
          const p = msg.payload;
          const currentPc = pcRef.current;

          if (p.sdp) {
            const readyForOffer =
              !makingOfferRef.current &&
              (currentPc.signalingState === 'stable' ||
                isSettingRemoteAnswerPendingRef.current);
            const offerCollision = p.sdp.type === 'offer' && !readyForOffer;

            ignoreOfferRef.current = !polite && offerCollision;
            if (ignoreOfferRef.current) {
              return;
            }

            isSettingRemoteAnswerPendingRef.current = p.sdp.type === 'answer';
            try {
              await currentPc.setRemoteDescription(new RTCSessionDescription(p.sdp));
            } finally {
              isSettingRemoteAnswerPendingRef.current = false;
            }
            await flushIce();

            if (p.sdp.type === 'offer') {
              setPeerState('negotiating');
              const answer = await currentPc.createAnswer();
              await currentPc.setLocalDescription(answer);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'signal',
                    roomCode: connection.roomCode,
                    payload: { kind: 'answer', sdp: currentPc.localDescription },
                  })
                );
              }
            }
          } else if (p.kind === 'ice' && p.candidate) {
            try {
              if (currentPc.remoteDescription) {
                await currentPc.addIceCandidate(new RTCIceCandidate(p.candidate));
              } else {
                pendingIceRef.current.push(p.candidate);
              }
            } catch {
              if (!ignoreOfferRef.current) {
                pendingIceRef.current.push(p.candidate);
              }
            }
          }
          return;
        }

        if (msg.type === 'peer_left') {
          peerPresentRef.current = false;
          const rtcStillConnected =
            pcRef.current?.connectionState === 'connected' ||
            pcRef.current?.iceConnectionState === 'connected' ||
            pcRef.current?.iceConnectionState === 'completed';

          if (rtcStillConnected) {
            // Keep live WebRTC audio/video running if only the signaling socket dropped briefly
            return;
          }

          setHasRemoteVideo(false);
          setHasRemoteAudio(false);
          setPeerCameraOn(null);
          remoteStreamRef.current = new MediaStream();
          setPeerState('waiting_peer');
          setStatusNote(
            role === 'client'
              ? `${connection.therapistName} stepped out of the room.`
              : `${connection.clientAlias} left the call.`
          );
          return;
        }

        if (msg.type === 'call_ended') {
          clearSavedCallTimer();
          setPeerState('ended');
          cleanup();
          onCallEndedRef.current('ended');
        }
      };
    };

    connectSignaling();
    const mediaPromise = acquireLocalMedia();
    mediaAcquirePromiseRef.current = mediaPromise;
    void mediaPromise.finally(() => {
      if (mediaAcquirePromiseRef.current === mediaPromise) {
        mediaAcquirePromiseRef.current = null;
      }
    });

    return () => {
      active = false;
      cleanup();
    };
  }, [
    demoMode,
    connection.roomCode,
    connection.callMode,
    connection.therapistName,
    connection.clientAlias,
    role,
    therapistToken,
    clientRoomToken,
    cleanup,
    clearSavedCallTimer,
    requestVideoStream,
    sendMediaState,
    sendOfferNow,
    startMicMeter,
    syncCallTimer,
    syncLocalVideoElement,
    syncRemoteMediaElements,
  ]);

  const ensureMicEnabled = async () => {
    setError(null);
    const stream = localStreamRef.current ?? new MediaStream();
    localStreamRef.current = stream;
    const existingAudio = stream.getAudioTracks().find((t) => t.readyState === 'live');

    if (existingAudio) {
      const nextMuted = !micMuted;
      existingAudio.enabled = !nextMuted;
      setMicMuted(nextMuted);
      setHasLocalAudio(true);
      sendMediaState(!cameraOff && hasLocalVideo, !nextMuted);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not supported in this browser.');
      return;
    }

    try {
      const audStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const newTrack = audStream.getAudioTracks()[0];
      if (!newTrack) return;
      stream.addTrack(newTrack);
      setHasLocalAudio(true);
      setMicMuted(false);
      startMicMeter(stream);

      if (audioSenderRef.current) {
        await audioSenderRef.current.replaceTrack(newTrack);
      } else if (pcRef.current) {
        audioSenderRef.current = pcRef.current.addTrack(newTrack, stream);
      }
      if (peerPresentRef.current) {
        await sendOfferNow();
      }
      sendMediaState(!cameraOff && hasLocalVideo, true);
    } catch (err) {
      setError(describeMediaError(err));
    }
  };

  const ensureCameraEnabled = async () => {
    if (startingCamera) return;
    if (mediaAcquirePromiseRef.current) {
      await mediaAcquirePromiseRef.current;
    }

    setCameraError(null);
    setError(null);

    const stream = localStreamRef.current ?? new MediaStream();
    localStreamRef.current = stream;

    // Purge any stale ended video tracks before checking live tracks
    stream.getVideoTracks().forEach((t) => {
      if (t.readyState !== 'live') {
        stream.removeTrack(t);
      }
    });

    const existingVideo = stream.getVideoTracks().find((t) => t.readyState === 'live');

    if (existingVideo) {
      // Compulsory therapist camera cannot be turned off during a video session
      if (isTherapistCameraRequired && !cameraOff) {
        return;
      }
      const nextOff = isTherapistCameraRequired ? false : !cameraOff;
      existingVideo.enabled = !nextOff;
      setCameraOff(nextOff);
      setHasLocalVideo(true);
      if (!nextOff) {
        syncLocalVideoElement(true);
      }
      sendMediaState(!nextOff, !micMuted && hasLocalAudio);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.');
      return;
    }

    setStartingCamera(true);
    try {
      const vidStream = await requestVideoStream();
      const newTrack = vidStream.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = true;
      stream.addTrack(newTrack);
      setHasLocalVideo(true);
      setCameraOff(false);
      syncLocalVideoElement(true);

      let needsRenegotiation = false;
      if (pcRef.current) {
        const videoTransceiver = pcRef.current
          .getTransceivers()
          .find((tr) => tr.receiver.track?.kind === 'video');
        if (videoTransceiver) {
          if (
            videoTransceiver.direction === 'recvonly' ||
            videoTransceiver.direction === 'inactive'
          ) {
            videoTransceiver.direction = 'sendrecv';
            needsRenegotiation = true;
          }
          videoSenderRef.current = videoTransceiver.sender;
        }
      }

      if (videoSenderRef.current) {
        await videoSenderRef.current.replaceTrack(newTrack);
        videoSenderRef.current.setStreams?.(stream);
      } else if (pcRef.current) {
        videoSenderRef.current = pcRef.current.addTrack(newTrack, stream);
        needsRenegotiation = true;
      }

      if (needsRenegotiation && peerPresentRef.current) {
        await sendOfferNow();
      }
      setStatusNote(peerPresentRef.current ? 'Connected live' : statusNote);
      sendMediaState(true, !micMuted && hasLocalAudio);
    } catch (err) {
      setCameraError(describeMediaError(err));
      setHasLocalVideo(false);
      setCameraOff(true);
    } finally {
      setStartingCamera(false);
    }
  };

  const handleResumeRemoteAudio = () => {
    if (!remoteAudioRef.current) return;
    remoteAudioRef.current.muted = false;
    remoteAudioRef.current.volume = 1;
    remoteAudioRef.current
      .play()
      .then(() => setAudioPlaybackBlocked(false))
      .catch(() => setAudioPlaybackBlocked(true));
  };

  const handleEndCall = async () => {
    clearSavedCallTimer();
    if (demoMode) {
      cleanup();
      onCallEnded();
      return;
    }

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

  const sendSessionMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftMessage.trim();
    if (!text) return;

    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderName =
      effectiveRole === 'client' ? connection.clientAlias : connection.therapistName;

    if (demoMode) {
      setRoomMessages((prev) => [
        ...prev,
        {
          id: msgId,
          senderRole: effectiveRole,
          senderName,
          text,
          timestamp: new Date().toISOString(),
        },
      ]);
      setDraftMessage('');
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const optimistic: TherapistRoomMessage = {
        id: msgId,
        senderRole: effectiveRole,
        senderName,
        text,
        timestamp: new Date().toISOString(),
      };
      setRoomMessages((prev) => [...prev, optimistic]);
      wsRef.current.send(
        JSON.stringify({
          type: 'chat_message',
          roomCode: connection.roomCode,
          id: msgId,
          text,
        })
      );
      setDraftMessage('');
    }
  };

  const handleShareLiveReflection = (e: React.FormEvent) => {
    e.preventDefault();
    const summary = newRefSummary.trim();
    if (!summary) return;
    const label = newRefTitle.trim() || 'Live Check-In Reflection';

    if (demoMode) {
      setLiveSnapshot((prev) => ({
        sharedAt: new Date().toISOString(),
        clientAlias: prev?.clientAlias || connection.clientAlias,
        mindsetLabel: prev?.mindsetLabel,
        primaryReason: prev?.primaryReason,
        reasonDetails: prev?.reasonDetails,
        supportPreference: prev?.supportPreference,
        reflections: [
          {
            id: Date.now(),
            startedAt: new Date().toISOString(),
            moodScore: newRefScore,
            moodLabel: label,
            summary,
            takeaways: [],
          },
          ...(prev?.reflections ?? []),
        ],
      }));
      setNewRefTitle('');
      setNewRefSummary('');
      setShowShareReflectionForm(false);
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'share_reflection',
          roomCode: connection.roomCode,
          reflection: {
            moodScore: newRefScore,
            moodLabel: label,
            summary,
            takeaways: [],
          },
        })
      );
      setNewRefTitle('');
      setNewRefSummary('');
      setShowShareReflectionForm(false);
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [roomMessages]);

  const snapshot = liveSnapshot;
  const peerDisplayName =
    effectiveRole === 'client' ? connection.therapistName : connection.clientAlias;
  const isTestSandboxSession =
    demoMode || connection.therapistLicense.includes('TEST-SANDBOX');

  const showRemoteVideoStream =
    effectiveCallMode === 'video' &&
    !demoMode &&
    hasRemoteVideo &&
    peerCameraOn !== false;

  const canShowLocalVideo =
    effectiveCallMode === 'video' && hasLocalVideo && !cameraOff;
  const showLocalInMain =
    canShowLocalVideo && (swapVideoFeeds || (!showRemoteVideoStream && videoZoom > 1));
  const hasMainVideoToZoom = showRemoteVideoStream || showLocalInMain;
  const canStartZoom = showRemoteVideoStream || canShowLocalVideo;

  const clampPan = useCallback(
    (x: number, y: number, zoom: number) => {
      if (zoom <= 1 || !videoStageRef.current) return { x: 0, y: 0 };
      const rect = videoStageRef.current.getBoundingClientRect();
      const maxX = Math.max(0, (rect.width * (zoom - 1)) / 2);
      const maxY = Math.max(0, (rect.height * (zoom - 1)) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y)),
      };
    },
    []
  );

  const applyZoomLevel = useCallback(
    (nextZoomRaw: number) => {
      const clamped = Math.max(1, Math.min(3, Math.round(nextZoomRaw * 4) / 4));
      if (clamped > 1 && !showRemoteVideoStream && canShowLocalVideo) {
        setSwapVideoFeeds(true);
      }
      setVideoZoom(clamped);
      setVideoPan((prev) => clampPan(prev.x, prev.y, clamped));
    },
    [canShowLocalVideo, clampPan, showRemoteVideoStream]
  );

  const resetVideoZoom = useCallback(() => {
    setVideoZoom(1);
    setVideoPan({ x: 0, y: 0 });
  }, []);

  const handleToggleSwapFeeds = useCallback(() => {
    if (!canShowLocalVideo) return;
    setSwapVideoFeeds((prev) => !prev);
    setVideoZoom(1);
    setVideoPan({ x: 0, y: 0 });
  }, [canShowLocalVideo]);

  useEffect(() => {
    if (!isCallExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCallExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCallExpanded]);

  useEffect(() => {
    if (effectiveCallMode !== 'video') {
      setVideoZoom(1);
      setVideoPan({ x: 0, y: 0 });
      setSwapVideoFeeds(false);
      setIsCallExpanded(false);
    }
  }, [effectiveCallMode]);

  useEffect(() => {
    if (showRemoteVideoStream) {
      syncRemoteMediaElements(true);
    }
  }, [showRemoteVideoStream, syncRemoteMediaElements]);

  const handleVideoPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (videoZoom <= 1 || !hasMainVideoToZoom) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    videoDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: videoPan.x,
      originY: videoPan.y,
    };
    setIsDraggingVideo(true);
  };

  const handleVideoPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!videoDragRef.current || videoDragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - videoDragRef.current.startX;
    const dy = e.clientY - videoDragRef.current.startY;
    setVideoPan(
      clampPan(
        videoDragRef.current.originX + dx,
        videoDragRef.current.originY + dy,
        videoZoom
      )
    );
  };

  const handleVideoPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!videoDragRef.current || videoDragRef.current.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    videoDragRef.current = null;
    setIsDraggingVideo(false);
  };

  const handleVideoWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!canStartZoom) return;
    if (!isCallExpanded && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    applyZoomLevel(videoZoom + delta);
  };

  return (
    <div className="w-full max-w-6xl mx-auto space-y-4 py-2">
      {/* Test Sandbox Session Banner */}
      {!demoMode && isTestSandboxSession && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-amber-900 dark:text-amber-200">
            <span className="font-semibold">[Test Mode] Sandbox Session:</span>{' '}
            Connected as{' '}
            <strong className="font-semibold">
              {effectiveRole === 'client' ? 'Client / User' : 'Test Therapist'}
            </strong>
            .{' '}
            {effectiveCallMode === 'video' && effectiveRole === 'therapist'
              ? 'Therapist camera is compulsory during video sessions.'
              : 'Live video, voice, messaging, and shared reflections are active.'}
          </div>
        </div>
      )}

      {/* Interactive Demo Controls Strip (only shown in preview demo mode) */}
      {demoMode && (
        <div className="rounded-2xl border border-teal-600/30 dark:border-[#5EEAD4]/25 bg-white dark:bg-[#0B0C12] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-teal-700 dark:text-[#5EEAD4]">
              Interactive Preview Walkthrough:
            </span>{' '}
            Switch between Client View and Therapist View or test Video vs Voice mode and live session messaging.
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setDemoRole('client')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  demoRole === 'client'
                    ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#050507]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Client View
              </button>
              <button
                type="button"
                onClick={() => setDemoRole('therapist')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  demoRole === 'therapist'
                    ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#050507]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Therapist View
              </button>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setDemoCallMode('video')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  demoCallMode === 'video'
                    ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#050507]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Video</span>
              </button>
              <button
                type="button"
                onClick={() => setDemoCallMode('voice')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  demoCallMode === 'voice'
                    ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#050507]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Voice</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Live Call Stage + Live Session Messaging */}
        <div className="lg:col-span-7 space-y-4">
          {/* Live Video / Voice Call Stage */}
          <div
            className={
              isCallExpanded
                ? 'fixed inset-0 z-50 bg-[#050507] flex flex-col'
                : 'rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 overflow-hidden flex flex-col shadow-xs dark:shadow-none'
            }
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between gap-4 ${
                isCallExpanded
                  ? 'border-slate-800/90 bg-[#0B0F1A]'
                  : 'border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B]'
              }`}
            >
              <div className="min-w-0">
                <div
                  className={`text-sm font-semibold truncate ${
                    isCallExpanded
                      ? 'text-slate-100'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {peerDisplayName}
                </div>
                <div
                  className={`text-xs flex flex-wrap items-center gap-2 mt-0.5 ${
                    isCallExpanded
                      ? 'text-slate-400'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <span>
                    {effectiveCallMode === 'video' ? 'Video session' : 'Voice session'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-teal-700 dark:text-[#5EEAD4] font-medium truncate">
                    {statusNote}
                  </span>
                  {connection.paymentSummary && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        title={`Receipt ${connection.paymentSummary.receiptCode}`}
                        className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-md bg-teal-50 dark:bg-[#5EEAD4]/10 border border-teal-300/60 dark:border-[#5EEAD4]/30 text-teal-800 dark:text-[#5EEAD4]"
                      >
                        <Lock className="w-3 h-3" />
                        <span>
                          {connection.paymentSummary.grossAmountInr > 0
                            ? `Escrow ₹${connection.paymentSummary.grossAmountInr}`
                            : '15-Min Chemistry Call ₹0'}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {/* Live Mic Activity Bar */}
                {hasLocalAudio && !micMuted && (
                  <div
                    title="Your microphone input level"
                    className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"
                  >
                    <Mic className="w-3.5 h-3.5 text-teal-600 dark:text-[#5EEAD4]" />
                    <div className="w-12 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-teal-600 dark:bg-[#5EEAD4] transition-all duration-75"
                        style={{ width: `${Math.max(8, micLevel)}%` }}
                      />
                    </div>
                  </div>
                )}
                <div
                  className={`font-mono tabular-nums text-sm ${
                    isCallExpanded
                      ? 'text-slate-200'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {formatTimer(elapsedSeconds)}
                </div>
                {effectiveCallMode === 'video' && (
                  <button
                    type="button"
                    onClick={() => setIsCallExpanded((v) => !v)}
                    aria-label={isCallExpanded ? 'Exit full view' : 'Expand video call'}
                    title={isCallExpanded ? 'Exit full view (Esc)' : 'Expand video call'}
                    className={`min-h-[32px] px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      isCallExpanded
                        ? 'border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-700'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161E31] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isCallExpanded ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Exit Full View</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Full View</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div
              ref={videoStageRef}
              onPointerDown={handleVideoPointerDown}
              onPointerMove={handleVideoPointerMove}
              onPointerUp={handleVideoPointerEnd}
              onPointerCancel={handleVideoPointerEnd}
              onWheel={handleVideoWheel}
              onDoubleClick={() => {
                if (!canStartZoom) return;
                applyZoomLevel(videoZoom > 1 ? 1 : 2);
              }}
              className={`relative bg-[#0B101B] flex items-center justify-center overflow-hidden select-none ${
                isCallExpanded ? 'flex-1 min-h-0' : 'h-[320px] sm:h-[380px]'
              } ${
                hasMainVideoToZoom && videoZoom > 1
                  ? isDraggingVideo
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : ''
              }`}
            >
              {/* Dedicated Remote Audio Player (not display:none so browsers allow smooth WebRTC playback) */}
              <audio
                ref={remoteAudioRef}
                autoPlay
                playsInline
                className="sr-only"
              />

              {effectiveCallMode === 'video' && !demoMode && (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  muted
                  playsInline
                  style={
                    !showLocalInMain && showRemoteVideoStream
                      ? {
                          transform: `translate3d(${videoPan.x}px, ${videoPan.y}px, 0) scale(${videoZoom})`,
                          transformOrigin: 'center center',
                        }
                      : undefined
                  }
                  className={
                    !showRemoteVideoStream
                      ? 'hidden'
                      : showLocalInMain
                        ? 'absolute bottom-3 right-3 z-20 w-32 sm:w-44 aspect-video rounded-xl overflow-hidden border border-slate-700/90 bg-[#121827] shadow-xl object-cover'
                        : `w-full h-full object-cover ${
                            isDraggingVideo ? '' : 'transition-transform duration-150 ease-out'
                          }`
                  }
                />
              )}

              {!showRemoteVideoStream && !showLocalInMain && (
                <div className="relative text-center px-6 py-8 space-y-3">
                  {peerState === 'connected' && (
                    <div
                      aria-hidden="true"
                      className="w-32 h-32 rounded-full border border-[#5EEAD4]/25 animate-orb-ripple absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                    />
                  )}
                  <div
                    className="relative z-10 w-20 h-20 rounded-full mx-auto flex items-center justify-center font-display text-2xl text-[#0B0F19]"
                    style={{
                      background:
                        'radial-gradient(circle at 35% 35%, #5EEAD4 0%, #A78BFA 78%)',
                    }}
                  >
                    {peerDisplayName.charAt(0).toUpperCase()}
                  </div>
                  <div className="relative z-10 text-base font-medium text-slate-100">
                    {peerDisplayName}
                  </div>
                  <p className="relative z-10 text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                    {demoMode
                      ? effectiveRole === 'therapist'
                        ? `Practitioner Desk Preview — you are viewing ${connection.clientAlias}’s live call alongside their automatically shared reflection memory on the right.`
                        : effectiveCallMode === 'video'
                          ? 'Video Call Preview active — your camera preview appears bottom-right while your shared reflections are visible to your therapist.'
                          : 'Voice Call Preview active — audio-only calm call with your saved reflection takeaways attached.'
                      : peerState === 'connected'
                        ? effectiveCallMode === 'voice'
                          ? 'Private encrypted voice call connected.'
                          : effectiveRole === 'client' && peerCameraOn === false
                            ? 'Waiting for therapist to turn on their compulsory camera...'
                            : 'Connected — remote camera is off.'
                        : statusNote}
                  </p>
                  {!demoMode &&
                    effectiveRole === 'client' &&
                    peerState !== 'connected' &&
                    peerState !== 'ended' &&
                    answerSecondsLeft !== null && (
                      <div className="relative z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#141B2D] border border-amber-400/40 text-[11px] font-mono text-amber-200">
                        <span>
                          Answer window: {formatTimer(answerSecondsLeft)} · Auto-refund if unanswered
                        </span>
                      </div>
                    )}
                </div>
              )}

              {/* Video Zoom Controls Overlay (1.0x – 3.0x + Reset + Swap) */}
              {effectiveCallMode === 'video' && canStartZoom && (
                <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-full bg-[#0B101B]/85 backdrop-blur-md border border-slate-700/80 px-2 py-1 text-[11px] text-slate-100 shadow-lg">
                  <button
                    type="button"
                    onClick={() => applyZoomLevel(videoZoom - 0.25)}
                    disabled={videoZoom <= 1}
                    aria-label="Zoom out video"
                    title="Zoom out"
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 cursor-pointer disabled:cursor-default transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={resetVideoZoom}
                    title={videoZoom > 1 ? 'Click to reset zoom (1.0x)' : 'Video zoom level'}
                    className="px-1.5 font-mono tabular-nums text-[11px] text-slate-200 hover:text-[#5EEAD4] cursor-pointer"
                  >
                    {videoZoom.toFixed(videoZoom % 1 === 0 ? 1 : 2)}x
                  </button>
                  <button
                    type="button"
                    onClick={() => applyZoomLevel(videoZoom + 0.25)}
                    disabled={videoZoom >= 3}
                    aria-label="Zoom in video"
                    title="Zoom in (up to 3x)"
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 cursor-pointer disabled:cursor-default transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  {videoZoom > 1 && (
                    <button
                      type="button"
                      onClick={resetVideoZoom}
                      aria-label="Reset video zoom"
                      title="Reset zoom"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[#5EEAD4] hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canShowLocalVideo && (
                    <button
                      type="button"
                      onClick={handleToggleSwapFeeds}
                      aria-label="Switch main and self video"
                      title={
                        showLocalInMain
                          ? 'Move your camera back to corner'
                          : 'Focus your camera on main stage'
                      }
                      className={`w-7 h-7 rounded-full inline-flex items-center justify-center hover:bg-white/10 cursor-pointer transition-colors border-l border-slate-700/80 pl-1 ml-0.5 ${
                        showLocalInMain ? 'text-[#5EEAD4]' : 'text-slate-300'
                      }`}
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Subtle helper pill when zoomed in */}
              {hasMainVideoToZoom && videoZoom > 1 && (
                <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-[#0B101B]/80 backdrop-blur-md border border-slate-700/70 text-[10px] text-slate-300 pointer-events-none">
                  Drag to pan · Double-click to reset
                </div>
              )}

              {/* Compulsory Therapist Camera Alert Banner */}
              {isTherapistCameraRequired &&
                !startingCamera &&
                (!hasLocalVideo || cameraOff) && (
                <div className="absolute inset-x-4 top-4 z-20 p-3.5 rounded-xl bg-amber-950/90 border border-amber-400/60 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xl">
                  <div>
                    <div className="font-semibold text-amber-300">
                      Therapist Camera Required
                    </div>
                    <p className="mt-0.5 leading-relaxed text-amber-100/90">
                      {cameraError ||
                        'Video must be enabled for therapists during live video sessions.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void ensureCameraEnabled()}
                    className="min-h-[38px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#050507] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Turn On Camera (Required)</span>
                  </button>
                </div>
              )}

              {/* Client Camera Error Banner (visible when client clicks Turn Camera On and permission/device fails) */}
              {!isTherapistCameraRequired && cameraError && (
                <div className="absolute inset-x-4 top-4 z-20 p-3.5 rounded-xl bg-rose-950/90 border border-rose-400/60 text-xs text-rose-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xl">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-rose-200">
                      Could not turn on your camera
                    </div>
                    <p className="leading-relaxed text-rose-100/90">{cameraError}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void ensureCameraEnabled()}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-rose-400 hover:bg-rose-300 text-[#050507] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Retry Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraError(null)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-300/40 text-rose-100 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Autoplay Audio Unblock Banner if Browser Blocked Remote Voice */}
              {audioPlaybackBlocked && (
                <div className="absolute inset-x-4 bottom-4 z-20 flex justify-center">
                  <button
                    type="button"
                    onClick={handleResumeRemoteAudio}
                    className="min-h-[40px] px-4 py-2 rounded-full bg-[#5EEAD4] hover:bg-[#82F0DF] text-[#050507] text-xs font-semibold inline-flex items-center gap-2 shadow-xl cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Tap to Hear Remote Voice</span>
                  </button>
                </div>
              )}

              {/* Local Camera View — switches smoothly between PiP and main stage without re-mounting <video> */}
              {canShowLocalVideo && (
                <div
                  className={
                    showLocalInMain
                      ? 'w-full h-full overflow-hidden'
                      : 'group absolute bottom-3 right-3 z-20 w-32 sm:w-44 aspect-video rounded-xl overflow-hidden border border-slate-700/90 bg-[#121827] shadow-xl'
                  }
                >
                  <video
                    ref={(el) => {
                      localVideoRef.current = el;
                      if (el) {
                        const stream = localStreamRef.current;
                        const tracks =
                          stream?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
                        const currentStream = el.srcObject as MediaStream | null;
                        const currentTrackId = currentStream?.getVideoTracks?.()?.[0]?.id;
                        if (tracks.length > 0 && currentTrackId !== tracks[0].id) {
                          el.srcObject = new MediaStream(tracks);
                          el.play().catch(() => undefined);
                        }
                      }
                    }}
                    autoPlay
                    muted
                    playsInline
                    style={
                      showLocalInMain
                        ? {
                            transform: `translate3d(${videoPan.x}px, ${videoPan.y}px, 0) scale(${videoZoom})`,
                            transformOrigin: 'center center',
                          }
                        : undefined
                    }
                    className={`w-full h-full object-cover ${
                      showLocalInMain && !isDraggingVideo
                        ? 'transition-transform duration-150 ease-out'
                        : ''
                    }`}
                  />
                  {!showLocalInMain && (
                    <button
                      type="button"
                      onClick={handleToggleSwapFeeds}
                      aria-label="Focus your camera on main screen"
                      title="Focus your camera"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-[#0B101B]/75 text-slate-200 hover:text-[#5EEAD4] inline-flex items-center justify-center opacity-85 hover:opacity-100 cursor-pointer transition-opacity"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {error &&
                !(isTherapistCameraRequired && (!hasLocalVideo || cameraOff)) &&
                !(!isTherapistCameraRequired && cameraError) && (
                <div className="absolute inset-x-4 top-4 p-3 rounded-xl bg-rose-500/20 border border-rose-500/50 text-xs text-rose-100 text-center">
                  {error}
                </div>
              )}
            </div>

            {/* Call Controls */}
            <div
              className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-center gap-3 ${
                isCallExpanded
                  ? 'border-slate-800/90 bg-[#0B0F1A]'
                  : 'border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B]'
              }`}
            >
              <button
                type="button"
                onClick={() => void ensureMicEnabled()}
                aria-label={
                  !hasLocalAudio
                    ? 'Enable microphone'
                    : micMuted
                      ? 'Unmute microphone'
                      : 'Mute microphone'
                }
                className={`min-h-[42px] px-4 rounded-full border inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
                  !hasLocalAudio || micMuted
                    ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-200'
                    : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100 dark:bg-[#161E31] dark:border-slate-700 dark:text-slate-200 dark:hover:text-white'
                }`}
              >
                {!hasLocalAudio || micMuted ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                <span>
                  {!hasLocalAudio
                    ? 'Enable Mic'
                    : micMuted
                      ? 'Unmute'
                      : 'Mute'}
                </span>
              </button>

              {effectiveCallMode === 'video' && (
                isTherapistCameraRequired ? (
                  hasLocalVideo && !cameraOff ? (
                    <span
                      title="Therapist camera must remain on during video sessions"
                      className="min-h-[42px] px-4 rounded-full border border-teal-500/50 bg-teal-50 text-teal-800 dark:border-[#5EEAD4]/40 dark:bg-[#5EEAD4]/10 dark:text-[#5EEAD4] inline-flex items-center gap-2 text-xs font-semibold select-none"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Camera On (Compulsory)</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void ensureCameraEnabled()}
                      className="min-h-[42px] px-4 rounded-full border border-amber-500 bg-amber-500 hover:bg-amber-400 text-[#050507] inline-flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Video className="w-4 h-4" />
                      <span>Turn On Camera (Required)</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={startingCamera}
                    onClick={() => void ensureCameraEnabled()}
                    aria-label={
                      startingCamera
                        ? 'Starting camera'
                        : !hasLocalVideo || cameraOff
                          ? 'Turn camera on'
                          : 'Turn camera off'
                    }
                    className={`min-h-[42px] px-4 rounded-full border inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-70 ${
                      !hasLocalVideo || cameraOff
                        ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-200'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100 dark:bg-[#161E31] dark:border-slate-700 dark:text-slate-200 dark:hover:text-white'
                    }`}
                  >
                    {!hasLocalVideo || cameraOff ? (
                      <VideoOff className="w-4 h-4" />
                    ) : (
                      <Video className="w-4 h-4" />
                    )}
                    <span>
                      {startingCamera && (!hasLocalVideo || cameraOff)
                        ? 'Starting Camera...'
                        : !hasLocalVideo || cameraOff
                          ? 'Turn Camera On'
                          : 'Camera On'}
                    </span>
                  </button>
                )
              )}

              <button
                type="button"
                onClick={handleEndCall}
                className="min-h-[42px] px-5 rounded-full bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-lg shadow-rose-500/20"
              >
                <PhoneOff className="w-4 h-4" />
                <span>{demoMode ? 'Exit Preview' : 'End Session'}</span>
              </button>
            </div>
          </div>

          {/* Live Client <-> Therapist Session Messaging */}
          <div className="rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 overflow-hidden flex flex-col shadow-xs dark:shadow-none">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <MessageSquare className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
                <span>Live Session Messaging</span>
              </div>
              <span className="text-[11px] text-slate-600 dark:text-slate-400">
                Sending as{' '}
                <strong className="font-semibold text-teal-700 dark:text-[#5EEAD4]">
                  {effectiveRole === 'client' ? 'Client / User' : 'Therapist'}
                </strong>
              </span>
            </div>

            <div className="p-4 space-y-2.5 h-52 overflow-y-auto bg-slate-50/40 dark:bg-[#0B0F1A]">
              {roomMessages.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                  No messages yet. Type below to send a live message or therapist response.
                </p>
              ) : (
                roomMessages.map((msg) => {
                  const isMine = msg.senderRole === effectiveRole;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isMine ? 'items-end' : 'items-start'
                      }`}
                    >
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                        {msg.senderRole === 'therapist' ? 'Therapist' : 'Client'} ·{' '}
                        {msg.senderName}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                          isMine
                            ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#0B0F19] font-medium'
                            : 'bg-white dark:bg-[#141B2D] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <form
              onSubmit={sendSessionMessage}
              className="p-3 border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0F1524] flex items-center gap-2"
            >
              <input
                type="text"
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                placeholder={
                  effectiveRole === 'therapist'
                    ? 'Reply as therapist...'
                    : 'Send a message to your therapist...'
                }
                maxLength={2000}
                className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
              />
              <button
                type="submit"
                disabled={!draftMessage.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>

        {/* Shared Reflection Memory & Therapist Guidance Context Panel */}
        <aside className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0F1524] border border-slate-200 dark:border-slate-800/90 p-5 flex flex-col gap-4 max-h-[700px] overflow-y-auto shadow-xs dark:shadow-none">
          <div className="pb-3.5 border-b border-slate-200 dark:border-slate-800/80 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                  {asideTab === 'guidance' && effectiveRole === 'therapist' ? (
                    <Sparkles className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
                  ) : asideTab === 'clinical_notes' && effectiveRole === 'therapist' ? (
                    <FileText className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                  ) : (
                    <BookOpen className="w-4 h-4" />
                  )}
                  <span>
                    {asideTab === 'guidance' && effectiveRole === 'therapist'
                      ? 'Session Guidance & AI Plan'
                      : asideTab === 'clinical_notes' && effectiveRole === 'therapist'
                        ? 'Private Clinical Case Notes'
                        : 'Shared Reflection Memory'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {asideTab === 'guidance' && effectiveRole === 'therapist'
                    ? 'Capture solutions & boundaries so their between-session AI stays aligned.'
                    : asideTab === 'clinical_notes' && effectiveRole === 'therapist'
                      ? 'Strictly confidential practitioner notes — never visible to the client or AI.'
                      : `Shared live with ${connection.therapistName} for session continuity.`}
                </p>
              </div>

              {effectiveRole === 'client' && (
                <button
                  type="button"
                  onClick={() => setShowShareReflectionForm((v) => !v)}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-violet-500/40 bg-violet-50 hover:bg-violet-100 dark:bg-[#A78BFA]/15 dark:hover:bg-[#A78BFA]/25 text-violet-800 dark:text-[#DDD6FE] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{showShareReflectionForm ? 'Cancel' : 'Share Reflection'}</span>
                </button>
              )}
            </div>

            {effectiveRole === 'therapist' && (
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#131A2C] border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAsideTab('reflections')}
                  className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    asideTab === 'reflections'
                      ? 'bg-white dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Reflections
                </button>
                <button
                  type="button"
                  onClick={() => setAsideTab('clinical_notes')}
                  className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    asideTab === 'clinical_notes'
                      ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#050507] font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Case Notes
                </button>
                <button
                  type="button"
                  onClick={() => setAsideTab('guidance')}
                  className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    asideTab === 'guidance'
                      ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#050507] font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  AI Plan
                </button>
              </div>
            )}
          </div>

          {effectiveRole === 'therapist' && asideTab === 'clinical_notes' ? (
            <form onSubmit={handleSaveSessionClinicalNote} className="space-y-3">
              <div className="rounded-lg bg-teal-50/70 dark:bg-[#5EEAD4]/[0.07] border border-teal-200 dark:border-[#5EEAD4]/25 px-3 py-2 flex items-start gap-2 text-[11px] text-teal-900 dark:text-teal-100">
                <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  Private clinical record under professional confidentiality (shared only under an immediate safety risk exception).
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Presenting History &amp; Context
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={noteHistory}
                  onChange={(e) => setNoteHistory(e.target.value)}
                  placeholder="Background history so the client never has to repeat their story..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Triggers &amp; Patterns
                </label>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={noteTriggers}
                  onChange={(e) => setNoteTriggers(e.target.value)}
                  placeholder="Key stressors, emotional triggers, and recurring dynamics..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Progress &amp; Session Continuity
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={noteProgress}
                  onChange={(e) => setNoteProgress(e.target.value)}
                  placeholder="Progress observed today..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Pick Up Next Session With
                </label>
                <input
                  type="text"
                  maxLength={1000}
                  value={noteNextFocus}
                  onChange={(e) => setNoteNextFocus(e.target.value)}
                  placeholder="Next week’s opening thread..."
                  className="w-full min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noteSafetyFlag}
                    onChange={(e) => setNoteSafetyFlag(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600"
                  />
                  <span className="inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    <span>Immediate safety risk exception</span>
                  </span>
                </label>
                {noteSafetyFlag && (
                  <input
                    type="text"
                    maxLength={800}
                    value={noteSafetyNote}
                    onChange={(e) => setNoteSafetyNote(e.target.value)}
                    placeholder="Safety risk details / action taken..."
                    className="w-full min-h-[34px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-rose-300 dark:border-rose-500/40 text-xs text-slate-900 dark:text-slate-100"
                  />
                )}
              </div>

              {noteError && (
                <p role="alert" className="text-[11px] text-rose-700 dark:text-rose-300">
                  {noteError}
                </p>
              )}
              {noteNotice && (
                <p className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                  {noteNotice}
                </p>
              )}

              <button
                type="submit"
                disabled={savingNote}
                className="w-full min-h-[38px] rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{savingNote ? 'Saving...' : 'Save Confidential Case Notes'}</span>
              </button>
            </form>
          ) : effectiveRole === 'therapist' && asideTab === 'guidance' ? (
            <form onSubmit={handleSaveSessionCarePlan} className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mindset &amp; Grounding Focus
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={planGuidance}
                  onChange={(e) => setPlanGuidance(e.target.value)}
                  placeholder="How is the client arriving today, and what steadying perspective helped calm them?"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Practical Solutions &amp; Agreed Steps
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={planSolutions}
                  onChange={(e) => setPlanSolutions(e.target.value)}
                  placeholder="Solutions, mindset shifts, or homework agreed during this session..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Coping Exercises to Reinforce
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={planCoping}
                  onChange={(e) => setPlanCoping(e.target.value)}
                  placeholder="e.g., 4-7-8 breathing, evening worry journal"
                  className="w-full min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Between-Session AI Tone
                </label>
                <select
                  value={planTone}
                  onChange={(e) =>
                    setPlanTone(e.target.value as CommunicationToneOption)
                  }
                  className="w-full min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {COMMUNICATION_TONE_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Topics / Approaches to Avoid
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={planAvoid}
                  onChange={(e) => setPlanAvoid(e.target.value)}
                  placeholder="Optional boundaries for AI between sessions..."
                  className="w-full min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {planError && (
                <p role="alert" className="text-[11px] text-rose-700 dark:text-rose-300">
                  {planError}
                </p>
              )}
              {planNotice && (
                <p className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4]">
                  {planNotice}
                </p>
              )}

              <button
                type="submit"
                disabled={savingPlan}
                className="w-full min-h-[38px] rounded-xl bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-50 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer"
              >
                {savingPlan ? 'Saving...' : 'Save to Client AI Care Plan'}
              </button>
            </form>
          ) : (
            <>

          {/* Live Mid-Call Reflection Composer (Client) */}
          {effectiveRole === 'client' && showShareReflectionForm && (
            <form
              onSubmit={handleShareLiveReflection}
              className="rounded-xl border border-violet-300 dark:border-[#A78BFA]/40 bg-violet-50/50 dark:bg-[#131A2C] p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Send Live Reflection to Therapist
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newRefTitle}
                  onChange={(e) => setNewRefTitle(e.target.value)}
                  placeholder="Mindset label (optional)"
                  maxLength={100}
                  className="col-span-2 min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={newRefScore}
                  onChange={(e) => setNewRefScore(Number(e.target.value))}
                  aria-label="Mood score 1 to 10"
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                rows={2}
                required
                value={newRefSummary}
                onChange={(e) => setNewRefSummary(e.target.value)}
                placeholder="Write a reflection note or recent thought pattern to share live..."
                maxLength={800}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-none"
              />
              <button
                type="submit"
                disabled={!newRefSummary.trim()}
                className="w-full min-h-[36px] rounded-lg bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold cursor-pointer"
              >
                Send Reflection Card Live
              </button>
            </form>
          )}

          <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
            {snapshot?.sessionIntent === 'chemistry_call' && (
              <div className="rounded-lg bg-violet-50/70 dark:bg-[#A78BFA]/10 border border-violet-200 dark:border-[#A78BFA]/30 px-3 py-2 text-[11px] font-medium text-violet-900 dark:text-[#DDD6FE]">
                15-Min Chemistry Call · Vibe check &amp; high-level goals before full commitment
              </div>
            )}
            <div>
              <span className="text-slate-500 dark:text-slate-400">
                Client Alias:{' '}
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {snapshot?.clientAlias || connection.clientAlias}
              </span>
            </div>
            {snapshot?.highLevelGoals && (
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  High-Level Goals:{' '}
                </span>
                <span className="text-slate-800 dark:text-slate-200">
                  {snapshot.highLevelGoals}
                </span>
              </div>
            )}
            {snapshot?.preferredContactNote && (
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  Phone / WhatsApp Note:{' '}
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  {snapshot.preferredContactNote}
                </span>
              </div>
            )}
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
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
                <span>Shared Reflection Summaries</span>
              </span>
              <span className="font-mono tabular-nums text-[10px]">
                {snapshot?.reflections?.length ?? 0} attached
              </span>
            </div>

            {!snapshot?.reflections || snapshot.reflections.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                No prior reflection cards attached yet.{' '}
                {effectiveRole === 'client'
                  ? 'Click "Share Reflection" above to send one live right now.'
                  : 'The client can also share a live reflection card at any moment during the call.'}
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
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
