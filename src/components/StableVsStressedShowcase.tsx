import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface StableVsStressedShowcaseProps {
  onTryVoice: () => void;
  onBrowseTherapists: () => void;
}

interface MiniNode {
  // Stable coherent dual-hemisphere coordinate (-1..1)
  sx: number;
  sy: number;
  // Stressed scattered restless offset
  cx: number;
  cy: number;
  hemi: -1 | 1;
  phase: number;
  speed: number;
  energy: number;
}

interface MiniEdge {
  a: number;
  b: number;
  chaoticOnly: boolean;
}

interface MiniPulse {
  edgeIdx: number;
  fromA: boolean;
  progress: number;
  speed: number;
}

function createMiniBrain(): { nodes: MiniNode[]; edges: MiniEdge[] } {
  const nodes: MiniNode[] = [];
  const countPerHemi = 20;

  for (const hemi of [-1, 1] as const) {
    for (let i = 0; i < countPerHemi; i++) {
      const angle = (i / countPerHemi) * Math.PI * 2;
      const ring = 0.28 + (i % 3) * 0.24;
      const sx = hemi * (0.14 + Math.abs(Math.cos(angle)) * ring * 0.62);
      const sy = Math.sin(angle) * ring * 0.72;

      const jitterAngle = angle * 1.9 + i * 0.7;
      const cx = sx + Math.cos(jitterAngle) * 0.24;
      const cy = sy + Math.sin(jitterAngle) * 0.26;

      nodes.push({
        sx,
        sy,
        cx,
        cy,
        hemi,
        phase: i * 0.55 + (hemi === 1 ? 1.2 : 0),
        speed: 1.4 + (i % 5) * 0.45,
        energy: 0,
      });
    }
  }

  const edges: MiniEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (a: number, b: number, chaoticOnly: boolean) => {
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    const key = `${min}:${max}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ a: min, b: max, chaoticOnly });
  };

  for (let i = 0; i < nodes.length; i++) {
    const ni = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const nj = nodes[j];
      const dx = ni.sx - nj.sx;
      const dy = ni.sy - nj.sy;
      const dist = Math.hypot(dx, dy);

      if (ni.hemi === nj.hemi && dist < 0.28) {
        addEdge(i, j, false);
      } else if (ni.hemi !== nj.hemi && dist < 0.34) {
        addEdge(i, j, false);
      } else if (dist > 0.42 && dist < 0.56 && (i + j) % 7 === 0) {
        addEdge(i, j, true);
      }
    }
  }

  return { nodes, edges };
}

export function StableVsStressedShowcase({
  onTryVoice,
  onBrowseTherapists,
}: StableVsStressedShowcaseProps) {
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // balance: 0 = Stressed Mind, 1 = Stable Mind
  const [balance, setBalance] = useState(0.15);
  const [autoCycle, setAutoCycle] = useState(true);

  const targetBalanceRef = useRef(balance);
  targetBalanceRef.current = balance;

  const neuralCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Smooth automatic gentle oscillation between Stressed <-> Stable unless user takes control
  useEffect(() => {
    if (!autoCycle) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - start) * 0.00055;
      // Smooth hold-like cosine wave moving deliberately between ~0.04 and ~0.96
      const next = 0.5 - 0.48 * Math.cos(elapsed);
      setBalance(next);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoCycle]);

  // Real-time synchronized Neural Network + Signal Wave renderer
  useEffect(() => {
    const neuralCanvas = neuralCanvasRef.current;
    const waveCanvas = waveCanvasRef.current;
    if (!neuralCanvas || !waveCanvas) return;

    const nCtx = neuralCanvas.getContext('2d');
    const wCtx = waveCanvas.getContext('2d');
    if (!nCtx || !wCtx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { nodes, edges } = createMiniBrain();
    const pulses: MiniPulse[] = [];

    let nW = 480;
    let nH = 300;
    let wW = 480;
    let wH = 300;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nRect = neuralCanvas.getBoundingClientRect();
      const wRect = waveCanvas.getBoundingClientRect();

      if (nRect.width > 0 && nRect.height > 0) {
        nW = nRect.width;
        nH = nRect.height;
        neuralCanvas.width = Math.floor(nW * dpr);
        neuralCanvas.height = Math.floor(nH * dpr);
        nCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      if (wRect.width > 0 && wRect.height > 0) {
        wW = wRect.width;
        wH = wRect.height;
        waveCanvas.width = Math.floor(wW * dpr);
        waveCanvas.height = Math.floor(wH * dpr);
        wCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(neuralCanvas);
    ro.observe(waveCanvas);

    let smoothBalance = targetBalanceRef.current;
    let lastTime = performance.now();
    let pulseClock = 0;
    let rafId = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now * 0.001;
      const isDark = themeRef.current === 'dark';

      const lerpRate = reduced ? 1 : 1 - Math.exp(-dt * 5.5);
      smoothBalance += (targetBalanceRef.current - smoothBalance) * lerpRate;
      const stability = smoothBalance; // 0 = stressed, 1 = stable
      const stress = 1 - stability;

      // ---- 1. NEURAL NETWORK PANEL ----
      nCtx.clearRect(0, 0, nW, nH);

      const nAura = nCtx.createRadialGradient(
        nW * 0.5,
        nH * 0.5,
        0,
        nW * 0.5,
        nH * 0.5,
        Math.min(nW, nH) * 0.62
      );
      if (isDark) {
        nAura.addColorStop(
          0,
          `rgba(${Math.round(215 * stress + 94 * stability)}, ${Math.round(
            115 * stress + 225 * stability
          )}, ${Math.round(180 * stress + 212 * stability)}, 0.14)`
        );
        nAura.addColorStop(1, 'rgba(5, 5, 7, 0)');
      } else {
        nAura.addColorStop(
          0,
          `rgba(${Math.round(190 * stress + 15 * stability)}, ${Math.round(
            60 * stress + 118 * stability
          )}, ${Math.round(130 * stress + 110 * stability)}, 0.1)`
        );
        nAura.addColorStop(1, 'rgba(247, 249, 252, 0)');
      }
      nCtx.fillStyle = nAura;
      nCtx.fillRect(0, 0, nW, nH);

      // Spawn neural firing pulses (erratic/rapid in Stressed, steady/calm in Stable)
      if (!reduced) {
        pulseClock += dt;
        const spawnEvery = 0.065 + stability * 0.24;
        if (pulseClock >= spawnEvery && pulses.length < 48) {
          pulseClock = 0;
          const eligible = edges.filter((e) => !e.chaoticOnly || stress > 0.28);
          if (eligible.length > 0) {
            const pick = eligible[Math.floor(Math.random() * eligible.length)];
            const edgeIdx = edges.indexOf(pick);
            pulses.push({
              edgeIdx,
              fromA: Math.random() > 0.5,
              progress: 0,
              speed: 0.9 + stress * 1.9,
            });
          }
        }
      }

      const scaleX = nW * 0.43;
      const scaleY = nH * 0.42;
      const centerX = nW * 0.5;
      const centerY = nH * 0.5;

      const posX = new Float32Array(nodes.length);
      const posY = new Float32Array(nodes.length);

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.energy = Math.max(0, n.energy - dt * (1.2 + stress * 1.4));

        const jitterX =
          Math.sin(t * 7.2 * n.speed + n.phase) * 0.042 * stress +
          Math.sin(t * 1.1 + n.phase) * 0.012 * stability;
        const jitterY =
          Math.cos(t * 6.4 * n.speed + n.phase * 1.3) * 0.045 * stress +
          Math.cos(t * 1.1 + n.phase) * 0.012 * stability;

        const nx = n.sx * stability + n.cx * stress + jitterX;
        const ny = n.sy * stability + n.cy * stress + jitterY;

        posX[i] = centerX + nx * scaleX;
        posY[i] = centerY + ny * scaleY;
      }

      // Draw edges
      nCtx.lineWidth = 1;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const edgeFade = e.chaoticOnly ? Math.max(0, stress * 1.15 - 0.15) : 1;
        if (edgeFade <= 0.02) continue;

        const exc = Math.max(nodes[e.a].energy, nodes[e.b].energy);
        const baseAlpha = (0.16 + stability * 0.1 + exc * 0.42) * edgeFade;
        nCtx.globalAlpha = Math.min(0.85, baseAlpha);

        if (isDark) {
          nCtx.strokeStyle = e.chaoticOnly
            ? 'rgba(244, 114, 182, 0.85)'
            : stability > 0.5
              ? 'rgba(94, 234, 212, 0.8)'
              : 'rgba(167, 139, 250, 0.78)';
        } else {
          nCtx.strokeStyle = e.chaoticOnly
            ? 'rgba(190, 24, 93, 0.7)'
            : stability > 0.5
              ? 'rgba(15, 118, 110, 0.75)'
              : 'rgba(109, 40, 217, 0.7)';
        }

        nCtx.beginPath();
        nCtx.moveTo(posX[e.a], posY[e.a]);
        nCtx.lineTo(posX[e.b], posY[e.b]);
        nCtx.stroke();
      }

      // Draw moving synaptic pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.progress += dt * p.speed;
        const e = edges[p.edgeIdx];
        if (!e || p.progress >= 1) {
          if (e) {
            const dest = p.fromA ? e.b : e.a;
            nodes[dest].energy = 1;
          }
          pulses.splice(i, 1);
          continue;
        }

        const ax = posX[p.fromA ? e.a : e.b];
        const ay = posY[p.fromA ? e.a : e.b];
        const bx = posX[p.fromA ? e.b : e.a];
        const by = posY[p.fromA ? e.b : e.a];
        const px = ax + (bx - ax) * p.progress;
        const py = ay + (by - ay) * p.progress;

        nCtx.globalAlpha = 0.92;
        nCtx.fillStyle =
          stress > 0.55
            ? isDark
              ? '#F472B6'
              : '#BE185D'
            : isDark
              ? '#5EEAD4'
              : '#0F766E';
        nCtx.beginPath();
        nCtx.arc(px, py, 2.4 + stress * 0.8, 0, Math.PI * 2);
        nCtx.fill();
      }

      // Draw neurons
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const r = 2.4 + n.energy * 2.2;
        nCtx.globalAlpha = Math.min(1, 0.52 + n.energy * 0.48);
        nCtx.fillStyle =
          n.energy > 0.45
            ? isDark
              ? '#FFFFFF'
              : '#0F172A'
            : stability > 0.5
              ? isDark
                ? '#5EEAD4'
                : '#0F766E'
              : isDark
                ? '#C084FC'
                : '#7E22CE';
        nCtx.beginPath();
        nCtx.arc(posX[i], posY[i], r, 0, Math.PI * 2);
        nCtx.fill();
      }
      nCtx.globalAlpha = 1;

      // ---- 2. LIVE SIGNAL / WAVE GRAPH PANEL ----
      wCtx.clearRect(0, 0, wW, wH);

      // Subtle calibration gridlines
      wCtx.lineWidth = 1;
      wCtx.strokeStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
      const rows = 4;
      for (let r = 1; r < rows; r++) {
        const gy = (wH / rows) * r;
        wCtx.beginPath();
        wCtx.moveTo(0, gy);
        wCtx.lineTo(wW, gy);
        wCtx.stroke();
      }

      const midY = wH * 0.5;
      const samples = 140;

      // Draw secondary subtle reference wave
      wCtx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const x = u * wW;
        const env = Math.sin(u * Math.PI);

        const calmWave =
          Math.sin(u * Math.PI * 3.2 - t * 1.45) * (wH * 0.14) * env;
        const stressSpike =
          (Math.sin(u * 42 + t * 11) * 0.5 +
            Math.cos(u * 71 - t * 16) * 0.35 +
            Math.sin(u * 105 + t * 23) * 0.25) *
          (wH * 0.24) *
          env;

        const y = midY + calmWave * (0.4 + stability * 0.6) + stressSpike * stress;
        if (i === 0) wCtx.moveTo(x, y);
        else wCtx.lineTo(x, y);
      }
      wCtx.lineWidth = 1.4;
      wCtx.strokeStyle = isDark
        ? `rgba(167, 139, 250, ${0.28 + stress * 0.28})`
        : `rgba(109, 40, 217, ${0.25 + stress * 0.25})`;
      wCtx.stroke();

      // Draw primary live waveform
      wCtx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const x = u * wW;
        const env = Math.pow(Math.sin(u * Math.PI), 0.75);

        const stableSine =
          Math.sin(u * Math.PI * 2.6 - t * 1.8) * (wH * 0.22) * env +
          Math.sin(u * Math.PI * 5.2 - t * 1.1) * (wH * 0.05) * env;

        const jaggedNoise =
          (Math.sin(u * 36 - t * 13.5) * 0.45 +
            Math.sin(u * 63 + t * 19.2) * 0.35 +
            Math.cos(u * 97 - t * 27.4) * 0.26) *
          (wH * 0.34) *
          env;

        const y = midY + stableSine * stability + jaggedNoise * stress;
        if (i === 0) wCtx.moveTo(x, y);
        else wCtx.lineTo(x, y);
      }

      const grad = wCtx.createLinearGradient(0, 0, wW, 0);
      if (stress > 0.55) {
        grad.addColorStop(0, isDark ? '#A78BFA' : '#6D28D9');
        grad.addColorStop(0.5, isDark ? '#F472B6' : '#BE185D');
        grad.addColorStop(1, isDark ? '#A78BFA' : '#6D28D9');
      } else {
        grad.addColorStop(0, isDark ? '#A78BFA' : '#6D28D9');
        grad.addColorStop(0.5, isDark ? '#5EEAD4' : '#0F766E');
        grad.addColorStop(1, isDark ? '#A78BFA' : '#6D28D9');
      }
      wCtx.lineWidth = 2.4;
      wCtx.strokeStyle = grad;
      wCtx.stroke();

      if (!reduced) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const isStable = balance >= 0.5;
  const calmPercent = Math.round(balance * 100);
  const noisePercent = 100 - calmPercent;

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/74 backdrop-blur-xl overflow-hidden shadow-xs dark:shadow-none">
      {/* Interactive Mode Switcher & Continuous Slider Bar */}
      <div className="px-5 py-4 sm:px-7 sm:py-5 border-b border-slate-200/80 dark:border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Select mind state"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => {
                setAutoCycle(false);
                setBalance(0.05);
              }}
              className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                !isStable
                  ? 'bg-rose-600 text-white dark:bg-rose-400 dark:text-[#050507]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Stressed Mind
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoCycle(false);
                setBalance(0.95);
              }}
              className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isStable
                  ? 'bg-teal-700 text-white dark:bg-[#5EEAD4] dark:text-[#050507]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Stable Mind
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAutoCycle((prev) => !prev)}
            className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.02] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {autoCycle ? 'Live cycle: On' : 'Resume live cycle'}
          </button>
        </div>

        <div className="flex items-center gap-3 w-full lg:w-72">
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 whitespace-nowrap">
            Stressed
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={calmPercent}
            aria-label="Shift between Stressed and Stable mind states"
            onChange={(e) => {
              setAutoCycle(false);
              setBalance(Number(e.target.value) / 100);
            }}
            className="w-full accent-violet-700 dark:accent-[#5EEAD4] cursor-pointer"
          />
          <span className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4] whitespace-nowrap">
            Stable
          </span>
        </div>
      </div>

      {/* Side-by-Side Animated Neural Network + Live Signal Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Live Neural Network Motion */}
        <div className="lg:col-span-6 p-5 sm:p-7 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/[0.08] flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                Neural Pathway State
              </p>
              <h3 className="text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                {isStable
                  ? 'Synchronized, unhurried pathways'
                  : 'Scattered spikes & tangled cross-links'}
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
              {isStable ? `${calmPercent}% coherent` : `${noisePercent}% tense`}
            </span>
          </div>

          <div className="relative h-60 sm:h-68 rounded-xl border border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#06070B]/90 overflow-hidden">
            <canvas
              ref={neuralCanvasRef}
              aria-label="Animated neural network comparing stressed overlapping spikes and stable synchronized pathways"
              className="w-full h-full block"
            />
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isStable
              ? 'Pulses move steadily across aligned left and right circuits with low ambient interference.'
              : 'Restless cross-circuit bursts trigger overlapping feedback loops that feed overthinking.'}
          </p>
        </div>

        {/* Right: Live Signal / Wave Graph */}
        <div className="lg:col-span-6 p-5 sm:p-7 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-violet-700 dark:text-[#A78BFA]">
                Live Signal Cadence
              </p>
              <h3 className="text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                {isStable
                  ? 'Smooth, rhythmic breathing waveform'
                  : 'High-frequency jagged oscillation'}
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
              {isStable ? 'Steady cadence' : 'Elevated jitter'}
            </span>
          </div>

          <div className="relative h-60 sm:h-68 rounded-xl border border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#06070B]/90 overflow-hidden">
            <canvas
              ref={waveCanvasRef}
              aria-label="Live animated waveform graph shifting from high-frequency jagged stress to smooth rhythmic stability"
              className="w-full h-full block"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isStable
                ? 'StillMind helps settle erratic loops into clear direction.'
                : 'Slide toward Stable or speak aloud to settle the signal.'}
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onTryVoice}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Try Live Voice Call</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onBrowseTherapists}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Browse Therapists</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
