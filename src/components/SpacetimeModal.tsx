import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Grid3X3,
  Orbit,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  StepForward,
  Sun,
  Trash2,
  Upload,
  Waves,
  X,
} from 'lucide-react';
import { SpacetimeWater3D } from './SpacetimeWater3D';
import { SpacetimeVoxel3D } from './SpacetimeVoxel3D';
import { GRID_SIZE, TOTAL_BITS } from '../game/bitfield';
import type { TestSceneKind } from '../game/imageGeometry';
import {
  WORLDLINE_ROWS,
  computeSpacetimeMetrics,
  createSpacetimeContext,
  extractSpacetimeBitfield,
  injectCausalEvent,
  stampSpacetimeStroke,
  stepSpacetime,
  updateSpacetimeGravity,
  type SpacetimeContext,
  type SpacetimeLaw,
  type SpacetimeMetrics,
  type SpacetimeSeedKind,
} from '../game/spacetime';
import {
  addLightSource,
  clearLightSources,
  computeSpacetimeRenderMetrics,
  createSpacetimeRenderer,
  exportRenderHalftoneBitfield,
  renderSpacetimePixels,
  stampDiffusionStroke,
  stepSpacetimeRender,
  type LightTint,
  type RenderMode,
  type SpacetimeRenderMetrics,
  type SpacetimeRenderState,
} from '../game/spacetimeRender';

interface SpacetimeModalProps {
  open: boolean;
  liveGrid: Uint8Array;
  onClose: () => void;
  onProjectBitfield: (bits: Uint8Array, label: string, accentColor: string) => void;
}

type SpacetimeTab = 'causal' | 'render' | 'water' | 'voxel';

const SEED_OPTIONS: ReadonlyArray<{ id: SpacetimeSeedKind; label: string }> = [
  { id: 'femur-truss', label: 'Femur Truss' },
  { id: 'gielis-star', label: 'Gielis Star' },
  { id: 'mythic-vortex', label: 'Mythic Vortex' },
  { id: 'live-grid', label: 'Live Grid' },
];

const LAW_OPTIONS: ReadonlyArray<{
  id: SpacetimeLaw;
  label: string;
  summary: string;
  accent: string;
}> = [
  {
    id: 'light-cone',
    label: 'Minkowski Light Cones',
    summary: 'Finite speed-of-light causal waves & geometric echoes',
    accent: '#295CE0',
  },
  {
    id: 'bone-stress',
    label: 'Wolff Bone Stress',
    summary: 'Causal pulses guided exclusively along structural struts',
    accent: '#128567',
  },
  {
    id: 'phase-vortex',
    label: 'Phase-Space Vortex',
    summary: 'Position coupled with rotational momentum field',
    accent: '#D94732',
  },
  {
    id: 'curvature-flow',
    label: 'Curvature Gravity',
    summary: 'Dense geometric mass warps wavefronts into standing harmonics',
    accent: '#7A3EC4',
  },
];

const RENDER_SCENES: ReadonlyArray<{ id: TestSceneKind | 'blank'; label: string; title: string }> = [
  { id: 'architecture', label: 'Arch', title: 'Cathedral Arch' },
  { id: 'polyhedra', label: 'Solids', title: 'Isometric Solids' },
  { id: 'organic', label: 'Organic', title: 'Nautilus & Flora' },
  { id: 'femur', label: 'Bone', title: 'Human Femur' },
  { id: 'blank', label: 'Blank', title: 'Blank Drawing' },
];

const RENDER_MODES: ReadonlyArray<{
  id: RenderMode;
  label: string;
  summary: string;
  accent: string;
}> = [
  {
    id: 'hybrid-relight',
    label: 'Hybrid Relight',
    summary: 'Geometry-grown shading lit by interactive wavefront emitters',
    accent: '#295CE0',
  },
  {
    id: 'wavefront-gi',
    label: 'Wavefront GI',
    summary: 'Pure causal light cones, soft shadows & indirect bounce',
    accent: '#D97A28',
  },
  {
    id: 'diffusion-reconstruct',
    label: 'Diffusion Curves',
    summary: 'Reconstruct full smooth shading from sparse curves alone',
    accent: '#128567',
  },
];

const LIGHT_TINTS: ReadonlyArray<{ id: LightTint; label: string; swatch: string }> = [
  { id: 'warm', label: 'Warm Sun', swatch: '#E89B48' },
  { id: 'cool', label: 'Cool Sky', swatch: '#4B8BF5' },
  { id: 'crimson', label: 'Crimson Rim', swatch: '#E25546' },
];

function drawSpacetimeField(
  canvas: HTMLCanvasElement | null,
  ctxData: SpacetimeContext,
  showCones: boolean,
  showArrows: boolean
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(GRID_SIZE, GRID_SIZE);
  const data = img.data;
  const { scaffoldBits, waveCurr, dilationField } = ctxData;

  for (let i = 0; i < TOTAL_BITS; i++) {
    const o = i * 4;
    const w = waveCurr[i];
    const absW = Math.abs(w);
    const isScaffold = scaffoldBits[i] === 1;
    const dil = dilationField[i];

    const gravityShade = Math.round((1 - dil) * 34);
    let r = 247 - gravityShade;
    let g = 245 - gravityShade;
    let b = 240 - Math.round(gravityShade * 0.5);

    if (isScaffold) {
      r = 56;
      g = 54;
      b = 48;
    }

    if (absW > 0.06) {
      const t = Math.min(1, absW * 1.45);
      if (w >= 0) {
        const tr = 41;
        const tg = isScaffold ? 112 : 92;
        const tb = 224;
        r = Math.round(r + (tr - r) * t);
        g = Math.round(g + (tg - g) * t);
        b = Math.round(b + (tb - b) * t);
      } else {
        r = Math.round(r + (217 - r) * t);
        g = Math.round(g + (71 - g) * t);
        b = Math.round(b + (50 - b) * t);
      }
    }

    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);

  ctx.save();
  ctx.strokeStyle = 'rgba(184, 116, 20, 0.58)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(0, ctxData.probeY + 0.5);
  ctx.lineTo(GRID_SIZE, ctxData.probeY + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  if (showCones) {
    for (const ev of ctxData.events) {
      const dt = ctxData.tick - ev.bornTick;
      if (dt <= 0) continue;
      const r = dt * ctxData.speedC;
      if (r > 2 && r < 230) {
        const alpha = Math.max(0.14, 0.72 - r / 260);
        ctx.strokeStyle =
          ev.kind === 'collision'
            ? `rgba(184, 116, 20, ${alpha.toFixed(2)})`
            : `rgba(41, 92, 224, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(ev.x + 0.5, ev.y + 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  if (showArrows) {
    ctx.strokeStyle = 'rgba(122, 62, 196, 0.78)';
    ctx.fillStyle = 'rgba(122, 62, 196, 0.85)';
    ctx.lineWidth = 1.2;
    for (const edge of ctxData.causalEdges) {
      ctx.beginPath();
      ctx.moveTo(edge.x0 + 0.5, edge.y0 + 0.5);
      ctx.lineTo(edge.x1 + 0.5, edge.y1 + 0.5);
      ctx.stroke();

      const angle = Math.atan2(edge.y1 - edge.y0, edge.x1 - edge.x0);
      const ax = edge.x1 - Math.cos(angle) * 4;
      const ay = edge.y1 - Math.sin(angle) * 4;
      ctx.beginPath();
      ctx.moveTo(edge.x1 + 0.5, edge.y1 + 0.5);
      ctx.lineTo(ax - Math.sin(angle) * 2.5 + 0.5, ay + Math.cos(angle) * 2.5 + 0.5);
      ctx.lineTo(ax + Math.sin(angle) * 2.5 + 0.5, ay - Math.cos(angle) * 2.5 + 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  for (const ev of ctxData.events) {
    ctx.fillStyle = '#F7F5F0';
    ctx.beginPath();
    ctx.arc(ev.x + 0.5, ev.y + 0.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ev.kind === 'collision' ? '#B87414' : '#181C22';
    ctx.beginPath();
    ctx.arc(ev.x + 0.5, ev.y + 0.5, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWorldlineDiagram(
  canvas: HTMLCanvasElement | null,
  ctxData: SpacetimeContext
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = GRID_SIZE;
  const h = WORLDLINE_ROWS;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const buf = ctxData.worldlineBuffer;

  for (let i = 0; i < w * h; i++) {
    const v = buf[i];
    const o = i * 4;
    if (v === 0) {
      data[o] = 247;
      data[o + 1] = 245;
      data[o + 2] = 240;
    } else if (v <= 45) {
      data[o] = 212;
      data[o + 1] = 207;
      data[o + 2] = 195;
    } else {
      const t = (v - 45) / 210;
      data[o] = Math.round(41 + (217 - 41) * Math.max(0, t - 0.55) * 2);
      data[o + 1] = Math.round(92 + (71 - 92) * Math.max(0, t - 0.55) * 2);
      data[o + 2] = Math.round(224 - 160 * Math.max(0, t - 0.55) * 2);
    }
    data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  ctx.strokeStyle = 'rgba(24, 28, 34, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 0.5);
  ctx.lineTo(w, h - 0.5);
  ctx.stroke();
}

function drawRenderCanvas(
  canvas: HTMLCanvasElement | null,
  state: SpacetimeRenderState,
  showCurves: boolean,
  showSource: boolean
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(GRID_SIZE, GRID_SIZE);
  renderSpacetimePixels(state, img.data, showSource);

  if (showCurves && !showSource) {
    const data = img.data;
    const isDark = state.mode === 'wavefront-gi';
    for (let i = 0; i < TOTAL_BITS; i++) {
      if (state.curveMask[i] === 1) {
        const o = i * 4;
        data[o] = isDark ? 120 : 41;
        data[o + 1] = isDark ? 170 : 92;
        data[o + 2] = 245;
      }
    }
  }

  ctx.putImageData(img, 0, 0);

  if (!showSource && state.mode !== 'diffusion-reconstruct') {
    ctx.save();
    for (const light of state.lights) {
      const swatch =
        light.tint === 'warm' ? '#F5B562' : light.tint === 'cool' ? '#6CA8FF' : '#F26B5B';
      const dt = Math.max(1, state.tick - light.bornTick);
      const horizonR = dt * 6.5 * state.lightSpeed;
      if (horizonR > 4 && horizonR < 220) {
        ctx.strokeStyle = `${swatch}66`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(light.x + 0.5, light.y + 0.5, horizonR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = '#181C22';
      ctx.beginPath();
      ctx.arc(light.x + 0.5, light.y + 0.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = swatch;
      ctx.beginPath();
      ctx.arc(light.x + 0.5, light.y + 0.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export const SpacetimeModal: React.FC<SpacetimeModalProps> = ({
  open,
  liveGrid,
  onClose,
  onProjectBitfield,
}) => {
  const [tab, setTab] = useState<SpacetimeTab>('causal');

  // --- Tab 1: Causal Field State ---
  const [seedKind, setSeedKind] = useState<SpacetimeSeedKind>('femur-truss');
  const [law, setLaw] = useState<SpacetimeLaw>('light-cone');
  const [causalTool, setCausalTool] = useState<'pulse' | 'draw'>('draw');
  const [speedC, setSpeedC] = useState<number>(1.0);
  const [gravityStrength, setGravityStrength] = useState<number>(0.55);
  const [running, setRunning] = useState<boolean>(true);
  const [showCones, setShowCones] = useState<boolean>(true);
  const [showArrows, setShowArrows] = useState<boolean>(true);
  const [metrics, setMetrics] = useState<SpacetimeMetrics>({
    tick: 0,
    activeWaveBits: 0,
    scaffoldBitCount: 0,
    eventCount: 0,
    causalEdgeCount: 0,
    timelikeCount: 0,
    lightlikeCount: 0,
    spacelikeCount: 0,
    avgDilation: 1,
  });

  // --- Tab 2: Wavefront & Diffusion Renderer State ---
  const [renderScene, setRenderScene] = useState<TestSceneKind | 'blank'>('architecture');
  const [renderSourceName, setRenderSourceName] = useState<string>('Cathedral Arch');
  const [customRenderGray, setCustomRenderGray] = useState<Uint8Array | null>(null);
  const [customRenderRGB, setCustomRenderRGB] = useState<{
    r: Uint8Array;
    g: Uint8Array;
    b: Uint8Array;
  } | null>(null);
  const [renderMode, setRenderMode] = useState<RenderMode>('hybrid-relight');
  const [renderTool, setRenderTool] = useState<'draw' | 'light'>('draw');
  const [lightTint, setLightTint] = useState<LightTint>('warm');
  const [renderSpeed, setRenderSpeed] = useState<number>(1.0);
  const [bounceStrength, setBounceStrength] = useState<number>(0.65);
  const [renderRunning, setRenderRunning] = useState<boolean>(true);
  const [showCurves, setShowCurves] = useState<boolean>(false);
  const [showSource, setShowSource] = useState<boolean>(false);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [renderMetrics, setRenderMetrics] = useState<SpacetimeRenderMetrics>({
    tick: 0,
    curveBitCount: 0,
    curvePercent: 0,
    grownPercent: 100,
    fidelityPct: 0,
    lightCount: 0,
    litAreaPct: 0,
  });

  const simRef = useRef<SpacetimeContext | null>(null);
  const renderRef = useRef<SpacetimeRenderState | null>(null);
  const spaceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldlineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const drawDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const tabRef = useRef<SpacetimeTab>(tab);
  const showConesRef = useRef<boolean>(showCones);
  const showArrowsRef = useRef<boolean>(showArrows);
  const showCurvesRef = useRef<boolean>(showCurves);
  const showSourceRef = useRef<boolean>(showSource);
  const runningRef = useRef<boolean>(running);
  const renderRunningRef = useRef<boolean>(renderRunning);

  tabRef.current = tab;
  showConesRef.current = showCones;
  showArrowsRef.current = showArrows;
  showCurvesRef.current = showCurves;
  showSourceRef.current = showSource;
  runningRef.current = running;
  renderRunningRef.current = renderRunning;

  const paintCausal = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    drawSpacetimeField(spaceCanvasRef.current, sim, showConesRef.current, showArrowsRef.current);
    drawWorldlineDiagram(worldlineCanvasRef.current, sim);
  }, []);

  const syncCausalMetrics = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    setMetrics(computeSpacetimeMetrics(sim));
  }, []);

  const paintRender = useCallback(() => {
    const rState = renderRef.current;
    if (!rState) return;
    drawRenderCanvas(renderCanvasRef.current, rState, showCurvesRef.current, showSourceRef.current);
  }, []);

  const syncRenderMetrics = useCallback(() => {
    const rState = renderRef.current;
    if (!rState) return;
    setRenderMetrics(computeSpacetimeRenderMetrics(rState));
  }, []);

  const resetCausalContext = useCallback(
    (nextSeed: SpacetimeSeedKind, nextLaw: SpacetimeLaw, nextC: number, nextGrav: number) => {
      const ctx = createSpacetimeContext({
        seedKind: nextSeed,
        law: nextLaw,
        speedC: nextC,
        gravityStrength: nextGrav,
        liveGrid,
        initialImpulse: true,
      });
      for (let i = 0; i < 18; i++) {
        stepSpacetime(ctx);
      }
      if (nextSeed === 'femur-truss') {
        injectCausalEvent(ctx, 102, 74, 'junction');
      } else {
        injectCausalEvent(ctx, 140, 128, 'junction');
      }
      for (let i = 0; i < 6; i++) {
        stepSpacetime(ctx);
      }
      simRef.current = ctx;
      paintCausal();
      syncCausalMetrics();
    },
    [liveGrid, paintCausal, syncCausalMetrics]
  );

  const resetRenderState = useCallback(
    (opts: {
      scene?: TestSceneKind | 'blank';
      gray?: Uint8Array | null;
      rgb?: { r: Uint8Array; g: Uint8Array; b: Uint8Array } | null;
      label?: string;
      mode?: RenderMode;
      speed?: number;
      bounce?: number;
      warmupTicks?: number;
    }) => {
      const nextScene = opts.scene ?? renderScene;
      const nextGray = opts.gray !== undefined ? opts.gray : customRenderGray;
      const nextRGB = opts.rgb !== undefined ? opts.rgb : customRenderRGB;
      const nextLabel = opts.label ?? renderSourceName;
      const nextMode = opts.mode ?? renderMode;
      const nextSpeed = opts.speed ?? renderSpeed;
      const nextBounce = opts.bounce ?? bounceStrength;

      const rState = createSpacetimeRenderer({
        sceneKind: nextScene,
        grayscale: nextGray ?? undefined,
        sourceRGB: nextRGB ?? undefined,
        sceneLabel: nextLabel,
        mode: nextMode,
      });
      rState.lightSpeed = nextSpeed;
      rState.bounceStrength = nextBounce;

      const warmup = opts.warmupTicks ?? 12;
      for (let i = 0; i < warmup; i++) {
        stepSpacetimeRender(rState);
      }

      renderRef.current = rState;
      paintRender();
      syncRenderMetrics();
    },
    [
      renderScene,
      customRenderGray,
      customRenderRGB,
      renderSourceName,
      renderMode,
      renderSpeed,
      bounceStrength,
      paintRender,
      syncRenderMetrics,
    ]
  );

  // Initialize whichever tab is active on modal open
  useEffect(() => {
    if (!open) return;
    resetCausalContext(seedKind, law, speedC, gravityStrength);
    resetRenderState({ warmupTicks: 14 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Repaint cleanly right after switching tabs so canvas refs receive current buffer
  useEffect(() => {
    if (!open) return;
    if (tab === 'causal') {
      paintCausal();
      syncCausalMetrics();
    } else if (tab === 'render') {
      if (!renderRef.current) {
        resetRenderState({ warmupTicks: 14 });
      } else {
        paintRender();
        syncRenderMetrics();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab]);

  // Escape closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // Unified requestAnimationFrame loop driving whichever tab is active (never 60Hz setState)
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    let lastStepMs = performance.now();
    let ticksSinceMetrics = 0;

    const frame = (now: number) => {
      rafId = window.requestAnimationFrame(frame);
      if (now - lastStepMs < 55) return;
      lastStepMs = now;

      if (tabRef.current === 'causal') {
        if (!runningRef.current || !simRef.current) return;
        stepSpacetime(simRef.current);
        paintCausal();
        ticksSinceMetrics++;
        if (ticksSinceMetrics >= 4) {
          ticksSinceMetrics = 0;
          syncCausalMetrics();
        }
      } else if (tabRef.current === 'render') {
        if (!renderRunningRef.current || !renderRef.current) return;
        stepSpacetimeRender(renderRef.current);
        paintRender();
        ticksSinceMetrics++;
        if (ticksSinceMetrics >= 3) {
          ticksSinceMetrics = 0;
          syncRenderMetrics();
        }
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, paintCausal, syncCausalMetrics, paintRender, syncRenderMetrics]);

  // Repaint overlays immediately when visibility toggles change
  useEffect(() => {
    if (open && tab === 'causal') paintCausal();
  }, [open, tab, showCones, showArrows, paintCausal]);

  useEffect(() => {
    if (open && tab === 'render') paintRender();
  }, [open, tab, showCurves, showSource, paintRender]);

  if (!open) return null;

  const canvasEventCoords = (
    canvas: HTMLCanvasElement | null,
    clientX: number,
    clientY: number
  ): { gx: number; gy: number } | null => {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      gx: Math.max(2, Math.min(GRID_SIZE - 3, Math.floor(((clientX - rect.left) / rect.width) * GRID_SIZE))),
      gy: Math.max(2, Math.min(GRID_SIZE - 3, Math.floor(((clientY - rect.top) / rect.height) * GRID_SIZE))),
    };
  };

  const handleCausalPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const pos = canvasEventCoords(spaceCanvasRef.current, e.clientX, e.clientY);
    if (!sim || !pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    sim.probeY = Math.max(4, Math.min(GRID_SIZE - 5, pos.gy));

    if (causalTool === 'draw') {
      drawDragRef.current = { active: true, lastX: pos.gx, lastY: pos.gy };
      stampSpacetimeStroke(sim, pos.gx, pos.gy, pos.gx, pos.gy);
    } else {
      injectCausalEvent(sim, pos.gx, pos.gy, 'impulse');
    }
    stepSpacetime(sim);
    paintCausal();
    syncCausalMetrics();
  };

  const handleCausalPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawDragRef.current.active || causalTool !== 'draw') return;
    const sim = simRef.current;
    const pos = canvasEventCoords(spaceCanvasRef.current, e.clientX, e.clientY);
    if (!sim || !pos) return;
    sim.probeY = Math.max(4, Math.min(GRID_SIZE - 5, pos.gy));
    stampSpacetimeStroke(sim, drawDragRef.current.lastX, drawDragRef.current.lastY, pos.gx, pos.gy);
    drawDragRef.current.lastX = pos.gx;
    drawDragRef.current.lastY = pos.gy;
    paintCausal();
  };

  const handlePointerEnd = () => {
    if (!drawDragRef.current.active) return;
    drawDragRef.current.active = false;
    if (tabRef.current === 'causal') syncCausalMetrics();
    else syncRenderMetrics();
  };

  const handleRenderPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rState = renderRef.current;
    const pos = canvasEventCoords(renderCanvasRef.current, e.clientX, e.clientY);
    if (!rState || !pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (showSource) setShowSource(false);

    if (renderTool === 'draw') {
      drawDragRef.current = { active: true, lastX: pos.gx, lastY: pos.gy };
      stampDiffusionStroke(rState, pos.gx, pos.gy, pos.gx + 1, pos.gy, lightTint);
    } else {
      addLightSource(rState, pos.gx, pos.gy, lightTint, 1.18);
      if (rState.mode === 'diffusion-reconstruct') {
        rState.mode = 'hybrid-relight';
        setRenderMode('hybrid-relight');
      }
    }
    stepSpacetimeRender(rState);
    paintRender();
    syncRenderMetrics();
  };

  const handleRenderPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawDragRef.current.active || renderTool !== 'draw') return;
    const rState = renderRef.current;
    const pos = canvasEventCoords(renderCanvasRef.current, e.clientX, e.clientY);
    if (!rState || !pos) return;
    stampDiffusionStroke(
      rState,
      drawDragRef.current.lastX,
      drawDragRef.current.lastY,
      pos.gx,
      pos.gy,
      lightTint
    );
    drawDragRef.current.lastX = pos.gx;
    drawDragRef.current.lastY = pos.gy;
    paintRender();
  };

  const handleRenderImageUpload = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Please choose an image file (PNG, JPG, WebP, or SVG).');
      return;
    }
    setUploadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = GRID_SIZE;
        off.height = GRID_SIZE;
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, GRID_SIZE, GRID_SIZE);

        const scale = Math.max(GRID_SIZE / img.width, GRID_SIZE / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, (GRID_SIZE - drawW) * 0.5, (GRID_SIZE - drawH) * 0.5, drawW, drawH);

        const raw = ctx.getImageData(0, 0, GRID_SIZE, GRID_SIZE).data;
        const gray = new Uint8Array(TOTAL_BITS);
        const r = new Uint8Array(TOTAL_BITS);
        const g = new Uint8Array(TOTAL_BITS);
        const b = new Uint8Array(TOTAL_BITS);
        for (let i = 0; i < TOTAL_BITS; i++) {
          const o = i * 4;
          r[i] = raw[o];
          g[i] = raw[o + 1];
          b[i] = raw[o + 2];
          gray[i] = Math.round(0.299 * raw[o] + 0.587 * raw[o + 1] + 0.114 * raw[o + 2]);
        }
        const rgb = { r, g, b };
        const label = file.name.replace(/\.[^.]+$/, '').slice(0, 22) || 'Uploaded Image';
        setCustomRenderGray(gray);
        setCustomRenderRGB(rgb);
        setRenderSourceName(label);
        setShowSource(false);
        setRenderRunning(true);
        resetRenderState({ gray, rgb, label, warmupTicks: 4 });
      };
      img.onerror = () => setUploadError('Could not decode that image file.');
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(24,28,34,0.56)] p-1.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spacetime-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full bg-[#F7F5F0] border border-[#D5CFC2] rounded-lg sm:rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[97dvh] sm:max-h-[94vh] ${
          tab === 'voxel'
            ? 'max-w-[min(1380px,96vw)]'
            : tab === 'water'
              ? 'max-w-[980px]'
              : 'max-w-[920px]'
        }`}
      >
        {/* Header with 4-Tab Switcher (Title + Close on row 1, all 4 tabs cleanly visible on mobile) */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 py-2 sm:px-5 sm:py-3.5 border-b border-[#DDD7C9] bg-[#EFECE4] flex-wrap sm:flex-nowrap shrink-0">
          <h2
            id="spacetime-modal-title"
            className="order-1 flex items-center gap-1.5 sm:gap-2 text-base sm:text-lg font-bold tracking-tight text-[#181C22] shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <Orbit className="w-4 h-4 text-[#128567]" />
            <span>Spacetime Context</span>
          </h2>

          <div
            role="tablist"
            aria-label="Spacetime workspace mode"
            className="order-3 sm:order-2 w-full sm:w-auto max-w-full overflow-x-auto flex items-center p-0.5 bg-[#E2DDD1] rounded-md border border-[#D0C9BA]"
          >
            <button
              type="button"
              role="tab"
              data-testid="spacetime-tab-causal"
              aria-selected={tab === 'causal'}
              onClick={() => setTab('causal')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'causal'
                  ? 'bg-[#181C22] text-[#F7F5F0]'
                  : 'text-[#545047] hover:text-[#181C22]'
              }`}
            >
              <Orbit className="w-3.5 h-3.5 shrink-0" />
              <span>
                Causal<span className="hidden sm:inline"> Field</span>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="spacetime-tab-render"
              aria-selected={tab === 'render'}
              onClick={() => setTab('render')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'render'
                  ? 'bg-[#181C22] text-[#F7F5F0]'
                  : 'text-[#545047] hover:text-[#181C22]'
              }`}
            >
              <Sun className="w-3.5 h-3.5 shrink-0" />
              <span>
                Wave<span className="hidden sm:inline">front Render</span>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="spacetime-tab-water"
              aria-selected={tab === 'water'}
              onClick={() => setTab('water')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'water'
                  ? 'bg-[#181C22] text-[#F7F5F0]'
                  : 'text-[#545047] hover:text-[#181C22]'
              }`}
            >
              <Waves className="w-3.5 h-3.5 shrink-0" />
              <span>
                3D Water<span className="hidden sm:inline"> Flow</span>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="spacetime-tab-voxel"
              aria-selected={tab === 'voxel'}
              onClick={() => setTab('voxel')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'voxel'
                  ? 'bg-[#181C22] text-[#F7F5F0]'
                  : 'text-[#545047] hover:text-[#181C22]'
              }`}
            >
              <Box className="w-3.5 h-3.5 shrink-0" />
              <span>Voxel Earth</span>
            </button>
          </div>

          <button
            type="button"
            aria-label="Close Spacetime Context"
            onClick={onClose}
            className="order-2 sm:order-3 sm:ml-auto p-1.5 text-[#4B473F] hover:text-[#181C22] hover:bg-[#E3DFD4] rounded-md transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          data-testid="render-upload-input"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleRenderImageUpload(file);
            e.target.value = '';
          }}
        />

        {/* TAB 1: CAUSAL FIELD (Minkowski Light Cones + Worldline X x T) */}
        {tab === 'causal' && (
          <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[292px_1fr] gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Causal field tool"
                  className="flex items-center p-0.5 bg-[#E6E2D7] rounded-sm border border-[#D0C9BA]"
                >
                  <button
                    type="button"
                    data-testid="causal-tool-draw"
                    aria-pressed={causalTool === 'draw'}
                    onClick={() => setCausalTool('draw')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      causalTool === 'draw'
                        ? 'bg-[#181C22] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Draw</span>
                  </button>
                  <button
                    type="button"
                    data-testid="causal-tool-pulse"
                    aria-pressed={causalTool === 'pulse'}
                    onClick={() => setCausalTool('pulse')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      causalTool === 'pulse'
                        ? 'bg-[#181C22] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Pulse</span>
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="spacetime-cones-toggle"
                    aria-pressed={showCones}
                    onClick={() => setShowCones((v) => !v)}
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-sm border transition-colors cursor-pointer ${
                      showCones
                        ? 'bg-[#FFFFFF] text-[#295CE0] border-[#295CE0]'
                        : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                    }`}
                  >
                    Cones
                  </button>
                  <button
                    type="button"
                    data-testid="spacetime-arrows-toggle"
                    aria-pressed={showArrows}
                    onClick={() => setShowArrows((v) => !v)}
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-sm border transition-colors cursor-pointer ${
                      showArrows
                        ? 'bg-[#FFFFFF] text-[#7A3EC4] border-[#7A3EC4]'
                        : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                    }`}
                  >
                    Web
                  </button>
                </div>
              </div>

              <div className="w-[268px] h-[268px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-1 flex items-center justify-center">
                <canvas
                  ref={spaceCanvasRef}
                  width={GRID_SIZE}
                  height={GRID_SIZE}
                  data-testid="spacetime-canvas"
                  aria-label="Interactive 256 by 256 spacetime geometry field"
                  onPointerDown={handleCausalPointerDown}
                  onPointerMove={handleCausalPointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  className="w-[256px] h-[256px] block cursor-crosshair touch-none"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-[#635E54]">
                  <span className="font-semibold">Minkowski Worldline (X × T)</span>
                  <span className="font-mono text-[10px]">Past ↑ · Now ↓</span>
                </div>
                <div className="w-[268px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-1 flex items-center justify-center">
                  <canvas
                    ref={worldlineCanvasRef}
                    width={GRID_SIZE}
                    height={WORLDLINE_ROWS}
                    data-testid="worldline-canvas"
                    aria-label="Minkowski space versus time worldline diagram"
                    className="w-[256px] h-[88px] block"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  data-testid="spacetime-play-btn"
                  onClick={() => setRunning((r) => !r)}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-md transition-colors cursor-pointer"
                >
                  {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{running ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  data-testid="spacetime-step-btn"
                  onClick={() => {
                    const sim = simRef.current;
                    if (!sim) return;
                    setRunning(false);
                    stepSpacetime(sim);
                    paintCausal();
                    syncCausalMetrics();
                  }}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
                >
                  <StepForward className="w-3.5 h-3.5" />
                  <span>Step</span>
                </button>
                <button
                  type="button"
                  data-testid="spacetime-pulse-btn"
                  onClick={() => {
                    const sim = simRef.current;
                    if (!sim) return;
                    const angle = sim.tick * 0.7;
                    injectCausalEvent(
                      sim,
                      Math.round(128 + Math.cos(angle) * 28),
                      Math.round(128 + Math.sin(angle) * 28),
                      'impulse'
                    );
                    stepSpacetime(sim);
                    paintCausal();
                    syncCausalMetrics();
                  }}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#295CE0] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#295CE0] rounded-md transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Pulse</span>
                </button>
                <button
                  type="button"
                  data-testid="spacetime-reset-btn"
                  onClick={() => resetCausalContext(seedKind, law, speedC, gravityStrength)}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-4">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#6B665C]">
                      Proper Time &amp; Wave Energy
                    </span>
                    <div className="flex items-baseline gap-2.5">
                      <span
                        data-testid="spacetime-tick"
                        className="text-2xl font-bold font-mono tabular-nums text-[#181C22]"
                      >
                        t = {metrics.tick}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#295CE0] font-semibold">
                        {metrics.activeWaveBits.toLocaleString()} live wave bits
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-xs font-medium text-[#6B665C]">Causal Web</span>
                    <span
                      data-testid="spacetime-events"
                      className="text-sm font-bold font-mono tabular-nums text-[#7A3EC4]"
                    >
                      {metrics.eventCount} events · {metrics.causalEdgeCount} causal links
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#3F3C36]">
                    1. Spatial Geometry Channel (From Discoveries)
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {SEED_OPTIONS.map((opt) => {
                      const active = seedKind === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`spacetime-seed-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => {
                            setSeedKind(opt.id);
                            resetCausalContext(opt.id, law, speedC, gravityStrength);
                          }}
                          className={`px-2 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                              : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#3F3C36]">
                    2. Space-Time Coupling Law
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {LAW_OPTIONS.map((opt) => {
                      const active = law === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`spacetime-law-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => {
                            setLaw(opt.id);
                            if (simRef.current) simRef.current.law = opt.id;
                          }}
                          className={`flex flex-col gap-0.5 px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#FFFFFF] border-[#181C22]'
                              : 'bg-[#EFECE4] border-[#D8D3C7] hover:bg-[#E8E4DA]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#181C22]">
                              {opt.label}
                            </span>
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: opt.accent }}
                            />
                          </div>
                          <span className="text-[11px] text-[#666158] leading-snug">
                            {opt.summary}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#EFECE4] border border-[#D8D3C7] rounded-lg p-3">
                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">Signal Speed c</span>
                      <span className="font-bold text-[#181C22] tabular-nums">
                        {speedC.toFixed(2)} c
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.45}
                      max={1.55}
                      step={0.05}
                      value={speedC}
                      onChange={(e) => {
                        const nextC = parseFloat(e.target.value);
                        setSpeedC(nextC);
                        if (simRef.current) simRef.current.speedC = nextC;
                      }}
                      className="accent-[#295CE0] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">
                        Mass Time Dilation
                      </span>
                      <span className="font-bold text-[#181C22] tabular-nums">
                        {Math.round(gravityStrength * 100)}% · {metrics.avgDilation.toFixed(2)}× rate
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={gravityStrength}
                      onChange={(e) => {
                        const nextG = parseFloat(e.target.value);
                        setGravityStrength(nextG);
                        if (simRef.current) {
                          updateSpacetimeGravity(simRef.current, nextG);
                          paintCausal();
                          syncCausalMetrics();
                        }
                      }}
                      className="accent-[#7A3EC4] cursor-pointer"
                    />
                  </label>
                </div>

                <div className="border-y border-[#DDD7C9] py-2.5 grid grid-cols-3 gap-3 text-xs">
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">
                      Timelike (Causal)
                    </span>
                    <span
                      data-testid="spacetime-timelike"
                      className="font-mono font-bold text-[#128567] tabular-nums"
                    >
                      {metrics.timelikeCount} pairs
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">
                      Lightlike (Horizon)
                    </span>
                    <span className="font-mono font-bold text-[#295CE0] tabular-nums">
                      {metrics.lightlikeCount} pairs
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">
                      Spacelike (Apart)
                    </span>
                    <span className="font-mono font-bold text-[#666158] tabular-nums">
                      {metrics.spacelikeCount} pairs
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="project-spacetime-btn"
                  onClick={() => {
                    const sim = simRef.current;
                    if (!sim) return;
                    const bits = extractSpacetimeBitfield(sim);
                    const seedLabel =
                      SEED_OPTIONS.find((s) => s.id === seedKind)?.label ?? seedKind;
                    onProjectBitfield(
                      bits,
                      `Projected Spacetime Slice (${seedLabel} · t=${sim.tick})`,
                      '#295CE0'
                    );
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#295CE0] hover:bg-[#1E47B5] rounded-lg transition-colors cursor-pointer"
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                  <span>Spacetime Slice → Grid</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: WAVEFRONT & DIFFUSION CURVE IMAGE RENDERER */}
        {tab === 'render' && (
          <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[292px_1fr] gap-6">
            {/* Left Zone: Live Geometry-Grown Render Canvas + Freehand Drawing + Upload & Scene Selector */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Wavefront canvas tool"
                  className="flex items-center p-0.5 bg-[#E6E2D7] rounded-sm border border-[#D0C9BA]"
                >
                  <button
                    type="button"
                    data-testid="render-tool-draw"
                    aria-pressed={renderTool === 'draw'}
                    onClick={() => setRenderTool('draw')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      renderTool === 'draw'
                        ? 'bg-[#181C22] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Draw</span>
                  </button>
                  <button
                    type="button"
                    data-testid="render-tool-light"
                    aria-pressed={renderTool === 'light'}
                    onClick={() => setRenderTool('light')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      renderTool === 'light'
                        ? 'bg-[#181C22] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Light</span>
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="render-curves-toggle"
                    aria-pressed={showCurves}
                    onClick={() => {
                      setShowSource(false);
                      setShowCurves((v) => !v);
                    }}
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-sm border transition-colors cursor-pointer ${
                      showCurves && !showSource
                        ? 'bg-[#FFFFFF] text-[#295CE0] border-[#295CE0]'
                        : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                    }`}
                  >
                    Curves
                  </button>
                  <button
                    type="button"
                    data-testid="render-source-toggle"
                    aria-pressed={showSource}
                    onClick={() => setShowSource((v) => !v)}
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-sm border transition-colors cursor-pointer ${
                      showSource
                        ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                        : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                    }`}
                  >
                    Source
                  </button>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleRenderImageUpload(file);
                }}
                className={`w-[268px] h-[268px] mx-auto bg-[#FFFFFF] border rounded-lg p-1 flex items-center justify-center transition-colors ${
                  dragOver ? 'border-[#295CE0] bg-[#EEF3FF]' : 'border-[#D5CFC2]'
                }`}
              >
                <canvas
                  ref={renderCanvasRef}
                  width={GRID_SIZE}
                  height={GRID_SIZE}
                  data-testid="spacetime-render-canvas"
                  aria-label="Spacetime diffusion and wavefront global illumination render canvas"
                  onPointerDown={handleRenderPointerDown}
                  onPointerMove={handleRenderPointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  className="w-[256px] h-[256px] block cursor-crosshair touch-none"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="render-play-btn"
                  onClick={() => setRenderRunning((r) => !r)}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-md transition-colors cursor-pointer"
                >
                  {renderRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{renderRunning ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  data-testid="render-regrow-btn"
                  onClick={() => {
                    setRenderRunning(true);
                    resetRenderState({ warmupTicks: 1 });
                  }}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#295CE0] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#295CE0] rounded-md transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regrow</span>
                </button>
                <button
                  type="button"
                  data-testid="render-clear-lights-btn"
                  onClick={() => {
                    if (!renderRef.current) return;
                    clearLightSources(renderRef.current);
                    paintRender();
                    syncRenderMetrics();
                  }}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Lights</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="render-upload-btn"
                onClick={() => uploadInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Recreate Any Uploaded Image</span>
              </button>

              {uploadError && (
                <p className="text-[11px] font-medium text-[#C9522B]">{uploadError}</p>
              )}

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[#666158]">
                  Geometry Source · {renderSourceName}
                </span>
                <div className="grid grid-cols-5 gap-1">
                  {RENDER_SCENES.map((sc) => {
                    const active = !customRenderGray && renderScene === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-testid={`render-scene-${sc.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setCustomRenderGray(null);
                          setCustomRenderRGB(null);
                          setRenderScene(sc.id);
                          setRenderSourceName(sc.title);
                          setShowSource(false);
                          setUploadError(null);
                          setRenderRunning(true);
                          if (sc.id === 'blank') setRenderTool('draw');
                          resetRenderState({
                            scene: sc.id,
                            gray: null,
                            rgb: null,
                            label: sc.title,
                            warmupTicks: sc.id === 'blank' ? 2 : 8,
                          });
                        }}
                        className={`px-1 py-1.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                            : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Zone: Geometry-to-Render Pipeline, Light Palette, Sliders & Metrics */}
            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-4">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#6B665C]">
                      Sparse Geometry Input → Pixels Grown Over Time
                    </span>
                    <div className="flex items-baseline gap-2.5">
                      <span
                        data-testid="render-curve-pct"
                        className="text-2xl font-bold font-mono tabular-nums text-[#181C22]"
                      >
                        {renderMetrics.curvePercent.toFixed(1)}% curves
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#128567] font-semibold">
                        {renderMetrics.grownPercent.toFixed(1)}% synthesized
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-xs font-medium text-[#6B665C]">
                      Diffusion Fidelity (t = {renderMetrics.tick})
                    </span>
                    <span
                      data-testid="render-fidelity"
                      className="text-sm font-bold font-mono tabular-nums text-[#295CE0]"
                    >
                      {renderMetrics.fidelityPct.toFixed(1)}% match to source
                    </span>
                  </div>
                </div>

                {/* 1. Render Pipeline Mode */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#3F3C36]">
                    1. Spacetime Render Pipeline
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {RENDER_MODES.map((opt) => {
                      const active = renderMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`render-mode-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => {
                            setRenderMode(opt.id);
                            if (renderRef.current) {
                              renderRef.current.mode = opt.id;
                              paintRender();
                            }
                          }}
                          className={`flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#FFFFFF] border-[#181C22]'
                              : 'bg-[#EFECE4] border-[#D8D3C7] hover:bg-[#E8E4DA]'
                          }`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-semibold text-[#181C22]">
                              {opt.label}
                            </span>
                            <span className="text-[11px] text-[#666158] truncate">
                              {opt.summary}
                            </span>
                          </div>
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: opt.accent }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Click-to-Place Causal Light Palette */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#3F3C36]">
                    2. Causal Light Emitter Color (Click Canvas to Drop)
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LIGHT_TINTS.map((tint) => {
                      const active = lightTint === tint.id;
                      return (
                        <button
                          key={tint.id}
                          type="button"
                          data-testid={`render-tint-${tint.id}`}
                          aria-pressed={active}
                          onClick={() => setLightTint(tint.id)}
                          className={`flex items-center justify-center gap-2 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                              : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: tint.swatch }}
                          />
                          <span>{tint.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Radiance Speed & Bounce Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#EFECE4] border border-[#D8D3C7] rounded-lg p-3">
                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">
                        Wavefront Speed c
                      </span>
                      <span className="font-bold text-[#181C22] tabular-nums">
                        {renderSpeed.toFixed(2)} c
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={renderSpeed}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setRenderSpeed(v);
                        if (renderRef.current) renderRef.current.lightSpeed = v;
                      }}
                      className="accent-[#295CE0] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">
                        Indirect Bounce Glow
                      </span>
                      <span className="font-bold text-[#181C22] tabular-nums">
                        {Math.round(bounceStrength * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={bounceStrength}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setBounceStrength(v);
                        if (renderRef.current) renderRef.current.bounceStrength = v;
                      }}
                      className="accent-[#D97A28] cursor-pointer"
                    />
                  </label>
                </div>

                {/* Render Telemetry */}
                <div className="border-y border-[#DDD7C9] py-2.5 grid grid-cols-3 gap-3 text-xs">
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">
                      Sparse Curve Bits
                    </span>
                    <span className="font-mono font-bold text-[#181C22] tabular-nums">
                      {renderMetrics.curveBitCount.toLocaleString()} b
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">Active Lights</span>
                    <span
                      data-testid="render-lights-count"
                      className="font-mono font-bold text-[#D97A28] tabular-nums"
                    >
                      {renderMetrics.lightCount} emitters
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-medium text-[#6E695F]">
                      Illuminated Field
                    </span>
                    <span className="font-mono font-bold text-[#128567] tabular-nums">
                      {renderMetrics.litAreaPct.toFixed(0)}% lit
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="project-render-btn"
                  onClick={() => {
                    if (!renderRef.current) return;
                    const bits = exportRenderHalftoneBitfield(renderRef.current);
                    onProjectBitfield(
                      bits,
                      `Projected Wavefront Render (${renderSourceName} · t=${renderRef.current.tick})`,
                      '#295CE0'
                    );
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#295CE0] hover:bg-[#1E47B5] rounded-lg transition-colors cursor-pointer"
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                  <span>Render → 1-Bit Grid</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: REALISTIC 3D SPACETIME WATER FLOW (Three.js + GLSL Caustics/Refraction/Fresnel) */}
        {tab === 'water' && (
          <SpacetimeWater3D onProjectBitfield={onProjectBitfield} onClose={onClose} />
        )}

        {/* TAB 4: SPACETIME VOXEL EARTH (Realistic Earth Strata + AO + Coupled Water + Mining/Placing) */}
        {tab === 'voxel' && (
          <SpacetimeVoxel3D onProjectBitfield={onProjectBitfield} onClose={onClose} />
        )}
      </div>
    </div>
  );
};
