import { useEffect, useRef, type RefObject } from 'react';
import { useTheme } from '../context/ThemeContext';

interface NeuralNetworkCanvasProps {
  stageRef: RefObject<HTMLElement | null>;
  overlayRef?: RefObject<HTMLDivElement | null>;
  scrollCueRef?: RefObject<HTMLDivElement | null>;
  calmMode?: boolean;
  pulseTrigger?: number;
  resetTrigger?: number;
}

interface NeuronNode {
  bx: number;
  by: number;
  bz: number;
  sx: number;
  sy: number;
  sz: number;
  hemisphere: -1 | 0 | 1;
  radius: number;
  phase: number;
  energy: number;
  paletteIndex: number;
  neighbors: Array<{ nodeIdx: number; edgeIdx: number }>;
  screenX: number;
  screenY: number;
  screenScale: number;
  visible: boolean;
}

interface SynapseEdge {
  a: number;
  b: number;
  isBridge: boolean;
  baseAlpha: number;
}

interface ActivePulse {
  edgeIdx: number;
  fromA: boolean;
  progress: number;
  speed: number;
  strength: number;
  generation: number;
  cascadeId: number;
}

const DARK_NODE_PALETTES = [
  '167, 139, 250', // Astral Violet
  '94, 234, 212',  // Calm Teal
  '199, 210, 254', // Soft Starlight Indigo
  '255, 255, 255', // Crisp Synaptic White
];

const LIGHT_NODE_PALETTES = [
  '109, 40, 217',  // Deep Violet
  '15, 118, 110',  // Deep Teal
  '67, 56, 202',   // Rich Indigo
  '30, 41, 59',    // Slate Ink
];

function createBrainTopology(): { nodes: NeuronNode[]; edges: SynapseEdge[] } {
  const nodes: NeuronNode[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  // Generate 240 cortical hemisphere nodes + 24 corpus callosum bridge nodes = 264 nodes
  const hemisphereTotal = 120;
  for (const hemi of [-1, 1] as const) {
    for (let i = 0; i < hemisphereTotal; i++) {
      const t = (i + 0.5) / hemisphereTotal;
      const yUnit = 1 - 2 * t;
      const ring = Math.sqrt(Math.max(0, 1 - yUnit * yUnit));
      const theta = goldenAngle * i + (hemi === 1 ? 0.45 : -0.45) + (Math.random() - 0.5) * 0.25;

      // Radial depth: mix cortical shell & sub-cortical interior
      const isShell = i % 3 !== 0;
      const shellDepth = isShell ? 0.78 + Math.random() * 0.22 : 0.36 + Math.random() * 0.38;

      // Sculpt an organic dual-hemisphere brain silhouette:
      // wider mid-posterior, gently tapered frontal pole, slightly flattened ventral base
      const rawX = Math.abs(Math.cos(theta) * ring) * shellDepth;
      const rawY = yUnit * shellDepth;
      const rawZ = Math.sin(theta) * ring * shellDepth;

      // Organic cortical folds (gyri ripples)
      const fold =
        1 +
        0.065 * Math.sin(rawY * 8.5 + rawZ * 6.2) +
        0.045 * Math.cos(rawX * 9.0 - rawZ * 5.0);

      // Asymmetric brain proportions: slightly elongated front-to-back (Z)
      const taperZ = rawZ > 0 ? 1 - rawZ * 0.14 : 1 + Math.abs(rawZ) * 0.04;
      const ventralFlatten = rawY > 0.12 ? 0.72 : 1.04;

      const bx = hemi * (0.028 + rawX * 0.195 * taperZ) * fold;
      const by = (rawY * 0.175 * ventralFlatten - 0.015) * fold;
      const bz = rawZ * 0.265 * fold;

      // Outward 3D scatter / unfold vectors for scroll-driven expansion
      const scatterScale = 0.85 + Math.pow(Math.random(), 0.75) * 1.9;
      const sx = bx * 4.4 + hemi * 0.24 * scatterScale + (Math.random() - 0.5) * 0.35;
      const sy = by * 4.0 + (Math.random() - 0.5) * 0.55 * scatterScale;
      const sz = bz * 3.8 - 0.25 * Math.random();

      nodes.push({
        bx,
        by,
        bz,
        sx,
        sy,
        sz,
        hemisphere: hemi,
        radius: isShell ? 2.1 + Math.random() * 1.6 : 1.6 + Math.random() * 1.1,
        phase: Math.random() * Math.PI * 2,
        energy: 0,
        paletteIndex: (i + (hemi === 1 ? 1 : 0)) % DARK_NODE_PALETTES.length,
        neighbors: [],
        screenX: 0,
        screenY: 0,
        screenScale: 1,
        visible: false,
      });
    }
  }

  // 24 central neural bridge / brainstem-callosum nodes connecting hemispheres
  for (let i = 0; i < 24; i++) {
    const u = i / 23;
    const angle = (u - 0.5) * Math.PI * 0.85;
    const isStem = i >= 18;
    const bx = (Math.random() - 0.5) * 0.05;
    const by = isStem
      ? 0.07 + (i - 18) * 0.025
      : -0.025 + Math.cos(angle) * 0.035 + (Math.random() - 0.5) * 0.025;
    const bz = isStem
      ? -0.03 + (Math.random() - 0.5) * 0.03
      : Math.sin(angle) * 0.15;

    nodes.push({
      bx,
      by,
      bz,
      sx: bx * 3.5 + (Math.random() - 0.5) * 0.45,
      sy: by * 3.5 + (Math.random() - 0.5) * 0.45,
      sz: bz * 3.2,
      hemisphere: 0,
      radius: 1.9 + Math.random() * 1.3,
      phase: Math.random() * Math.PI * 2,
      energy: 0,
      paletteIndex: i % 2,
      neighbors: [],
      screenX: 0,
      screenY: 0,
      screenScale: 1,
      visible: false,
    });
  }

  // Build organic synaptic connections between nearby nodes
  const edges: SynapseEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (a: number, b: number, isBridge: boolean, baseAlpha: number) => {
    if (a === b) return;
    const min = a < b ? a : b;
    const max = a < b ? b : a;
    const key = `${min}:${max}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);

    const edgeIdx = edges.length;
    edges.push({ a: min, b: max, isBridge, baseAlpha });
    nodes[min].neighbors.push({ nodeIdx: max, edgeIdx });
    nodes[max].neighbors.push({ nodeIdx: min, edgeIdx });
  };

  for (let i = 0; i < nodes.length; i++) {
    const ni = nodes[i];
    const candidates: Array<{ idx: number; distSq: number }> = [];

    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const nj = nodes[j];
      // Prevent raw cross-hemisphere cuts unless via central bridge (0)
      if (ni.hemisphere !== 0 && nj.hemisphere !== 0 && ni.hemisphere !== nj.hemisphere) {
        continue;
      }
      const dx = ni.bx - nj.bx;
      const dy = ni.by - nj.by;
      const dz = ni.bz - nj.bz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 0.0145) {
        candidates.push({ idx: j, distSq });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);
    const maxLinks = ni.hemisphere === 0 ? 4 : 3;
    for (let k = 0; k < Math.min(maxLinks, candidates.length); k++) {
      const target = candidates[k];
      const isBridge = ni.hemisphere === 0 || nodes[target.idx].hemisphere === 0;
      addEdge(i, target.idx, isBridge, isBridge ? 0.34 : 0.26);
    }
  }

  return { nodes, edges };
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('button, a, input, textarea, select, [role="button"], [data-no-orbit]')
  );
}

export function NeuralNetworkCanvas({
  stageRef,
  overlayRef,
  scrollCueRef,
  calmMode = false,
  pulseTrigger = 0,
  resetTrigger = 0,
}: NeuralNetworkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const calmModeRef = useRef(calmMode);
  calmModeRef.current = calmMode;

  const firePulseRef = useRef<((nodeIdx?: number) => void) | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (pulseTrigger > 0 && firePulseRef.current) {
      firePulseRef.current();
    }
  }, [pulseTrigger]);

  useEffect(() => {
    if (resetTrigger > 0 && resetViewRef.current) {
      resetViewRef.current();
    }
  }, [resetTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    const { nodes, edges } = createBrainTopology();
    const pulses: ActivePulse[] = [];
    const visitedCascades = new Map<number, Set<number>>();
    let cascadeSeq = 1;

    // Pre-rendered glow sprites for ultra-fast 60fps draws
    const spriteCache = new Map<string, HTMLCanvasElement>();
    function getGlowSprite(hueRGB: string, isDark: boolean): HTMLCanvasElement {
      const key = `${isDark ? 'd' : 'l'}:${hueRGB}`;
      const cached = spriteCache.get(key);
      if (cached) return cached;

      const size = 64;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      if (octx) {
        const c = size / 2;
        const grad = octx.createRadialGradient(c, c, 0, c, c, c);
        if (isDark) {
          grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
          grad.addColorStop(0.22, `rgba(${hueRGB}, 0.92)`);
          grad.addColorStop(0.5, `rgba(${hueRGB}, 0.25)`);
          grad.addColorStop(1, `rgba(${hueRGB}, 0)`);
        } else {
          grad.addColorStop(0, `rgba(${hueRGB}, 0.96)`);
          grad.addColorStop(0.26, `rgba(${hueRGB}, 0.65)`);
          grad.addColorStop(0.55, `rgba(${hueRGB}, 0.16)`);
          grad.addColorStop(1, `rgba(${hueRGB}, 0)`);
        }
        octx.fillStyle = grad;
        octx.fillRect(0, 0, size, size);
      }
      spriteCache.set(key, off);
      return off;
    }

    function spawnPulseFromNode(seedIdx?: number) {
      const cascadeId = ++cascadeSeq;
      const visited = new Set<number>();
      visitedCascades.set(cascadeId, visited);
      if (visitedCascades.size > 24) {
        const oldestKey = visitedCascades.keys().next().value;
        if (oldestKey !== undefined) visitedCascades.delete(oldestKey);
      }

      const seeds =
        seedIdx !== undefined
          ? [seedIdx]
          : [
              Math.floor(Math.random() * 120),
              120 + Math.floor(Math.random() * 120),
              240 + Math.floor(Math.random() * 24),
            ];

      for (const idx of seeds) {
        const node = nodes[idx];
        if (!node) continue;
        node.energy = 1;
        visited.add(idx);
        for (const nb of node.neighbors) {
          if (pulses.length > 260) break;
          const edge = edges[nb.edgeIdx];
          pulses.push({
            edgeIdx: nb.edgeIdx,
            fromA: edge.a === idx,
            progress: 0,
            speed: calmModeRef.current ? 0.95 : 1.55,
            strength: 1,
            generation: 0,
            cascadeId,
          });
        }
      }
    }

    firePulseRef.current = spawnPulseFromNode;

    // Seed initial quiet atmospheric pulse
    spawnPulseFromNode(248);

    let width = 0;
    let height = 0;
    let dpr = 1;
    let minDim = 800;

    function resize() {
      if (!canvas || !ctx) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      minDim = Math.min(width, height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize, { passive: true });

    let targetScroll = 0;
    let currentScroll = 0;
    let targetMouseX = 0;
    let targetMouseY = 0;
    let currentMouseX = 0;
    let currentMouseY = 0;

    // Playable 3D Orbit State (drag to rotate, scroll/lerp smoothly)
    let spinAngle = 0.42;
    let targetOrbitYaw = 0;
    let currentOrbitYaw = 0;
    let targetOrbitPitch = 0.16;
    let currentOrbitPitch = 0.16;
    let targetZoomBoost = 0;
    let currentZoomBoost = 0;

    let hoveredNodeIdx = -1;
    let dragging = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let lastDragX = 0;
    let lastDragY = 0;

    resetViewRef.current = () => {
      targetOrbitYaw = 0;
      targetOrbitPitch = 0.16;
      targetZoomBoost = 0;
      spinAngle = 0.42;
      spawnPulseFromNode(246);
    };

    function updateScrollTarget() {
      const stageEl = stageRef.current;
      const stageHeight = stageEl ? stageEl.offsetHeight : window.innerHeight * 1.68;
      const maxScroll = Math.max(1, stageHeight - window.innerHeight * 0.65);
      targetScroll = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    }

    updateScrollTarget();
    window.addEventListener('scroll', updateScrollTarget, { passive: true });

    function findClosestNode(px: number, py: number, maxDist: number): number {
      let bestIdx = -1;
      let bestDistSq = maxDist * maxDist;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.visible) continue;
        const dx = n.screenX - px;
        const dy = n.screenY - py;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    function isInsideHeroStage(y: number): boolean {
      const stageEl = stageRef.current;
      if (!stageEl) return y < window.innerHeight;
      const rect = stageEl.getBoundingClientRect();
      return rect.bottom > 80 && rect.top < window.innerHeight;
    }

    function handlePointerDown(e: PointerEvent) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (isInteractiveElement(e.target)) return;
      if (!isInsideHeroStage(e.clientY)) return;

      dragging = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
    }

    function handlePointerMove(e: PointerEvent) {
      targetMouseX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      targetMouseY = (e.clientY / Math.max(1, height) - 0.5) * 2;

      if (dragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;

        if (
          Math.abs(e.clientX - dragStartX) > 4 ||
          Math.abs(e.clientY - dragStartY) > 4
        ) {
          dragMoved = true;
        }

        targetOrbitYaw += dx * 0.0075;
        targetOrbitPitch = Math.max(
          -0.95,
          Math.min(0.95, targetOrbitPitch + dy * 0.0065)
        );
        return;
      }

      if (!isInteractiveElement(e.target) && isInsideHeroStage(e.clientY)) {
        hoveredNodeIdx = findClosestNode(e.clientX, e.clientY, 26);
        const stageEl = stageRef.current;
        if (stageEl) {
          stageEl.style.cursor = hoveredNodeIdx >= 0 ? 'pointer' : 'grab';
        }
      } else {
        hoveredNodeIdx = -1;
        const stageEl = stageRef.current;
        if (stageEl) stageEl.style.cursor = '';
      }
    }

    function handlePointerUp(e: PointerEvent) {
      if (!dragging) return;
      dragging = false;
      if (!dragMoved && !isInteractiveElement(e.target)) {
        const clicked = findClosestNode(e.clientX, e.clientY, 54);
        if (clicked >= 0) {
          spawnPulseFromNode(clicked);
        } else {
          spawnPulseFromNode();
        }
      }
    }

    function handleWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!isInsideHeroStage(e.clientY)) return;
      e.preventDefault();
      targetZoomBoost = Math.max(
        -0.25,
        Math.min(0.45, targetZoomBoost - e.deltaY * 0.0012)
      );
    }

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('wheel', handleWheel, { passive: false });

    let lastTime = performance.now();
    let ambientTimer = 0;
    let rafId = 0;

    function render(now: number) {
      if (!ctx) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const isCalm = calmModeRef.current;
      const isDark = themeRef.current === 'dark';

      const scrollLerp = reducedMotion ? 1 : 1 - Math.exp(-dt * 6.5);
      const motionLerp = reducedMotion ? 1 : 1 - Math.exp(-dt * 5.2);

      currentScroll += (targetScroll - currentScroll) * scrollLerp;
      currentMouseX += (targetMouseX - currentMouseX) * motionLerp;
      currentMouseY += (targetMouseY - currentMouseY) * motionLerp;
      currentOrbitYaw += (targetOrbitYaw - currentOrbitYaw) * motionLerp;
      currentOrbitPitch += (targetOrbitPitch - currentOrbitPitch) * motionLerp;
      currentZoomBoost += (targetZoomBoost - currentZoomBoost) * motionLerp;

      const scatter = easeOutCubic(currentScroll);

      if (!reducedMotion && !dragging) {
        const baseSpin = isCalm ? 0.065 : 0.14;
        spinAngle += dt * (baseSpin - scatter * 0.05);
      }

      // Gentle ambient neural firing
      if (!reducedMotion) {
        ambientTimer += dt;
        const interval = isCalm ? 2.4 : 1.35;
        if (ambientTimer > interval && pulses.length < 90) {
          ambientTimer = 0;
          spawnPulseFromNode(Math.floor(Math.random() * nodes.length));
        }
      }

      // Smoothly fade hero overlay copy on scroll
      const overlayEl = overlayRef?.current;
      if (overlayEl) {
        const textFade = Math.max(0, 1 - currentScroll * 1.45);
        const textScale = 1 - currentScroll * 0.06;
        const textShiftY = -currentScroll * 22;
        overlayEl.style.opacity = textFade.toFixed(4);
        overlayEl.style.transform = `translate3d(0, ${textShiftY.toFixed(
          2
        )}px, 0) scale(${textScale.toFixed(4)})`;
        overlayEl.style.pointerEvents = textFade < 0.15 ? 'none' : 'auto';
      }

      const cueEl = scrollCueRef?.current;
      if (cueEl) {
        const cueOpacity = Math.max(0, 1 - currentScroll * 4);
        cueEl.style.opacity = cueOpacity.toFixed(3);
      }

      // 1. Paint #050507 obsidian (or #F7F9FC light) + subtle Astra radial light diffusion
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = isDark ? '#050507' : '#F7F9FC';
      ctx.fillRect(0, 0, width, height);

      if (isDark) {
        const auraLeft = ctx.createRadialGradient(
          width * 0.25,
          height * 0.2,
          0,
          width * 0.25,
          height * 0.2,
          Math.max(width, height) * 0.62
        );
        auraLeft.addColorStop(0, 'rgba(99, 102, 241, 0.085)');
        auraLeft.addColorStop(0.5, 'rgba(76, 29, 149, 0.035)');
        auraLeft.addColorStop(1, 'rgba(5, 5, 7, 0)');
        ctx.fillStyle = auraLeft;
        ctx.fillRect(0, 0, width, height);

        const auraRight = ctx.createRadialGradient(
          width * 0.8,
          height * 0.82,
          0,
          width * 0.8,
          height * 0.82,
          Math.max(width, height) * 0.55
        );
        auraRight.addColorStop(0, 'rgba(45, 212, 191, 0.065)');
        auraRight.addColorStop(1, 'rgba(5, 5, 7, 0)');
        ctx.fillStyle = auraRight;
        ctx.fillRect(0, 0, width, height);
      }

      const coreGlowAlpha = (1 - scatter * 0.82) * (isDark ? 0.22 : 0.13);
      if (coreGlowAlpha > 0.005) {
        const auraRadius = minDim * (0.4 + scatter * 0.2);
        const coreAura = ctx.createRadialGradient(
          width * 0.5,
          height * 0.48,
          0,
          width * 0.5,
          height * 0.48,
          auraRadius
        );
        if (isDark) {
          coreAura.addColorStop(0, `rgba(167, 139, 250, ${coreGlowAlpha * 0.85})`);
          coreAura.addColorStop(0.45, `rgba(94, 234, 212, ${coreGlowAlpha * 0.3})`);
          coreAura.addColorStop(1, 'rgba(5, 5, 7, 0)');
        } else {
          coreAura.addColorStop(0, `rgba(167, 139, 250, ${coreGlowAlpha})`);
          coreAura.addColorStop(0.5, `rgba(94, 234, 212, ${coreGlowAlpha * 0.35})`);
          coreAura.addColorStop(1, 'rgba(247, 249, 252, 0)');
        }
        ctx.fillStyle = coreAura;
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Project 3D organic neural nodes to 2D screen coordinates
      const yaw = spinAngle + currentOrbitYaw + currentMouseX * 0.16;
      const pitch = currentOrbitPitch + currentMouseY * 0.12;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosX = Math.cos(pitch);
      const sinX = Math.sin(pitch);

      const fov = minDim * (1.28 + currentZoomBoost * 0.65);
      const cameraZ = minDim * (0.94 - currentZoomBoost * 0.28 - scatter * 0.15);
      const halfW = width * 0.5;
      const halfH = height * 0.48;
      const timeSec = now * 0.001;

      const nodeScaleBase = minDim * (1.32 + (isCalm ? 0.04 * Math.sin(timeSec * 0.8) : 0));

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.energy = Math.max(0, n.energy - dt * (isCalm ? 0.65 : 1.05));

        const breathe = reducedMotion
          ? 0
          : Math.sin(timeSec * (isCalm ? 0.9 : 1.4) + n.phase) * 0.004;

        const x = (n.bx * (1 + breathe) + n.sx * scatter) * nodeScaleBase;
        const y = (n.by * (1 + breathe) + n.sy * scatter) * nodeScaleBase;
        const z = (n.bz * (1 + breathe) + n.sz * scatter) * nodeScaleBase;

        const x1 = x * cosY - z * sinY;
        const z1 = x * sinY + z * cosY;

        const y2 = y * cosX - z1 * sinX;
        const z2 = y * sinX + z1 * cosX;

        const depth = z2 + cameraZ;
        if (depth <= 30) {
          n.visible = false;
          continue;
        }

        const scale = fov / depth;
        const sx = halfW + x1 * scale;
        const sy = halfH + y2 * scale;

        if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) {
          n.visible = false;
          continue;
        }

        n.screenX = sx;
        n.screenY = sy;
        n.screenScale = scale;
        n.visible = true;
      }

      // 3. Draw Synaptic Edges
      ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
      ctx.lineWidth = 1;

      const edgeVisibilityFade = 1 - scatter * 0.45;
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        const na = nodes[edge.a];
        const nb = nodes[edge.b];
        if (!na.visible || !nb.visible) continue;

        const isHoveredLink =
          hoveredNodeIdx >= 0 && (edge.a === hoveredNodeIdx || edge.b === hoveredNodeIdx);
        const excitement = Math.max(na.energy, nb.energy);
        const depthBoost = Math.min(1.1, (na.screenScale + nb.screenScale) * 0.4);
        const alpha =
          (edge.baseAlpha * (isCalm ? 1.08 : 0.92) +
            excitement * 0.44 +
            (isHoveredLink ? 0.45 : 0)) *
          edgeVisibilityFade *
          depthBoost;

        if (alpha <= 0.015) continue;

        ctx.globalAlpha = Math.min(0.88, alpha);
        if (isDark) {
          ctx.strokeStyle =
            excitement > 0.35 || isHoveredLink
              ? edge.isBridge
                ? '#5EEAD4'
                : '#A78BFA'
              : edge.isBridge
                ? 'rgba(94, 234, 212, 0.62)'
                : 'rgba(167, 139, 250, 0.45)';
        } else {
          ctx.strokeStyle =
            excitement > 0.35 || isHoveredLink
              ? edge.isBridge
                ? '#0F766E'
                : '#6D28D9'
              : 'rgba(100, 116, 139, 0.35)';
        }

        ctx.beginPath();
        ctx.moveTo(na.screenX, na.screenY);
        ctx.lineTo(nb.screenX, nb.screenY);
        ctx.stroke();
      }

      // 4. Advance & Draw Traveling Synaptic Signal Pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.progress += dt * p.speed;
        const edge = edges[p.edgeIdx];
        const startNode = nodes[p.fromA ? edge.a : edge.b];
        const endNode = nodes[p.fromA ? edge.b : edge.a];

        if (p.progress >= 1) {
          endNode.energy = Math.min(1, Math.max(endNode.energy, p.strength));
          if (p.generation < 3 && p.strength > 0.28 && pulses.length < 240) {
            const visited = visitedCascades.get(p.cascadeId);
            if (visited && !visited.has(p.fromA ? edge.b : edge.a)) {
              const targetIdx = p.fromA ? edge.b : edge.a;
              visited.add(targetIdx);
              for (const nb of endNode.neighbors) {
                if (visited.has(nb.nodeIdx)) continue;
                const nextEdge = edges[nb.edgeIdx];
                pulses.push({
                  edgeIdx: nb.edgeIdx,
                  fromA: nextEdge.a === targetIdx,
                  progress: 0,
                  speed: p.speed * 0.94,
                  strength: p.strength * 0.72,
                  generation: p.generation + 1,
                  cascadeId: p.cascadeId,
                });
              }
            }
          }
          pulses.splice(i, 1);
          continue;
        }

        if (!startNode.visible || !endNode.visible) continue;

        const px = startNode.screenX + (endNode.screenX - startNode.screenX) * p.progress;
        const py = startNode.screenY + (endNode.screenY - startNode.screenY) * p.progress;
        const scale =
          startNode.screenScale + (endNode.screenScale - startNode.screenScale) * p.progress;
        const sparkSize = Math.max(6, 12 * scale * p.strength);

        ctx.globalAlpha = Math.min(1, p.strength * (1 - scatter * 0.35));
        ctx.drawImage(
          getGlowSprite(isDark ? '94, 234, 212' : '15, 118, 110', isDark),
          px - sparkSize * 0.5,
          py - sparkSize * 0.5,
          sparkSize,
          sparkSize
        );
      }

      // 5. Draw Glowing Neuron Nodes
      const palette = isDark ? DARK_NODE_PALETTES : LIGHT_NODE_PALETTES;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.visible) continue;

        const isHovered = i === hoveredNodeIdx;
        const glowBoost = 1 + n.energy * 1.45 + (isHovered ? 1.2 : 0);
        const depthAlpha = Math.min(1, Math.max(0.24, n.screenScale * 0.78));
        const alpha = Math.min(
          1,
          depthAlpha * (isDark ? 0.78 : 0.68) * (1 + n.energy * 0.5)
        );
        const drawSize = Math.max(4, n.radius * n.screenScale * 3.1 * glowBoost);

        ctx.globalAlpha = alpha;
        ctx.drawImage(
          getGlowSprite(palette[n.paletteIndex], isDark),
          n.screenX - drawSize * 0.5,
          n.screenY - drawSize * 0.5,
          drawSize,
          drawSize
        );
      }

      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', updateScrollTarget);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [stageRef, overlayRef, scrollCueRef]);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(247,249,252,0.08)_0%,rgba(247,249,252,0.44)_58%,rgba(247,249,252,0.9)_100%)] dark:bg-[radial-gradient(circle_at_50%_48%,rgba(5,5,7,0.12)_0%,rgba(5,5,7,0.52)_58%,rgba(5,5,7,0.92)_100%)]" />
    </div>
  );
}
