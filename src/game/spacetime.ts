import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import {
  ALL_BONE_GEOMETRIES,
  SUPERFORMULA_PRESETS,
  analyzeImageGeometry,
  evaluateSuperformula,
  generateTestScene256,
  synthesizeBoneCrisscross,
} from './imageGeometry';

export type SpacetimeLaw = 'light-cone' | 'bone-stress' | 'phase-vortex' | 'curvature-flow';
export type SpacetimeSeedKind = 'femur-truss' | 'gielis-star' | 'mythic-vortex' | 'live-grid';
export type MinkowskiRelation = 'timelike' | 'lightlike' | 'spacelike';

export interface CausalEventNode {
  id: number;
  x: number;
  y: number;
  bornTick: number;
  parentId: number | null;
  kind: 'impulse' | 'collision' | 'junction';
}

export interface CausalEdge {
  fromId: number;
  toId: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  dt: number;
  intervalSq: number;
}

export interface SpacetimeContext {
  // Channel 1: Spatial Geometry Layer (binary 0/1 structure + fixed structural waveguide scaffold)
  spaceBits: Uint8Array;
  scaffoldBits: Uint8Array;
  // Channel 2: Temporal Field Layer (wave amplitude, velocity/previous amplitude, causal age & local time dilation)
  waveCurr: Float32Array;
  wavePrev: Float32Array;
  causalAge: Int32Array; // tick when bit last ignited (-1 if untouched)
  dilationField: Float32Array; // local time-rate factor in [0.35, 1.0] bent by geometric mass density
  // Channel 3: Relational Causal Web + Minkowski Worldline Cross-Section (X vs T)
  tick: number;
  speedC: number; // max causal speed in grid cells per tick (0.45 .. 1.0 scaled for CFL stability, displayed as 0.5c..2.0c)
  gravityStrength: number; // 0 .. 1: how strongly dense spatial geometry slows local time
  law: SpacetimeLaw;
  seedKind: SpacetimeSeedKind;
  probeY: number; // horizontal spatial slice Y tracked in the X-T Minkowski Worldline diagram
  worldlineWidth: number;
  worldlineRows: number;
  worldlineBuffer: Uint8Array; // worldlineRows * GRID_SIZE intensity (0..255)
  events: CausalEventNode[];
  causalEdges: CausalEdge[];
  nextEventId: number;
}

export interface SpacetimeMetrics {
  tick: number;
  activeWaveBits: number;
  scaffoldBitCount: number;
  eventCount: number;
  causalEdgeCount: number;
  timelikeCount: number;
  lightlikeCount: number;
  spacelikeCount: number;
  avgDilation: number;
}

export const WORLDLINE_ROWS = 96;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Pure Minkowski interval classification:
 * s^2 = (c * dt)^2 - (dx^2 + dy^2)
 *   > 0  => timelike (causally reachable inside the light cone)
 *   ~ 0  => lightlike (on the causal wavefront)
 *   < 0  => spacelike (outside the light cone / causally separated)
 */
export function classifyMinkowskiInterval(
  dx: number,
  dy: number,
  dt: number,
  speedC: number
): { relation: MinkowskiRelation; intervalSq: number } {
  const cdt = speedC * dt;
  const r2 = dx * dx + dy * dy;
  const intervalSq = cdt * cdt - r2;
  const lightBand = Math.max(1.5, 2.2 * Math.abs(cdt) + 1.5);
  if (Math.abs(intervalSq) <= lightBand) {
    return { relation: 'lightlike', intervalSq };
  }
  return {
    relation: intervalSq > 0 ? 'timelike' : 'spacelike',
    intervalSq,
  };
}

/**
 * Builds a 256x256 spatial geometry scaffold from our earlier geometric discoveries.
 */
export function buildDiscoverySeed(
  kind: SpacetimeSeedKind,
  liveGrid?: Uint8Array
): Uint8Array {
  if (kind === 'live-grid' && liveGrid && liveGrid.length === TOTAL_BITS) {
    const copy = new Uint8Array(TOTAL_BITS);
    copy.set(liveGrid);
    return copy;
  }

  if (kind === 'femur-truss') {
    const gray = generateTestScene256('femur');
    const analysis = analyzeImageGeometry(gray, 0.65);
    const bone = synthesizeBoneCrisscross(analysis, ALL_BONE_GEOMETRIES);
    return bone.trussMask;
  }

  if (kind === 'gielis-star') {
    const preset =
      SUPERFORMULA_PRESETS.find((p) => p.id === 'star5') ?? SUPERFORMULA_PRESETS[0];
    const evalRes = evaluateSuperformula(preset.params, 220);
    // Add radial structural spokes from the central hub to the 5 star tips so causal stress guides cleanly
    const bits = new Uint8Array(evalRes.bitfield256);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      for (let r = 0; r <= 88; r++) {
        const x = clamp(Math.round(128 + Math.cos(a) * r), 0, GRID_SIZE - 1);
        const y = clamp(Math.round(128 + Math.sin(a) * r), 0, GRID_SIZE - 1);
        bits[y * GRID_SIZE + x] = 1;
      }
    }
    return bits;
  }

  // 'mythic-vortex': dual Archimedean spiral connected through center + outer resonant triangle cavity
  const bits = new Uint8Array(TOTAL_BITS);
  const cx = 128;
  const cy = 128;
  for (let arm = 0; arm < 2; arm++) {
    const phase = arm * Math.PI;
    for (let step = 0; step < 520; step++) {
      const theta = step * 0.055;
      const r = theta * 3.4;
      if (r > 106) break;
      const x = clamp(Math.round(cx + Math.cos(theta + phase) * r), 1, GRID_SIZE - 2);
      const y = clamp(Math.round(cy + Math.sin(theta + phase) * r), 1, GRID_SIZE - 2);
      bits[y * GRID_SIZE + x] = 1;
      bits[y * GRID_SIZE + x + 1] = 1;
    }
  }
  // Outer resonant triangle cavity
  const verts = [
    { x: 128, y: 26 },
    { x: 218, y: 196 },
    { x: 38, y: 196 },
  ];
  for (let e = 0; e < 3; e++) {
    const a = verts[e];
    const b = verts[(e + 1) % 3];
    const steps = 220;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = clamp(Math.round(a.x + (b.x - a.x) * t), 1, GRID_SIZE - 2);
      const y = clamp(Math.round(a.y + (b.y - a.y) * t), 1, GRID_SIZE - 2);
      bits[y * GRID_SIZE + x] = 1;
    }
  }
  return bits;
}

/**
 * Computes local gravitational time-dilation factor from spatial geometric mass density.
 * Dense structural hubs slow local proper time (lower c_local), bending light cones around mass.
 */
export function computeDilationField(
  scaffoldBits: Uint8Array,
  gravityStrength: number
): Float32Array {
  const dilation = new Float32Array(TOTAL_BITS);
  if (gravityStrength <= 0.001) {
    dilation.fill(1.0);
    return dilation;
  }

  // Fast integral image (summed area table) over 9x9 local neighborhood (radius 4)
  const sat = new Int32Array((GRID_SIZE + 1) * (GRID_SIZE + 1));
  const stride = GRID_SIZE + 1;
  for (let y = 1; y <= GRID_SIZE; y++) {
    let rowSum = 0;
    const srcRow = (y - 1) * GRID_SIZE;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= GRID_SIZE; x++) {
      rowSum += scaffoldBits[srcRow + (x - 1)];
      sat[dstRow + x] = sat[prevRow + x] + rowSum;
    }
  }

  const rad = 4;
  for (let y = 0; y < GRID_SIZE; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(GRID_SIZE - 1, y + rad);
    const rowOff = y * GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(GRID_SIZE - 1, x + rad);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        sat[(y1 + 1) * stride + (x1 + 1)] -
        sat[y0 * stride + (x1 + 1)] -
        sat[(y1 + 1) * stride + x0] +
        sat[y0 * stride + x0];
      const density = sum / area; // 0..1
      // Dense geometry bends local time rate down toward 0.38
      dilation[rowOff + x] = clamp(1.0 - gravityStrength * Math.min(1, density * 1.9) * 0.62, 0.38, 1.0);
    }
  }
  return dilation;
}

export function createSpacetimeContext(options: {
  seedKind?: SpacetimeSeedKind;
  law?: SpacetimeLaw;
  speedC?: number;
  gravityStrength?: number;
  liveGrid?: Uint8Array;
  initialImpulse?: boolean;
}): SpacetimeContext {
  const seedKind = options.seedKind ?? 'femur-truss';
  const law = options.law ?? 'light-cone';
  const speedC = clamp(options.speedC ?? 1.0, 0.4, 1.8);
  const gravityStrength = clamp(options.gravityStrength ?? 0.55, 0, 1);

  const scaffoldBits = buildDiscoverySeed(seedKind, options.liveGrid);
  const spaceBits = new Uint8Array(scaffoldBits);
  const waveCurr = new Float32Array(TOTAL_BITS);
  const wavePrev = new Float32Array(TOTAL_BITS);
  const causalAge = new Int32Array(TOTAL_BITS).fill(-1);
  const dilationField = computeDilationField(scaffoldBits, gravityStrength);
  const worldlineBuffer = new Uint8Array(WORLDLINE_ROWS * GRID_SIZE);

  // Pick a meaningful default probeY crossing the richest geometric zone
  const probeY = seedKind === 'femur-truss' ? 116 : 128;

  const ctx: SpacetimeContext = {
    spaceBits,
    scaffoldBits,
    waveCurr,
    wavePrev,
    causalAge,
    dilationField,
    tick: 0,
    speedC,
    gravityStrength,
    law,
    seedKind,
    probeY,
    worldlineWidth: GRID_SIZE,
    worldlineRows: WORLDLINE_ROWS,
    worldlineBuffer,
    events: [],
    causalEdges: [],
    nextEventId: 1,
  };

  if (options.initialImpulse !== false) {
    if (seedKind === 'femur-truss') {
      // Seed femoral head + knee condyle as spacelike-separated origins, plus a neck relay after warmup
      injectCausalEvent(ctx, 84, 58, 'impulse');
      injectCausalEvent(ctx, 134, 212, 'impulse');
    } else if (seedKind === 'gielis-star') {
      injectCausalEvent(ctx, 128, 128, 'impulse');
    } else {
      injectCausalEvent(ctx, 128, 128, 'impulse');
    }
  }

  recordWorldlineSlice(ctx);
  return ctx;
}

/**
 * Injects a localized causal event at (x, y, currentTick) into the Spacetime Context.
 * Automatically links it to the nearest past event whose light cone already reached (x, y).
 */
export function injectCausalEvent(
  ctx: SpacetimeContext,
  x: number,
  y: number,
  kind: CausalEventNode['kind'] = 'impulse'
): CausalEventNode {
  const gx = clamp(Math.round(x), 3, GRID_SIZE - 4);
  const gy = clamp(Math.round(y), 3, GRID_SIZE - 4);

  // Find the most recent past event whose Minkowski light cone encloses (gx, gy, ctx.tick)
  let parent: CausalEventNode | null = null;
  let parentIntervalSq = -1;
  for (let i = ctx.events.length - 1; i >= 0; i--) {
    const cand = ctx.events[i];
    const dt = ctx.tick - cand.bornTick;
    if (dt <= 0) continue;
    const dx = gx - cand.x;
    const dy = gy - cand.y;
    const { relation, intervalSq } = classifyMinkowskiInterval(dx, dy, dt, ctx.speedC);
    if (relation === 'timelike' || relation === 'lightlike') {
      parent = cand;
      parentIntervalSq = intervalSq;
      break;
    }
  }

  const node: CausalEventNode = {
    id: ctx.nextEventId++,
    x: gx,
    y: gy,
    bornTick: ctx.tick,
    parentId: parent ? parent.id : null,
    kind,
  };

  ctx.events.push(node);
  if (ctx.events.length > 24) {
    ctx.events.shift();
  }

  if (parent) {
    ctx.causalEdges.push({
      fromId: parent.id,
      toId: node.id,
      x0: parent.x,
      y0: parent.y,
      x1: node.x,
      y1: node.y,
      dt: ctx.tick - parent.bornTick,
      intervalSq: parentIntervalSq,
    });
    if (ctx.causalEdges.length > 36) {
      ctx.causalEdges.shift();
    }
  }

  // Stamp crisp causal wave impulse into the temporal channel (compact radius <= 4 cells for vivid visibility while respecting finite c)
  const rad = kind === 'impulse' ? 4 : 2;
  const r2Max = rad * rad;
  const sigma2 = kind === 'impulse' ? 6.5 : 2.2;
  const gain = kind === 'impulse' ? 1.35 : 0.95;
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const r2 = dx * dx + dy * dy;
      if (r2 > r2Max) continue;
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 1 || nx >= GRID_SIZE - 1 || ny < 1 || ny >= GRID_SIZE - 1) continue;
      const idx = ny * GRID_SIZE + nx;
      const amp = gain * Math.exp(-r2 / sigma2);
      ctx.waveCurr[idx] = clamp(ctx.waveCurr[idx] + amp, -1.5, 1.5);
      ctx.wavePrev[idx] = clamp(ctx.wavePrev[idx] + amp * 0.42, -1.5, 1.5);
      ctx.causalAge[idx] = ctx.tick;
      ctx.spaceBits[idx] = 1;
    }
  }

  return node;
}

export function updateSpacetimeGravity(ctx: SpacetimeContext, gravityStrength: number): void {
  ctx.gravityStrength = clamp(gravityStrength, 0, 1);
  ctx.dilationField = computeDilationField(ctx.scaffoldBits, ctx.gravityStrength);
}

/**
 * Draws a continuous spacetime trajectory stroke into the Spatial Channel (scaffoldBits)
 * while simultaneously igniting a moving causal wavefront along the pen's path!
 */
export function stampSpacetimeStroke(
  ctx: SpacetimeContext,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 1.5));
  let stamped = 0;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = clamp(Math.round(x0 + dx * t), 2, GRID_SIZE - 3);
    const cy = clamp(Math.round(y0 + dy * t), 2, GRID_SIZE - 3);
    const idx = cy * GRID_SIZE + cx;

    if (ctx.scaffoldBits[idx] === 0) {
      ctx.scaffoldBits[idx] = 1;
      stamped++;
    }
    ctx.spaceBits[idx] = 1;
    ctx.causalAge[idx] = ctx.tick;
    ctx.waveCurr[idx] = clamp(ctx.waveCurr[idx] + 0.85, -1.5, 1.5);
    ctx.wavePrev[idx] = clamp(ctx.wavePrev[idx] + 0.35, -1.5, 1.5);
  }

  // Drop a linked causal breadcrumb node if far enough from the previous event
  const endX = clamp(Math.round(x1), 3, GRID_SIZE - 4);
  const endY = clamp(Math.round(y1), 3, GRID_SIZE - 4);
  const lastEv = ctx.events[ctx.events.length - 1];
  if (!lastEv || Math.hypot(lastEv.x - endX, lastEv.y - endY) >= 22) {
    injectCausalEvent(ctx, endX, endY, 'junction');
  }

  if (stamped > 0 && ctx.gravityStrength > 0.01) {
    ctx.dilationField = computeDilationField(ctx.scaffoldBits, ctx.gravityStrength);
  }
  return stamped;
}

function recordWorldlineSlice(ctx: SpacetimeContext): void {
  const rowBytes = GRID_SIZE;
  // Scroll existing rows up by 1 so bottom row is always the present tick t
  ctx.worldlineBuffer.copyWithin(0, rowBytes);
  const dstBase = (ctx.worldlineRows - 1) * rowBytes;
  const srcBase = clamp(ctx.probeY, 0, GRID_SIZE - 1) * GRID_SIZE;

  for (let x = 0; x < GRID_SIZE; x++) {
    const idx = srcBase + x;
    const w = Math.abs(ctx.waveCurr[idx]);
    const scaffold = ctx.scaffoldBits[idx];
    // Encode wave energy prominently (80..255), subtle scaffold trace (36) when quiet
    const val =
      w > 0.08
        ? clamp(Math.round(70 + w * 185), 0, 255)
        : scaffold === 1
          ? 38
          : 0;
    ctx.worldlineBuffer[dstBase + x] = val;
  }
}

/**
 * Advances the Spacetime Context by 1 proper tick.
 * Spatial geometry (scaffoldBits) and Temporal field (waveCurr/wavePrev/causalAge) stay separate
 * channels coupled dynamically by the chosen geometric law.
 */
export function stepSpacetime(ctx: SpacetimeContext): void {
  const nextWave = new Float32Array(TOTAL_BITS);
  const { waveCurr, wavePrev, scaffoldBits, dilationField, spaceBits, causalAge, law } = ctx;
  const nextTick = ctx.tick + 1;

  // CFL-stable relativistic wave speed coefficient (strictly <= 0.495 so 2D finite-difference wave is 100% stable)
  const baseSpeed = clamp(ctx.speedC * 0.44, 0.16, 0.69);
  const baseC2 = baseSpeed * baseSpeed;

  let peakCollisionAmp = 0;
  let peakCollisionX = -1;
  let peakCollisionY = -1;

  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      const cur = waveCurr[idx];
      const prev = wavePrev[idx];
      const nL = waveCurr[idx - 1];
      const nR = waveCurr[idx + 1];
      const nU = waveCurr[idx - GRID_SIZE];
      const nD = waveCurr[idx + GRID_SIZE];
      const laplacian = nL + nR + nU + nD - 4 * cur;

      // Local speed of light c_local bent by geometric mass dilation
      const dilation = dilationField[idx];
      const c2Local = baseC2 * dilation * dilation;
      let val = 0;

      if (law === 'light-cone') {
        // Pure relativistic 2D wave with subtle waveguide reflection off geometric scaffold walls
        const damping = scaffoldBits[idx] === 1 ? 0.992 : 0.986;
        val = (2 * cur - prev + c2Local * laplacian) * damping;
        // Geometric edges softly scatter a small secondary echo when hit by a wavefront
        if (scaffoldBits[idx] === 1 && Math.abs(laplacian) > 0.25) {
          val += laplacian * 0.035;
        }
      } else if (law === 'bone-stress') {
        // Wolff's Law causal stress waveguide: waves propagate rapidly along struts & damp smoothly in empty marrow
        const onBone =
          scaffoldBits[idx] === 1 ||
          scaffoldBits[idx - 1] === 1 ||
          scaffoldBits[idx + 1] === 1 ||
          scaffoldBits[idx - GRID_SIZE] === 1 ||
          scaffoldBits[idx + GRID_SIZE] === 1;
        if (onBone) {
          val = (2 * cur - prev + Math.min(0.47, c2Local * 1.18) * laplacian) * 0.995;
        } else {
          val = (cur * 0.78 + laplacian * 0.1) * 0.86;
        }
      } else if (law === 'phase-vortex') {
        // Phase-space rotational advection + wave coupling (twist angle around center couples space & momentum)
        const rx = x - 128;
        const ry = y - 128;
        const rLen = Math.hypot(rx, ry) || 1;
        // Tangential unit vector (-ry/r, rx/r)
        const tx = -ry / rLen;
        const ty = rx / rLen;
        const gradX = (nR - nL) * 0.5;
        const gradY = (nD - nU) * 0.5;
        const swirlAdvect = (tx * gradX + ty * gradY) * 0.14 * dilation;
        const damping = 0.988;
        val = (2 * cur - prev + c2Local * laplacian) * damping - swirlAdvect;
        if (scaffoldBits[idx] === 1) {
          val += Math.sin(nextTick * 0.14 + (rx + ry) * 0.05) * 0.025;
        }
      } else {
        // 'curvature-flow': Ricci-like mean curvature + nonlinear soliton pulse along high-curvature corners
        const diagSum =
          waveCurr[idx - GRID_SIZE - 1] +
          waveCurr[idx - GRID_SIZE + 1] +
          waveCurr[idx + GRID_SIZE - 1] +
          waveCurr[idx + GRID_SIZE + 1];
        const isoLaplacian = (nL + nR + nU + nD) * 0.2 + diagSum * 0.05 - cur;
        // High geometric mass density bends wavefronts into standing harmonic rings
        const harmonicRestore = scaffoldBits[idx] === 1 ? -0.028 * cur : -0.004 * cur;
        val = (2 * cur - prev + Math.min(0.46, c2Local * 1.25) * (isoLaplacian * 4) + harmonicRestore) * 0.989;
      }

      val = clamp(val, -1.5, 1.5);
      nextWave[idx] = val;

      const absV = Math.abs(val);
      if (absV > 0.14) {
        causalAge[idx] = nextTick;
        spaceBits[idx] = 1;
        // Detect sharp constructive interference collisions on geometric scaffold nodes
        if (
          scaffoldBits[idx] === 1 &&
          absV > 0.36 &&
          absV > peakCollisionAmp &&
          nextTick % 7 === 0
        ) {
          peakCollisionAmp = absV;
          peakCollisionX = x;
          peakCollisionY = y;
        }
      } else {
        spaceBits[idx] = scaffoldBits[idx];
      }
    }
  }

  ctx.wavePrev = waveCurr;
  ctx.waveCurr = nextWave;
  ctx.tick = nextTick;

  // Automatically record prominent wave-on-geometry collision events into the Causal Web
  if (peakCollisionX >= 0 && peakCollisionY >= 0) {
    const tooClose = ctx.events.some(
      (ev) =>
        Math.hypot(ev.x - peakCollisionX, ev.y - peakCollisionY) < 18 &&
        nextTick - ev.bornTick < 24
    );
    if (!tooClose) {
      let parent: CausalEventNode | null = null;
      let parentIntervalSq = 0;
      for (let i = ctx.events.length - 1; i >= 0; i--) {
        const cand = ctx.events[i];
        const dt = nextTick - cand.bornTick;
        if (dt <= 0) continue;
        const { relation, intervalSq } = classifyMinkowskiInterval(
          peakCollisionX - cand.x,
          peakCollisionY - cand.y,
          dt,
          ctx.speedC
        );
        if (relation === 'timelike' || relation === 'lightlike') {
          parent = cand;
          parentIntervalSq = intervalSq;
          break;
        }
      }
      const ev: CausalEventNode = {
        id: ctx.nextEventId++,
        x: peakCollisionX,
        y: peakCollisionY,
        bornTick: nextTick,
        parentId: parent ? parent.id : null,
        kind: 'collision',
      };
      ctx.events.push(ev);
      if (ctx.events.length > 24) ctx.events.shift();
      if (parent) {
        ctx.causalEdges.push({
          fromId: parent.id,
          toId: ev.id,
          x0: parent.x,
          y0: parent.y,
          x1: ev.x,
          y1: ev.y,
          dt: nextTick - parent.bornTick,
          intervalSq: parentIntervalSq,
        });
        if (ctx.causalEdges.length > 36) ctx.causalEdges.shift();
      }
    }
  }

  recordWorldlineSlice(ctx);
}

/**
 * Computes real-time Minkowski & causal context metrics across all events and cells.
 */
export function computeSpacetimeMetrics(ctx: SpacetimeContext): SpacetimeMetrics {
  let activeWaveBits = 0;
  let scaffoldBitCount = 0;
  let dilationSum = 0;

  for (let i = 0; i < TOTAL_BITS; i++) {
    if (Math.abs(ctx.waveCurr[i]) > 0.14) activeWaveBits++;
    scaffoldBitCount += ctx.scaffoldBits[i];
    dilationSum += ctx.dilationField[i];
  }

  // Classify pairwise Minkowski causal relationships between all recorded events
  let timelikeCount = 0;
  let lightlikeCount = 0;
  let spacelikeCount = 0;
  for (let i = 0; i < ctx.events.length; i++) {
    for (let j = i + 1; j < ctx.events.length; j++) {
      const a = ctx.events[i];
      const b = ctx.events[j];
      const { relation } = classifyMinkowskiInterval(
        b.x - a.x,
        b.y - a.y,
        Math.abs(b.bornTick - a.bornTick),
        ctx.speedC
      );
      if (relation === 'timelike') timelikeCount++;
      else if (relation === 'lightlike') lightlikeCount++;
      else spacelikeCount++;
    }
  }

  return {
    tick: ctx.tick,
    activeWaveBits,
    scaffoldBitCount,
    eventCount: ctx.events.length,
    causalEdgeCount: ctx.causalEdges.length,
    timelikeCount,
    lightlikeCount,
    spacelikeCount,
    avgDilation: dilationSum / TOTAL_BITS,
  };
}

/**
 * Extracts a crisp 256x256 binary 0/1 bitfield combining spatial scaffold + active causal wavefronts,
 * ready to project directly onto Bitform's live board for form scanning or compression.
 */
export function extractSpacetimeBitfield(ctx: SpacetimeContext): Uint8Array {
  const out = new Uint8Array(TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    out[i] = ctx.scaffoldBits[i] === 1 || Math.abs(ctx.waveCurr[i]) > 0.16 ? 1 : 0;
  }
  return out;
}
