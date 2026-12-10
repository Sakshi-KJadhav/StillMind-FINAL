import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';

const STRAND_DEFS = [
  { baseY: 0.25, amp: 56, freq: 2.35, phase: 0.4, colorDark: '#A78BFA', colorLight: '#6D28D9', width: 2.1 },
  { baseY: 0.35, amp: 68, freq: 1.85, phase: 1.7, colorDark: '#5EEAD4', colorLight: '#0F766E', width: 2.2 },
  { baseY: 0.45, amp: 64, freq: 2.75, phase: 3.1, colorDark: '#E2E8F0', colorLight: '#334155', width: 1.7 },
  { baseY: 0.55, amp: 70, freq: 2.15, phase: 4.3, colorDark: '#818CF8', colorLight: '#4338CA', width: 2.0 },
  { baseY: 0.65, amp: 58, freq: 2.55, phase: 5.4, colorDark: '#2DD4BF', colorLight: '#0D9488', width: 1.9 },
  { baseY: 0.75, amp: 50, freq: 2.05, phase: 0.9, colorDark: '#C4B5FD', colorLight: '#5B21B6', width: 1.8 },
];

type ClarityStage = 'crowded' | 'settling' | 'clarity';

const STAGE_META: Record<
  ClarityStage,
  { label: string; chaos: number; jitter: number; caption: string }
> = {
  crowded: {
    label: '1 · Crowded',
    chaos: 1,
    jitter: 1,
    caption: 'Overlapping loops, rapid spikes, mental clutter',
  },
  settling: {
    label: '2 · Settling',
    chaos: 0.44,
    jitter: 0.26,
    caption: 'Excess noise softens, loops begin to uncoil',
  },
  clarity: {
    label: '3 · Clarity',
    chaos: 0.02,
    jitter: 0,
    caption: 'Parallel, breathing pathways with open room',
  },
};

const NOISE_SPARKS = Array.from({ length: 18 }, (_, i) => ({
  seedX: (Math.sin(i * 19.3) * 0.5 + 0.5) * 0.7 + 0.15,
  seedY: (Math.cos(i * 11.7) * 0.5 + 0.5) * 0.52 + 0.24,
  speedX: (i % 2 === 0 ? 1 : -1) * (0.45 + (i % 5) * 0.18),
  speedY: (i % 3 === 0 ? 1 : -1) * (0.5 + (i % 4) * 0.15),
  radius: 1.8 + (i % 3) * 0.9,
}));

function easeOutExpoish(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
}

function buildThreadPath(
  width: number,
  height: number,
  strandIdx: number,
  chaos: number,
  jitter: number,
  time: number
): string {
  const s = STRAND_DEFS[strandIdx];
  const steps = 48;
  const targetY = s.baseY * height;
  let d = '';

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = u * width;
    const centerBell = Math.sin(u * Math.PI);

    // Low-to-mid tangled harmonic loops
    const knot =
      Math.sin(u * Math.PI * s.freq + s.phase + time * 1.1) *
        s.amp *
        centerBell +
      Math.cos(u * Math.PI * (s.freq * 1.75) - s.phase * 0.7 - time * 0.85) *
        (s.amp * 0.58) *
        centerBell;

    // High-frequency erratic spikes that fade rapidly during Stage 2 -> Stage 3
    const erraticSpike =
      Math.sin(u * Math.PI * 11.5 + time * 5.2 + strandIdx * 1.7) *
      14 *
      jitter *
      centerBell;

    // Calm breathing parallel ripple in Stage 3
    const calmBreath =
      Math.sin(u * Math.PI * 1.4 + time * 1.05 + strandIdx * 0.55) *
      4.5 *
      (1 - chaos);

    const pullToCenter = (height * 0.5 - targetY) * chaos * 0.78 * centerBell;
    const y = targetY + pullToCenter + knot * chaos + erraticSpike + calmBreath;

    d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }

  return d;
}

/**
 * Full-screen tactile "Untangling Thoughts" transition overlay triggered on primary CTA clicks.
 */
export function UntangleTransitionOverlay({
  active,
  caption,
}: {
  active: boolean;
  caption: string | null;
}) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const [rendered, setRendered] = useState(active);

  useEffect(() => {
    if (active) {
      setRendered(true);
    } else {
      const timer = window.setTimeout(() => setRendered(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [active]);

  useEffect(() => {
    if (!rendered) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const duration = reduced ? 160 : 580;
    let rafId = 0;

    const tick = (now: number) => {
      const rawT = Math.min(1, (now - start) / duration);
      const eased = easeOutExpoish(rawT);
      const chaos = 1 - eased;
      const time = now * 0.0022;

      for (let i = 0; i < STRAND_DEFS.length; i++) {
        const el = pathRefs.current[i];
        if (el) {
          el.setAttribute('d', buildThreadPath(900, 320, i, chaos, chaos * 0.65, time));
        }
      }

      if (rawT < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [rendered, active]);

  if (!rendered) return null;

  return (
    <div
      aria-live="polite"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-6 transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-auto ${
        active ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } bg-[#F7F9FC]/92 dark:bg-[#050507]/92 backdrop-blur-xl`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_45%,rgba(139,92,246,0.14),rgba(94,234,212,0.06)_42%,transparent_72%)] dark:bg-[radial-gradient(circle_at_50%_45%,rgba(167,139,250,0.16),rgba(45,212,191,0.07)_40%,transparent_70%)]"
      />

      <div className="relative w-full max-w-3xl flex flex-col items-center text-center space-y-5">
        <svg
          viewBox="0 0 900 320"
          className="w-full h-44 sm:h-56 overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <filter id="untangleGlow" x="-15%" y="-30%" width="130%" height="160%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {STRAND_DEFS.map((s, idx) => (
            <path
              key={idx}
              ref={(el) => {
                pathRefs.current[idx] = el;
              }}
              fill="none"
              stroke={isDark ? s.colorDark : s.colorLight}
              strokeWidth={s.width}
              strokeLinecap="round"
              strokeOpacity={idx === 2 ? 0.88 : 0.78}
              filter="url(#untangleGlow)"
            />
          ))}
        </svg>

        <p className="text-xs sm:text-sm font-medium tracking-wide text-slate-700 dark:text-slate-200 transition-opacity duration-300">
          {caption || 'Settling noise into quiet clarity'}
        </p>
      </div>
    </div>
  );
}

/**
 * Slide 1 Enhanced Motion Graphic: 3-Stage "How Thoughts Clear" Visualization
 * Stage 1 (Crowded) -> Stage 2 (Settling) -> Stage 3 (Quiet Clarity)
 */
export function UntanglingThreadsGraphic() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const sparkRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [stage, setStage] = useState<ClarityStage>('crowded');
  const [autoPlay, setAutoPlay] = useState(true);
  const [isHovered, setIsHovered] = useState(false);

  const effectiveStage: ClarityStage = isHovered ? 'clarity' : stage;
  const targetChaosRef = useRef(STAGE_META.crowded.chaos);
  const targetJitterRef = useRef(STAGE_META.crowded.jitter);
  targetChaosRef.current = STAGE_META[effectiveStage].chaos;
  targetJitterRef.current = STAGE_META[effectiveStage].jitter;

  // Cycle smoothly through all 3 stages unless user pins a stage or hovers
  useEffect(() => {
    if (!autoPlay || isHovered) return;
    const order: ClarityStage[] = ['crowded', 'settling', 'clarity'];
    const id = window.setInterval(() => {
      setStage((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, 2600);
    return () => window.clearInterval(id);
  }, [autoPlay, isHovered]);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let currentChaos = targetChaosRef.current;
    let currentJitter = targetJitterRef.current;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const time = now * 0.0014;

      const lerpFactor = reduced ? 1 : 1 - Math.exp(-dt * 3.8);
      currentChaos += (targetChaosRef.current - currentChaos) * lerpFactor;
      currentJitter += (targetJitterRef.current - currentJitter) * lerpFactor;

      for (let i = 0; i < STRAND_DEFS.length; i++) {
        const el = pathRefs.current[i];
        if (el) {
          el.setAttribute(
            'd',
            buildThreadPath(620, 300, i, currentChaos, currentJitter, time)
          );
        }
      }

      // Animate drifting mental-clutter spark nodes that dissolve as thoughts settle
      for (let s = 0; s < NOISE_SPARKS.length; s++) {
        const dot = sparkRefs.current[s];
        if (!dot) continue;
        const sp = NOISE_SPARKS[s];
        const cx =
          (sp.seedX + Math.sin(time * sp.speedX + s) * 0.09 * currentChaos) * 620;
        const cy =
          (sp.seedY + Math.cos(time * sp.speedY + s * 1.4) * 0.14 * currentChaos) * 300;
        dot.setAttribute('cx', cx.toFixed(1));
        dot.setAttribute('cy', cy.toFixed(1));
        dot.setAttribute('opacity', (currentChaos * 0.65).toFixed(3));
      }

      if (!reduced) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const stageInfo = STAGE_META[effectiveStage];

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="relative w-full h-full min-h-[320px] sm:min-h-[390px] flex flex-col justify-between p-5 sm:p-7 bg-slate-100/75 dark:bg-[#07080E]/92 overflow-hidden select-none"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_50%,rgba(139,92,246,0.12),transparent_68%)] dark:bg-[radial-gradient(circle_at_50%_50%,rgba(167,139,250,0.14),rgba(45,212,191,0.06)_48%,transparent_74%)]"
      />

      {/* Interactive 3-Stage Selector Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Thought clearing stages"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]"
        >
          {(['crowded', 'settling', 'clarity'] as ClarityStage[]).map((key) => {
            const active = effectiveStage === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setAutoPlay(false);
                  setStage(key);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-violet-700 text-white dark:bg-[#A78BFA] dark:text-[#050507]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {STAGE_META[key].label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setAutoPlay((v) => !v)}
          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white border border-slate-200/80 dark:border-white/[0.08] bg-white/60 dark:bg-white/[0.02] cursor-pointer whitespace-nowrap"
        >
          {autoPlay ? 'Auto cycle: On' : 'Resume cycle'}
        </button>
      </div>

      {/* Live 3-Stage Vector Motion Canvas */}
      <svg
        viewBox="0 0 620 300"
        className="relative z-10 w-full flex-1 my-2 overflow-visible"
        aria-label={stageInfo.caption}
      >
        <defs>
          <filter id="cardGlow1" x="-10%" y="-20%" width="120%" height="140%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Excess chaotic thought-spark particles that fade during Stage 2 -> Stage 3 */}
        {NOISE_SPARKS.map((sp, idx) => (
          <circle
            key={idx}
            ref={(el) => {
              sparkRefs.current[idx] = el;
            }}
            r={sp.radius}
            fill={idx % 2 === 0 ? (isDark ? '#A78BFA' : '#6D28D9') : isDark ? '#5EEAD4' : '#0F766E'}
            opacity={0}
          />
        ))}

        {/* Six primary thought strands transforming from knot to calm parallel lines */}
        {STRAND_DEFS.map((s, idx) => (
          <path
            key={idx}
            ref={(el) => {
              pathRefs.current[idx] = el;
            }}
            fill="none"
            stroke={isDark ? s.colorDark : s.colorLight}
            strokeWidth={s.width}
            strokeLinecap="round"
            strokeOpacity={0.86}
            filter="url(#cardGlow1)"
          />
        ))}
      </svg>

      {/* Bottom Stage Status Readout */}
      <div className="relative z-10 flex items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-300 border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
        <span>{stageInfo.caption}</span>
        <span className="text-teal-700 dark:text-[#5EEAD4] font-medium whitespace-nowrap">
          {isHovered ? 'Settled on hover' : 'Hover to calm'}
        </span>
      </div>
    </div>
  );
}

/**
 * Slide 2 Motion Graphic: Luminous Harmonic Voice & Breathing Space
 */
export function VoiceResonanceGraphic() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const waveRefs = useRef<(SVGPathElement | null)[]>([]);
  const [listeningBoost, setListeningBoost] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let ampMul = 1;
    let rafId = 0;
    let last = performance.now();

    const configs = [
      { freq: 2.2, speed: 1.4, phase: 0, amp: 24 },
      { freq: 3.1, speed: -1.1, phase: 1.4, amp: 18 },
      { freq: 1.7, speed: 0.9, phase: 2.8, amp: 28 },
    ];

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const targetMul = listeningBoost ? 1.45 : 1;
      ampMul += (targetMul - ampMul) * (1 - Math.exp(-dt * 5));
      const t = now * 0.0016;

      for (let w = 0; w < configs.length; w++) {
        const cfg = configs[w];
        const el = waveRefs.current[w];
        if (!el) continue;

        let d = '';
        const steps = 40;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * 620;
          const env = Math.pow(Math.sin(u * Math.PI), 1.35);
          const y =
            170 +
            Math.sin(u * Math.PI * cfg.freq + t * cfg.speed + cfg.phase) *
              cfg.amp *
              ampMul *
              env;
          d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        el.setAttribute('d', d);
      }

      if (!reduced) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [listeningBoost]);

  return (
    <div
      onMouseEnter={() => setListeningBoost(true)}
      onMouseLeave={() => setListeningBoost(false)}
      role="img"
      aria-label="Luminous harmonic voice wave motion graphic illustrating calm unhurried listening"
      className="relative w-full h-full min-h-[320px] sm:min-h-[390px] flex flex-col justify-between p-6 sm:p-8 bg-slate-100/75 dark:bg-[#07080E]/92 overflow-hidden select-none"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
      >
        <div className="w-44 h-44 sm:w-56 sm:h-56 rounded-full border border-teal-500/20 dark:border-[#5EEAD4]/20 animate-orb-breathe flex items-center justify-center">
          <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full border border-violet-500/25 dark:border-[#A78BFA]/25 bg-radial from-violet-400/15 via-teal-300/10 to-transparent dark:from-[#A78BFA]/18 dark:via-[#5EEAD4]/10 dark:to-transparent" />
        </div>
      </div>

      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <span>Natural voice cadence</span>
        <span>Unhurried pauses</span>
      </div>

      <svg
        viewBox="0 0 620 340"
        className="relative z-10 w-full flex-1 my-2 overflow-visible"
        aria-hidden="true"
      >
        <path
          ref={(el) => {
            waveRefs.current[0] = el;
          }}
          fill="none"
          stroke={isDark ? '#5EEAD4' : '#0F766E'}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeOpacity={0.9}
        />
        <path
          ref={(el) => {
            waveRefs.current[1] = el;
          }}
          fill="none"
          stroke={isDark ? '#A78BFA' : '#6D28D9'}
          strokeWidth={2}
          strokeLinecap="round"
          strokeOpacity={0.82}
        />
        <path
          ref={(el) => {
            waveRefs.current[2] = el;
          }}
          fill="none"
          stroke={isDark ? '#E2E8F0' : '#475569'}
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeOpacity={0.48}
        />
      </svg>

      <div className="relative z-10 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
        <span>Regional languages</span>
        <span>Live bidirectional voice</span>
      </div>
    </div>
  );
}

/**
 * Slide 3 Motion Graphic: Distilling Scattered Thoughts into 3 Clear Takeaways
 */
export function ClarityVaultGraphic() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [focusedTakeaway, setFocusedTakeaway] = useState(0);

  const takeaways = [
    { label: '01.', text: 'What felt heavy tonight' },
    { label: '02.', text: 'The pattern beneath it' },
    { label: '03.', text: 'One calm next step' },
  ];

  return (
    <div
      role="img"
      aria-label="Motion graphic showing reflections organized into three structured takeaways"
      className="relative w-full h-full min-h-[320px] sm:min-h-[390px] flex flex-col justify-between p-6 sm:p-8 bg-slate-100/75 dark:bg-[#07080E]/92 overflow-hidden select-none"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_70%_35%,rgba(94,234,212,0.12),transparent_62%)] dark:bg-[radial-gradient(circle_at_70%_35%,rgba(94,234,212,0.12),rgba(167,139,250,0.06)_45%,transparent_72%)]"
      />

      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <span>Structured reflection vault</span>
        <span>3 distilled takeaways</span>
      </div>

      <div className="relative z-10 my-auto py-4 space-y-3">
        {takeaways.map((item, idx) => {
          const active = focusedTakeaway === idx;
          return (
            <button
              key={item.label}
              type="button"
              onMouseEnter={() => setFocusedTakeaway(idx)}
              onClick={() => setFocusedTakeaway(idx)}
              className={`w-full text-left rounded-xl border px-4 py-3.5 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer flex items-center justify-between gap-4 ${
                active
                  ? 'border-violet-500/40 dark:border-[#A78BFA]/40 bg-white/95 dark:bg-white/[0.06] translate-x-1'
                  : 'border-slate-200/80 dark:border-white/[0.08] bg-white/60 dark:bg-white/[0.025] hover:bg-white/85 dark:hover:bg-white/[0.045]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-xs font-semibold tabular-nums text-violet-700 dark:text-[#A78BFA]">
                  {item.label}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                  {item.text}
                </span>
              </div>
              <span
                aria-hidden="true"
                className="h-1.5 rounded-full transition-all duration-500"
                style={{
                  width: active ? '56px' : '28px',
                  background: isDark
                    ? 'linear-gradient(90deg, #A78BFA, #5EEAD4)'
                    : 'linear-gradient(90deg, #6D28D9, #0F766E)',
                }}
              />
            </button>
          );
        })}
      </div>

      <div className="relative z-10 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
        <span>Private mood snapshot</span>
        <span>Ready for therapist continuity</span>
      </div>
    </div>
  );
}
