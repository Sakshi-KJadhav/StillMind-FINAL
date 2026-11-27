import { useEffect, useRef, type MutableRefObject } from 'react';
import type { CallState } from '../hooks/useVoiceCall';

interface BreathingOrbProps {
  callState: CallState;
  micVolumeRef: MutableRefObject<number>;
  aiVolumeRef: MutableRefObject<number>;
  isMuted: boolean;
}

export function BreathingOrb({
  callState,
  micVolumeRef,
  aiVolumeRef,
  isMuted,
}: BreathingOrbProps) {
  const haloRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);

  const isSpeaking = callState === 'speaking';
  const isListening = callState === 'listening';
  const isConnecting = callState === 'connecting';

  useEffect(() => {
    if (callState === 'idle' || callState === 'crisis') {
      if (haloRef.current) {
        haloRef.current.style.transform = 'scale(1.05)';
        haloRef.current.style.opacity = '0.22';
      }
      if (ringRef.current) {
        ringRef.current.style.transform = 'scale(1)';
      }
      if (coreRef.current) {
        coreRef.current.style.transform = 'scale(1)';
      }
      return;
    }

    let rafId = 0;
    let smoothed = 0;

    const tick = () => {
      const target =
        callState === 'speaking'
          ? aiVolumeRef.current
          : callState === 'listening' && !isMuted
            ? micVolumeRef.current
            : 0;

      smoothed += (target - smoothed) * 0.25;

      const activeScale =
        callState === 'speaking'
          ? 1 + smoothed * 0.24
          : callState === 'listening' && !isMuted
            ? 1 + smoothed * 0.26
            : 1;

      const haloScale =
        callState === 'speaking'
          ? 1.15 + smoothed * 0.38
          : callState === 'listening' && !isMuted
            ? 1.1 + smoothed * 0.42
            : 1.05;

      const haloOpacity =
        callState === 'speaking'
          ? 0.42 + smoothed * 0.35
          : callState === 'listening' && !isMuted
            ? 0.28 + smoothed * 0.4
            : 0.22;

      if (haloRef.current) {
        haloRef.current.style.transform = `scale(${haloScale})`;
        haloRef.current.style.opacity = String(haloOpacity);
      }
      if (ringRef.current) {
        ringRef.current.style.transform = `scale(${activeScale * 1.08})`;
      }
      if (coreRef.current) {
        coreRef.current.style.transform = `scale(${activeScale})`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [aiVolumeRef, callState, isMuted, micVolumeRef]);

  return (
    <div
      className="relative flex items-center justify-center w-72 h-72 sm:w-80 sm:h-80 select-none pointer-events-none"
      aria-hidden="true"
    >
      {/* Ambient backdrop glow */}
      <div
        ref={haloRef}
        className="absolute inset-0 rounded-full blur-3xl will-change-transform"
        style={{
          transform: 'scale(1.05)',
          opacity: 0.22,
          background: isSpeaking
            ? 'radial-gradient(circle, rgba(167,139,250,0.55) 0%, rgba(94,234,212,0.28) 55%, rgba(11,15,25,0) 75%)'
            : 'radial-gradient(circle, rgba(94,234,212,0.38) 0%, rgba(167,139,250,0.32) 55%, rgba(11,15,25,0) 75%)',
        }}
      />

      {/* Soft ripple rings when AI speaks */}
      {isSpeaking && (
        <>
          <div className="absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full border border-violet-500/40 dark:border-[#A78BFA]/35 animate-orb-ripple" />
          <div
            className="absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full border border-teal-600/35 dark:border-[#5EEAD4]/25 animate-orb-ripple"
            style={{ animationDelay: '1.2s' }}
          />
        </>
      )}

      {/* Outer voice-responsive aura ring */}
      <div
        ref={ringRef}
        className={`absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full border will-change-transform ${
          callState === 'idle' ? 'animate-orb-breathe' : ''
        } ${
          isConnecting
            ? 'border-violet-500/50 dark:border-[#A78BFA]/45 animate-pulse'
            : isSpeaking
              ? 'border-violet-500/50 dark:border-[#A78BFA]/45'
              : 'border-teal-600/45 dark:border-[#5EEAD4]/35'
        }`}
      />

      {/* Core luminous orb */}
      <div
        ref={coreRef}
        className={`relative w-40 h-40 sm:w-44 sm:h-44 rounded-full will-change-transform ${
          callState === 'idle' ? 'animate-orb-breathe' : ''
        }`}
        style={{
          background: isSpeaking
            ? 'radial-gradient(circle at 35% 32%, #DDD6FE 0%, #A78BFA 42%, #312E81 82%, #111827 100%)'
            : isListening
              ? 'radial-gradient(circle at 35% 32%, #99F6E4 0%, #5EEAD4 36%, #6D28D9 78%, #111827 100%)'
              : 'radial-gradient(circle at 35% 32%, #C4B5FD 0%, #7C3AED 45%, #1E293B 86%, #0F172A 100%)',
          boxShadow: isSpeaking
            ? '0 0 60px rgba(167, 139, 250, 0.42), inset 0 0 28px rgba(255, 255, 255, 0.22)'
            : isListening
              ? '0 0 56px rgba(94, 234, 212, 0.32), inset 0 0 24px rgba(255, 255, 255, 0.18)'
              : '0 0 42px rgba(167, 139, 250, 0.25), inset 0 0 20px rgba(255, 255, 255, 0.12)',
        }}
      >
        <div
          className="absolute inset-3 rounded-full opacity-40"
          style={{
            background:
              'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 60%)',
          }}
        />
      </div>
    </div>
  );
}
