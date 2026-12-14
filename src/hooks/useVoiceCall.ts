import { useCallback, useEffect, useRef, useState } from 'react';
import { detectCrisisKeywords } from '../shared/crisis';
import type { PreScreeningProfile } from '../shared/preScreening';
import type { ConversationMessage } from '../shared/conversation';
import type { TranscriptEntry } from '../db/schema';

export type CallState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'crisis';

export interface VoiceCallResult {
  transcript: TranscriptEntry[];
  durationSeconds: number;
  crisisFlagged: boolean;
}

function downsampleBuffer(
  buffer: Float32Array,
  inputRate: number,
  outputRate: number
): Float32Array {
  if (inputRate === outputRate) return buffer;
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (
      let i = offsetBuffer;
      i < nextOffsetBuffer && i < buffer.length;
      i++
    ) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

function floatToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export function useVoiceCall(
  getIdToken: () => Promise<string | null>,
  onTranscriptSync?: (entries: TranscriptEntry[], callId: string) => void
) {
  const [callState, setCallState] = useState<CallState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [liveCaption, setLiveCaption] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [crisisInfo, setCrisisInfo] = useState<{
    triggered: boolean;
    matchedTerm?: string;
  }>({ triggered: false });

  const micVolumeRef = useRef(0);
  const aiVolumeRef = useRef(0);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);

  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const speakingEndTimerRef = useRef<number | null>(null);

  const isMutedRef = useRef(false);
  const isReadyRef = useRef(false);
  const aiTurnActiveRef = useRef(false);
  const lastAiAudioEndRef = useRef<number>(0);
  const callStateRef = useRef<CallState>('idle');
  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const rollingTranscriptRef = useRef('');
  const startTimestampRef = useRef<number>(0);
  const durationSecondsRef = useRef<number>(0);
  const timerIntervalRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const crisisFlaggedRef = useRef(false);
  const callIdRef = useRef<string>('');
  const onTranscriptSyncRef = useRef(onTranscriptSync);

  // Lifecycle & unlimited-duration continuity refs
  const userEndedRef = useRef(false);
  const resumeHandleRef = useRef<string | null>(null);
  const sessionParamsRef = useRef<{
    preScreening: PreScreeningProfile | null;
    recentThread: ConversationMessage[];
    threadId: string | null;
  }>({
    preScreening: null,
    recentThread: [],
    threadId: null,
  });
  const wsPingTimerRef = useRef<number | null>(null);
  const rotationCheckTimerRef = useRef<number | null>(null);
  const rotationDeadlineTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const isRotatingSocketRef = useRef<boolean>(false);
  const isReconnectingClientRef = useRef<boolean>(false);
  const pendingRotationWsRef = useRef<WebSocket | null>(null);
  const supersededSocketsRef = useRef<WeakSet<WebSocket>>(new WeakSet());

  useEffect(() => {
    onTranscriptSyncRef.current = onTranscriptSync;
  }, [onTranscriptSync]);

  const updateCallState = useCallback((next: CallState) => {
    if (callStateRef.current === next) return;
    callStateRef.current = next;
    setCallState(next);
  }, []);

  const clearSocketTimers = useCallback(() => {
    if (wsPingTimerRef.current !== null) {
      window.clearInterval(wsPingTimerRef.current);
      wsPingTimerRef.current = null;
    }
    if (rotationCheckTimerRef.current !== null) {
      window.clearTimeout(rotationCheckTimerRef.current);
      window.clearInterval(rotationCheckTimerRef.current);
      rotationCheckTimerRef.current = null;
    }
    if (rotationDeadlineTimerRef.current !== null) {
      window.clearTimeout(rotationDeadlineTimerRef.current);
      rotationDeadlineTimerRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const stopAudioPlaybackQueue = useCallback(() => {
    aiTurnActiveRef.current = false;
    if (speakingEndTimerRef.current !== null) {
      window.clearTimeout(speakingEndTimerRef.current);
      speakingEndTimerRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped sources
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    aiVolumeRef.current = 0;
  }, []);

  const appendTranscript = useCallback(
    (role: 'user' | 'assistant', chunk: string) => {
      const cleaned = chunk.trim();
      if (!cleaned) return;
      const list = transcriptRef.current;
      const last = list[list.length - 1];
      if (last && last.role === role) {
        last.text = `${last.text} ${cleaned}`.trim();
      } else {
        list.push({
          role,
          text: cleaned,
          timestamp: new Date().toISOString(),
        });
      }
      if (callIdRef.current) {
        onTranscriptSyncRef.current?.(
          list.map((item) => ({ ...item })),
          callIdRef.current
        );
      }
    },
    []
  );

  const closeSocketSafely = useCallback((sock: WebSocket | null) => {
    if (!sock) return;
    supersededSocketsRef.current.add(sock);
    try {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(JSON.stringify({ type: 'stop' }));
      }
      sock.close();
    } catch {
      // Ignore close errors
    }
  }, []);

  const cleanupResources = useCallback(() => {
    isReadyRef.current = false;
    isRotatingSocketRef.current = false;
    isReconnectingClientRef.current = false;
    reconnectAttemptsRef.current = 0;
    clearSocketTimers();

    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    stopAudioPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      silentGainRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.onstatechange = null;
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.onstatechange = null;
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    analyserRef.current = null;

    if (pendingRotationWsRef.current) {
      closeSocketSafely(pendingRotationWsRef.current);
      pendingRotationWsRef.current = null;
    }
    if (wsRef.current) {
      closeSocketSafely(wsRef.current);
      wsRef.current = null;
    }

    micVolumeRef.current = 0;
    aiVolumeRef.current = 0;
  }, [clearSocketTimers, closeSocketSafely, stopAudioPlaybackQueue]);

  useEffect(() => {
    return () => {
      userEndedRef.current = true;
      cleanupResources();
    };
  }, [cleanupResources]);

  const schedulePcmPlayback = useCallback(
    (base64Audio: string) => {
      const outputCtx = outputCtxRef.current;
      const analyser = analyserRef.current;
      if (!outputCtx || !analyser) return;

      if (outputCtx.state === 'suspended') {
        outputCtx.resume().catch(() => {});
      }

      const float32 = base64ToFloat32Pcm(base64Audio);
      if (float32.length === 0) return;

      if (speakingEndTimerRef.current !== null) {
        window.clearTimeout(speakingEndTimerRef.current);
        speakingEndTimerRef.current = null;
      }

      const buffer = outputCtx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);

      const source = outputCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);

      // Small 45ms lead buffer when starting a fresh utterance prevents network jitter gaps
      const leadTime = activeSourcesRef.current.size === 0 ? 0.045 : 0.008;
      const startAt = Math.max(
        outputCtx.currentTime + leadTime,
        nextStartTimeRef.current
      );
      source.start(startAt);
      nextStartTimeRef.current = startAt + buffer.duration;

      activeSourcesRef.current.add(source);
      aiTurnActiveRef.current = true;
      if (callStateRef.current !== 'crisis') {
        updateCallState('speaking');
      }

      source.onended = () => {
        activeSourcesRef.current.delete(source);
        lastAiAudioEndRef.current = Date.now();
        if (activeSourcesRef.current.size === 0) {
          speakingEndTimerRef.current = window.setTimeout(() => {
            if (
              activeSourcesRef.current.size === 0 &&
              !aiTurnActiveRef.current &&
              callStateRef.current === 'speaking'
            ) {
              updateCallState('listening');
            }
          }, 280);
        }
      };
    },
    [updateCallState]
  );

  const triggerCrisisPause = useCallback(
    (matchedTerm?: string) => {
      userEndedRef.current = true;
      crisisFlaggedRef.current = true;
      setCrisisInfo({ triggered: true, matchedTerm });
      cleanupResources();
      updateCallState('crisis');
    },
    [cleanupResources, updateCallState]
  );

  const openLiveSocketRef = useRef<
    ((opts: { isReconnect: boolean; replaceOldSocket?: WebSocket | null }) => Promise<void>) | null
  >(null);

  const scheduleReactiveReconnect = useCallback(() => {
    if (
      userEndedRef.current ||
      crisisFlaggedRef.current ||
      callStateRef.current === 'idle' ||
      isReconnectingClientRef.current
    ) {
      return;
    }

    if (activeSourcesRef.current.size === 0) {
      aiTurnActiveRef.current = false;
      if (callStateRef.current === 'speaking') {
        updateCallState('listening');
      }
    }

    const backoffDelays = [350, 900, 1600, 2500, 4000, 5000];
    if (reconnectAttemptsRef.current >= backoffDelays.length) {
      setErrorMessage('Voice connection was interrupted and could not reconnect.');
      cleanupResources();
      updateCallState('idle');
      return;
    }

    const delayMs = backoffDelays[reconnectAttemptsRef.current];
    reconnectAttemptsRef.current += 1;
    isReconnectingClientRef.current = true;

    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
    }

    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (
        userEndedRef.current ||
        crisisFlaggedRef.current ||
        callStateRef.current === 'idle'
      ) {
        isReconnectingClientRef.current = false;
        return;
      }
      isReconnectingClientRef.current = false;
      openLiveSocketRef.current
        ?.({ isReconnect: true })
        .catch(() => {
          scheduleReactiveReconnect();
        });
    }, delayMs);
  }, [cleanupResources, updateCallState]);

  const scheduleSocketProactiveRotation = useCallback((activeWs: WebSocket) => {
    clearSocketTimers();

    // Client WebSocket keepalive ping every 20s to avoid proxy idle timeouts
    wsPingTimerRef.current = window.setInterval(() => {
      if (
        userEndedRef.current ||
        crisisFlaggedRef.current ||
        wsRef.current !== activeWs ||
        activeWs.readyState !== WebSocket.OPEN
      ) {
        return;
      }
      try {
        activeWs.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // Handled by socket close/error listeners
      }
    }, 20000);

    const launchRotation = () => {
      if (
        userEndedRef.current ||
        crisisFlaggedRef.current ||
        callStateRef.current === 'idle' ||
        wsRef.current !== activeWs ||
        isRotatingSocketRef.current
      ) {
        return;
      }
      if (rotationCheckTimerRef.current !== null) {
        window.clearTimeout(rotationCheckTimerRef.current);
        window.clearInterval(rotationCheckTimerRef.current);
        rotationCheckTimerRef.current = null;
      }
      if (rotationDeadlineTimerRef.current !== null) {
        window.clearTimeout(rotationDeadlineTimerRef.current);
        rotationDeadlineTimerRef.current = null;
      }
      isRotatingSocketRef.current = true;
      openLiveSocketRef.current
        ?.({ isReconnect: true, replaceOldSocket: activeWs })
        .catch(() => {
          isRotatingSocketRef.current = false;
        });
    };

    // Wait until 220s (3m 40s), then rotate cleanly on the next quiet pause before Cloud Run's 300s cutoff
    rotationCheckTimerRef.current = window.setTimeout(() => {
      if (
        userEndedRef.current ||
        crisisFlaggedRef.current ||
        wsRef.current !== activeWs
      ) {
        return;
      }
      if (!aiTurnActiveRef.current && activeSourcesRef.current.size === 0) {
        launchRotation();
        return;
      }
      rotationCheckTimerRef.current = window.setInterval(() => {
        if (
          userEndedRef.current ||
          crisisFlaggedRef.current ||
          wsRef.current !== activeWs
        ) {
          if (rotationCheckTimerRef.current !== null) {
            window.clearInterval(rotationCheckTimerRef.current);
            rotationCheckTimerRef.current = null;
          }
          return;
        }
        if (!aiTurnActiveRef.current && activeSourcesRef.current.size === 0) {
          launchRotation();
        }
      }, 500);
    }, 220000);

    // Hard ceiling at 255s (4m 15s) guarantees rotation completes well ahead of 300s
    rotationDeadlineTimerRef.current = window.setTimeout(() => {
      launchRotation();
    }, 255000);
  }, [clearSocketTimers]);

  const openLiveSocket = useCallback(
    async (opts: { isReconnect: boolean; replaceOldSocket?: WebSocket | null }) => {
      if (userEndedRef.current || crisisFlaggedRef.current) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      const isBackgroundSwap = Boolean(opts.replaceOldSocket);

      if (isBackgroundSwap) {
        pendingRotationWsRef.current = ws;
      } else {
        wsRef.current = ws;
      }

      const idToken = await getIdToken().catch(() => null);

      if (userEndedRef.current || crisisFlaggedRef.current) {
        closeSocketSafely(ws);
        return;
      }

      ws.onopen = () => {
        if (
          userEndedRef.current ||
          crisisFlaggedRef.current ||
          supersededSocketsRef.current.has(ws)
        ) {
          closeSocketSafely(ws);
          return;
        }
        const params = sessionParamsRef.current;
        ws.send(
          JSON.stringify({
            type: 'start',
            idToken: idToken ?? '',
            preScreening: params.preScreening,
            recentThread: params.recentThread.slice(-24),
            threadId: params.threadId,
            isReconnect: opts.isReconnect,
            resumeHandle: opts.isReconnect ? resumeHandleRef.current : null,
            ongoingTranscript: opts.isReconnect
              ? transcriptRef.current
                  .slice(-24)
                  .map((entry) => ({ role: entry.role, text: entry.text }))
              : undefined,
          })
        );
      };

      ws.onmessage = (event) => {
        if (supersededSocketsRef.current.has(ws)) return;

        let msg: {
          type?: string;
          data?: string;
          text?: string;
          matchedTerm?: string;
          message?: string;
          handle?: string;
          reconnected?: boolean;
        };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'pong') {
          return;
        }

        if (msg.type === 'resumptionUpdate' && typeof msg.handle === 'string') {
          resumeHandleRef.current = msg.handle;
          return;
        }

        if (msg.type === 'ready') {
          if (opts.replaceOldSocket) {
            pendingRotationWsRef.current = null;
            wsRef.current = ws;
            isRotatingSocketRef.current = false;
            closeSocketSafely(opts.replaceOldSocket);
          } else {
            wsRef.current = ws;
          }

          isReadyRef.current = true;
          isReconnectingClientRef.current = false;
          reconnectAttemptsRef.current = 0;

          if (!msg.reconnected && timerIntervalRef.current === null) {
            startTimestampRef.current = Date.now();
            updateCallState('listening');
            timerIntervalRef.current = window.setInterval(() => {
              const nextSec = Math.floor(
                (Date.now() - startTimestampRef.current) / 1000
              );
              durationSecondsRef.current = nextSec;
              setDurationSeconds(nextSec);
            }, 1000);
          } else if (callStateRef.current === 'connecting') {
            updateCallState('listening');
          }

          scheduleSocketProactiveRotation(ws);
          return;
        }

        // Only process media/transcripts from the active live socket
        if (wsRef.current !== ws) {
          return;
        }

        if (msg.type === 'audio' && msg.data) {
          schedulePcmPlayback(msg.data);
          return;
        }

        if (msg.type === 'interrupted') {
          stopAudioPlaybackQueue();
          if (callStateRef.current !== 'crisis') {
            updateCallState('listening');
          }
          return;
        }

        if (msg.type === 'inputTranscript' && msg.text) {
          appendTranscript('user', msg.text);
          rollingTranscriptRef.current =
            `${rollingTranscriptRef.current} ${msg.text}`.slice(-280);
          const localCrisis = detectCrisisKeywords(
            rollingTranscriptRef.current
          );
          if (localCrisis.triggered) {
            triggerCrisisPause(localCrisis.matchedTerm);
          }
          return;
        }

        if (msg.type === 'outputTranscript' && msg.text) {
          appendTranscript('assistant', msg.text);
          setLiveCaption((prev) => {
            const next = `${prev} ${msg.text}`.trim();
            return next.length > 160 ? msg.text!.trim() : next;
          });
          return;
        }

        if (msg.type === 'turnComplete') {
          aiTurnActiveRef.current = false;
          if (
            activeSourcesRef.current.size === 0 &&
            callStateRef.current === 'speaking'
          ) {
            if (speakingEndTimerRef.current !== null) {
              window.clearTimeout(speakingEndTimerRef.current);
            }
            speakingEndTimerRef.current = window.setTimeout(() => {
              if (
                activeSourcesRef.current.size === 0 &&
                !aiTurnActiveRef.current &&
                callStateRef.current === 'speaking'
              ) {
                updateCallState('listening');
              }
            }, 220);
          }
          return;
        }

        if (msg.type === 'crisis') {
          triggerCrisisPause(msg.matchedTerm);
          return;
        }

        if (msg.type === 'error') {
          if (!opts.isReconnect && !isReadyRef.current) {
            setErrorMessage(
              msg.message || 'Voice connection could not be established.'
            );
            userEndedRef.current = true;
            cleanupResources();
            updateCallState('idle');
            return;
          }
          closeSocketSafely(ws);
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          scheduleReactiveReconnect();
        }
      };

      const handleUnexpectedSocketDrop = () => {
        if (supersededSocketsRef.current.has(ws)) return;
        supersededSocketsRef.current.add(ws);

        if (pendingRotationWsRef.current === ws) {
          pendingRotationWsRef.current = null;
          isRotatingSocketRef.current = false;
          if (!wsRef.current) {
            scheduleReactiveReconnect();
            return;
          }
          // Active socket is still healthy; reschedule rotation soon
          if (
            wsRef.current !== ws &&
            !userEndedRef.current &&
            !crisisFlaggedRef.current
          ) {
            const activeSock = wsRef.current;
            window.setTimeout(() => {
              if (
                wsRef.current === activeSock &&
                !userEndedRef.current &&
                !crisisFlaggedRef.current &&
                !isRotatingSocketRef.current
              ) {
                isRotatingSocketRef.current = true;
                openLiveSocketRef.current
                  ?.({ isReconnect: true, replaceOldSocket: activeSock })
                  .catch(() => {
                    isRotatingSocketRef.current = false;
                  });
              }
            }, 4000);
          }
          return;
        }

        if (wsRef.current === ws) {
          wsRef.current = null;
        }

        if (
          !userEndedRef.current &&
          !crisisFlaggedRef.current &&
          callStateRef.current !== 'idle'
        ) {
          if (isRotatingSocketRef.current && pendingRotationWsRef.current) {
            // Let the in-flight rotation socket seamlessly become the primary socket
            return;
          }
          scheduleReactiveReconnect();
        }
      };

      ws.onerror = () => {
        handleUnexpectedSocketDrop();
      };

      ws.onclose = () => {
        handleUnexpectedSocketDrop();
      };
    },
    [
      appendTranscript,
      cleanupResources,
      closeSocketSafely,
      getIdToken,
      schedulePcmPlayback,
      scheduleReactiveReconnect,
      scheduleSocketProactiveRotation,
      stopAudioPlaybackQueue,
      triggerCrisisPause,
      updateCallState,
    ]
  );

  useEffect(() => {
    openLiveSocketRef.current = openLiveSocket;
  }, [openLiveSocket]);

  const startCall = useCallback(
    async (
      preScreening?: PreScreeningProfile | null,
      recentThread?: ConversationMessage[],
      threadId?: string | null
    ) => {
      if (callStateRef.current !== 'idle') return;

      userEndedRef.current = false;
      crisisFlaggedRef.current = false;
      isReadyRef.current = false;
      isRotatingSocketRef.current = false;
      isReconnectingClientRef.current = false;
      reconnectAttemptsRef.current = 0;
      resumeHandleRef.current = null;
      pendingRotationWsRef.current = null;

      sessionParamsRef.current = {
        preScreening: preScreening ?? null,
        recentThread: (recentThread ?? []).slice(-24),
        threadId: threadId ?? null,
      };

      callIdRef.current = `${Date.now()}`;
      setErrorMessage(null);
      setLiveCaption('');
      setCrisisInfo({ triggered: false });
      transcriptRef.current = [];
      rollingTranscriptRef.current = '';
      startTimestampRef.current = 0;
      durationSecondsRef.current = 0;
      setDurationSeconds(0);
      setIsMuted(false);
      isMutedRef.current = false;
      updateCallState('connecting');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        streamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }

        inputCtx.onstatechange = () => {
          if (
            !userEndedRef.current &&
            callStateRef.current !== 'idle' &&
            inputCtx.state === 'suspended'
          ) {
            inputCtx.resume().catch(() => {});
          }
        };
        outputCtx.onstatechange = () => {
          if (
            !userEndedRef.current &&
            callStateRef.current !== 'idle' &&
            outputCtx.state === 'suspended'
          ) {
            outputCtx.resume().catch(() => {});
          }
        };

        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;

        const analyser = outputCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        analyser.connect(outputCtx.destination);
        analyserRef.current = analyser;
        nextStartTimeRef.current = outputCtx.currentTime;

        const sourceNode = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;

        sourceNodeRef.current = sourceNode;
        processorRef.current = processor;
        silentGainRef.current = silentGain;

        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          if (
            isMutedRef.current ||
            !isReadyRef.current ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            micVolumeRef.current = 0;
            return;
          }

          const raw = e.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < raw.length; i++) {
            sumSq += raw[i] * raw[i];
          }
          const rms = Math.sqrt(sumSq / raw.length);
          micVolumeRef.current = Math.min(1, rms * 5.5);

          // Protect StillMind's own natural pauses from speaker-bleed/noise false
          // interruptions while keeping explicit louder user speech responsive.
          const isAiActiveOrSettling =
            activeSourcesRef.current.size > 0 ||
            aiTurnActiveRef.current ||
            Date.now() - lastAiAudioEndRef.current < 350;
          if (isAiActiveOrSettling && rms < 0.032) {
            return;
          }

          const downsampled = downsampleBuffer(raw, inputCtx.sampleRate, 16000);
          const base64 = floatToInt16Base64(downsampled);
          wsRef.current.send(JSON.stringify({ type: 'audio', data: base64 }));
        };

        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const sampleOutputAmplitude = () => {
          if (!analyserRef.current) return;
          if (activeSourcesRef.current.size > 0) {
            analyserRef.current.getByteFrequencyData(freqData);
            let total = 0;
            for (let i = 0; i < freqData.length; i++) {
              total += freqData[i];
            }
            const avg = total / freqData.length / 255;
            aiVolumeRef.current = Math.min(1, avg * 2.4);
          } else {
            aiVolumeRef.current = 0;
          }
          rafRef.current = window.requestAnimationFrame(sampleOutputAmplitude);
        };
        rafRef.current = window.requestAnimationFrame(sampleOutputAmplitude);

        await openLiveSocket({ isReconnect: false });
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Microphone access is required for a voice call.';
        setErrorMessage(
          msg.includes('Permission') || msg.includes('NotAllowed')
            ? 'Please allow microphone access in your browser to start the call.'
            : msg
        );
        userEndedRef.current = true;
        cleanupResources();
        updateCallState('idle');
      }
    },
    [cleanupResources, openLiveSocket, updateCallState]
  );

  const endCall = useCallback((): VoiceCallResult => {
    userEndedRef.current = true;
    const elapsed =
      startTimestampRef.current > 0
        ? Math.max(
            durationSecondsRef.current,
            Math.floor((Date.now() - startTimestampRef.current) / 1000)
          )
        : durationSecondsRef.current;

    const result: VoiceCallResult = {
      transcript: [...transcriptRef.current],
      durationSeconds: elapsed,
      crisisFlagged: crisisFlaggedRef.current,
    };

    cleanupResources();
    updateCallState('idle');
    return result;
  }, [cleanupResources, updateCallState]);

  const dismissCrisis = useCallback(() => {
    userEndedRef.current = true;
    setCrisisInfo({ triggered: false });
    updateCallState('idle');
  }, [updateCallState]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  }, []);

  return {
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
    clearError: () => setErrorMessage(null),
  };
}
