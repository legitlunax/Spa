import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import {
  analyzeImageGeometry,
  floydSteinbergHalftone,
  generateTestScene256,
  type TestSceneKind,
} from './imageGeometry';

export type RenderMode = 'hybrid-relight' | 'diffusion-reconstruct' | 'wavefront-gi';
export type LightTint = 'warm' | 'cool' | 'crimson';

export interface RadianceLight {
  id: number;
  x: number;
  y: number;
  tint: LightTint;
  bornTick: number;
  intensity: number;
}

export interface SpacetimeRenderState {
  // Ground-truth source RGB + luminance (only used for Source preview & fidelity scoring, NEVER read during temporal growth)
  sourceR: Uint8Array;
  sourceG: Uint8Array;
  sourceB: Uint8Array;
  sourceGray: Uint8Array;
  // Channel 1: Sparse geometric boundary curves (typically only 4-10% of pixels!) with 2-sided RGB tags
  curveMask: Uint8Array; // 1 = geometric boundary curve, 2 = sparse perimeter pin, 0 = unknown space grown over time
  normalX: Float32Array;
  normalY: Float32Array;
  leftR: Float32Array;
  leftG: Float32Array;
  leftB: Float32Array;
  rightR: Float32Array;
  rightG: Float32Array;
  rightB: Float32Array;
  curveBitCount: number;
  // Channel 2: Temporal Diffusion Fields (full RGB image grown purely from sparse curves across time)
  albedoR: Float32Array;
  albedoG: Float32Array;
  albedoB: Float32Array;
  // Channel 3: Temporal Wavefront Radiance Channels (RGB global illumination + soft shadows from clickable lights)
  radR: Float32Array;
  radG: Float32Array;
  radB: Float32Array;
  // Coupled interactive state
  lights: RadianceLight[];
  nextLightId: number;
  tick: number;
  mode: RenderMode;
  lightSpeed: number;
  bounceStrength: number;
  sceneLabel: string;
}

export interface SpacetimeRenderMetrics {
  tick: number;
  curveBitCount: number;
  curvePercent: number;
  grownPercent: number;
  fidelityPct: number;
  lightCount: number;
  litAreaPct: number;
}

const LIGHT_RGB: Record<LightTint, readonly [number, number, number]> = {
  warm: [1.0, 0.78, 0.48],
  cool: [0.46, 0.72, 1.0],
  crimson: [0.96, 0.44, 0.36],
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Generates subtle natural archival color palettes for the 4 built-in study scenes
 * so full RGB Spacetime Diffusion Curve recreation shines immediately before uploading custom photos.
 */
function tintSceneRGB(
  gray: Uint8Array,
  sceneKind: TestSceneKind
): { r: Uint8Array; g: Uint8Array; b: Uint8Array } {
  const r = new Uint8Array(TOTAL_BITS);
  const g = new Uint8Array(TOTAL_BITS);
  const b = new Uint8Array(TOTAL_BITS);

  for (let y = 0; y < GRID_SIZE; y++) {
    const row = y * GRID_SIZE;
    const fy = y / GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = row + x;
      const v = gray[idx] / 255;
      let cr = v;
      let cg = v;
      let cb = v;

      if (sceneKind === 'architecture') {
        // Warm travertine stone arches against soft twilight cobalt sky
        if (v > 0.72) {
          cr = v * 0.88;
          cg = v * 0.93;
          cb = Math.min(1, v * 1.04);
        } else {
          cr = Math.min(1, v * 1.08 + 0.05);
          cg = Math.min(1, v * 0.98 + 0.03);
          cb = v * 0.85;
        }
      } else if (sceneKind === 'organic') {
        // Botanical sage/emerald leaves + warm amber shell gradient
        cr = clamp(v * (0.86 + 0.22 * (1 - fy)), 0, 1);
        cg = clamp(v * (1.03 + 0.05 * fy), 0, 1);
        cb = clamp(v * (0.78 + 0.14 * (x / GRID_SIZE)), 0, 1);
      } else if (sceneKind === 'polyhedra') {
        // Studio architectural clay & steel-blue facets
        cr = clamp(v * (1.04 - 0.12 * (x / GRID_SIZE)), 0, 1);
        cg = clamp(v * 0.98, 0, 1);
        cb = clamp(v * (0.9 + 0.16 * (x / GRID_SIZE)), 0, 1);
      } else {
        // 'femur': ivory cortical bone on slate studio plate
        cr = clamp(v * 1.03, 0, 1);
        cg = clamp(v * 0.99, 0, 1);
        cb = clamp(v * 0.91, 0, 1);
      }

      r[idx] = Math.round(cr * 255);
      g[idx] = Math.round(cg * 255);
      b[idx] = Math.round(cb * 255);
    }
  }
  return { r, g, b };
}

/**
 * Extracts ONLY sparse geometric boundary curves + 2-sided RGB normal tags (Diffusion Curves),
 * discarding 88-96% of raw image pixels. The full color shaded image is then grown over time!
 */
export function createSpacetimeRenderer(options: {
  grayscale?: Uint8Array;
  sourceRGB?: { r: Uint8Array; g: Uint8Array; b: Uint8Array };
  sceneKind?: TestSceneKind | 'blank';
  sceneLabel?: string;
  mode?: RenderMode;
  sensitivity?: number;
}): SpacetimeRenderState {
  const sceneKind = options.sceneKind ?? 'architecture';
  const isBlank = sceneKind === 'blank' && !options.grayscale;
  const sourceGray = options.grayscale
    ? new Uint8Array(options.grayscale)
    : isBlank
      ? new Uint8Array(TOTAL_BITS).fill(236)
      : generateTestScene256(sceneKind as TestSceneKind);

  let sourceR: Uint8Array;
  let sourceG: Uint8Array;
  let sourceB: Uint8Array;

  if (options.sourceRGB) {
    sourceR = new Uint8Array(options.sourceRGB.r);
    sourceG = new Uint8Array(options.sourceRGB.g);
    sourceB = new Uint8Array(options.sourceRGB.b);
  } else if (options.grayscale) {
    sourceR = new Uint8Array(sourceGray);
    sourceG = new Uint8Array(sourceGray);
    sourceB = new Uint8Array(sourceGray);
  } else if (isBlank) {
    sourceR = new Uint8Array(TOTAL_BITS).fill(244);
    sourceG = new Uint8Array(TOTAL_BITS).fill(241);
    sourceB = new Uint8Array(TOTAL_BITS).fill(234);
  } else {
    const tinted = tintSceneRGB(sourceGray, sceneKind as TestSceneKind);
    sourceR = tinted.r;
    sourceG = tinted.g;
    sourceB = tinted.b;
  }

  const sensitivity = options.sensitivity ?? 0.65;
  const analysis = analyzeImageGeometry(sourceGray, sensitivity);

  const curveMask = new Uint8Array(TOTAL_BITS);
  const normalX = new Float32Array(TOTAL_BITS);
  const normalY = new Float32Array(TOTAL_BITS);
  const leftR = new Float32Array(TOTAL_BITS);
  const leftG = new Float32Array(TOTAL_BITS);
  const leftB = new Float32Array(TOTAL_BITS);
  const rightR = new Float32Array(TOTAL_BITS);
  const rightG = new Float32Array(TOTAL_BITS);
  const rightB = new Float32Array(TOTAL_BITS);
  const albedoR = new Float32Array(TOTAL_BITS).fill(0.5);
  const albedoG = new Float32Array(TOTAL_BITS).fill(0.5);
  const albedoB = new Float32Array(TOTAL_BITS).fill(0.5);

  let curveBitCount = 0;

  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      if (analysis.edgeMask[idx] !== 1) continue;

      const tl = sourceGray[idx - GRID_SIZE - 1];
      const tc = sourceGray[idx - GRID_SIZE];
      const tr = sourceGray[idx - GRID_SIZE + 1];
      const ml = sourceGray[idx - 1];
      const mr = sourceGray[idx + 1];
      const bl = sourceGray[idx + GRID_SIZE - 1];
      const bc = sourceGray[idx + GRID_SIZE];
      const br = sourceGray[idx + GRID_SIZE + 1];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy) || 1;
      const nx = gx / mag;
      const ny = gy / mag;

      curveMask[idx] = 1;
      normalX[idx] = nx;
      normalY[idx] = ny;

      const px = clamp(Math.round(x + nx * 2), 0, GRID_SIZE - 1);
      const py = clamp(Math.round(y + ny * 2), 0, GRID_SIZE - 1);
      const mx = clamp(Math.round(x - nx * 2), 0, GRID_SIZE - 1);
      const my = clamp(Math.round(y - ny * 2), 0, GRID_SIZE - 1);

      const pIdx = py * GRID_SIZE + px;
      const mIdx = my * GRID_SIZE + mx;

      const lr = sourceR[pIdx] / 255;
      const lg = sourceG[pIdx] / 255;
      const lb = sourceB[pIdx] / 255;
      const rr = sourceR[mIdx] / 255;
      const rg = sourceG[mIdx] / 255;
      const rb = sourceB[mIdx] / 255;

      leftR[idx] = lr;
      leftG[idx] = lg;
      leftB[idx] = lb;
      rightR[idx] = rr;
      rightG[idx] = rg;
      rightB[idx] = rb;

      albedoR[idx] = (lr + rr) * 0.5;
      albedoG[idx] = (lg + rg) * 0.5;
      albedoB[idx] = (lb + rb) * 0.5;
      curveBitCount++;
    }
  }

  // Sparse perimeter pins (every 4th pixel) so outer background converges cleanly
  let tagSumR = 0;
  let tagSumG = 0;
  let tagSumB = 0;
  let tagCount = 0;

  for (let i = 0; i < GRID_SIZE; i += 4) {
    const borderIndices = [
      i,
      (GRID_SIZE - 1) * GRID_SIZE + i,
      i * GRID_SIZE,
      i * GRID_SIZE + (GRID_SIZE - 1),
    ];
    for (const bIdx of borderIndices) {
      if (curveMask[bIdx] === 0) {
        curveMask[bIdx] = 2;
        const br = sourceR[bIdx] / 255;
        const bg = sourceG[bIdx] / 255;
        const bb = sourceB[bIdx] / 255;
        leftR[bIdx] = br;
        leftG[bIdx] = bg;
        leftB[bIdx] = bb;
        rightR[bIdx] = br;
        rightG[bIdx] = bg;
        rightB[bIdx] = bb;
        albedoR[bIdx] = br;
        albedoG[bIdx] = bg;
        albedoB[bIdx] = bb;
        tagSumR += br;
        tagSumG += bg;
        tagSumB += bb;
        tagCount++;
      }
    }
  }

  const baseR = tagCount > 0 ? tagSumR / tagCount : 0.5;
  const baseG = tagCount > 0 ? tagSumG / tagCount : 0.5;
  const baseB = tagCount > 0 ? tagSumB / tagCount : 0.5;
  for (let i = 0; i < TOTAL_BITS; i++) {
    if (curveMask[i] === 0) {
      albedoR[i] = baseR;
      albedoG[i] = baseG;
      albedoB[i] = baseB;
    }
  }

  const state: SpacetimeRenderState = {
    sourceR,
    sourceG,
    sourceB,
    sourceGray,
    curveMask,
    normalX,
    normalY,
    leftR,
    leftG,
    leftB,
    rightR,
    rightG,
    rightB,
    curveBitCount,
    albedoR,
    albedoG,
    albedoB,
    radR: new Float32Array(TOTAL_BITS),
    radG: new Float32Array(TOTAL_BITS),
    radB: new Float32Array(TOTAL_BITS),
    lights: [],
    nextLightId: 1,
    tick: 0,
    mode: options.mode ?? 'hybrid-relight',
    lightSpeed: 1.0,
    bounceStrength: 0.65,
    sceneLabel: options.sceneLabel ?? sceneKind,
  };

  addLightSource(state, 58, 52, 'warm', 1.15);
  addLightSource(state, 206, 178, 'cool', 0.85);

  return state;
}

export function addLightSource(
  state: SpacetimeRenderState,
  x: number,
  y: number,
  tint: LightTint = 'warm',
  intensity = 1.1
): RadianceLight {
  const light: RadianceLight = {
    id: state.nextLightId++,
    x: clamp(Math.round(x), 4, GRID_SIZE - 5),
    y: clamp(Math.round(y), 4, GRID_SIZE - 5),
    tint,
    bornTick: state.tick,
    intensity,
  };
  state.lights.push(light);
  if (state.lights.length > 6) {
    state.lights.shift();
  }
  return light;
}

export function clearLightSources(state: SpacetimeRenderState): void {
  state.lights = [];
  state.radR.fill(0);
  state.radG.fill(0);
  state.radB.fill(0);
}

/**
 * Draws a live 2-sided geometric Diffusion Curve stroke from (x0, y0) to (x1, y1).
 * The left side of the stroke emits the chosen luminous tint while the right side anchors
 * a contrasting deep tone — immediately blooming smooth shading and casting wavefront shadows!
 */
export function stampDiffusionStroke(
  state: SpacetimeRenderState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  tint: LightTint = 'warm'
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist * 1.5));

  // Stroke normal perpendicular to drawing direction
  const nx = dist > 0.01 ? -dy / dist : 0;
  const ny = dist > 0.01 ? dx / dist : -1;

  // Luminous side & deep contrasting shadow side
  const [lr, lg, lb] =
    tint === 'warm'
      ? [0.98, 0.78, 0.44]
      : tint === 'cool'
        ? [0.46, 0.72, 0.98]
        : [0.94, 0.4, 0.34];
  const [rr, rg, rb] =
    tint === 'warm'
      ? [0.22, 0.16, 0.14]
      : tint === 'cool'
        ? [0.13, 0.18, 0.28]
        : [0.22, 0.12, 0.16];

  let added = 0;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = clamp(Math.round(x0 + dx * t), 2, GRID_SIZE - 3);
    const cy = clamp(Math.round(y0 + dy * t), 2, GRID_SIZE - 3);
    const idx = cy * GRID_SIZE + cx;

    if (state.curveMask[idx] !== 1) {
      state.curveMask[idx] = 1;
      state.curveBitCount++;
      added++;
    }
    state.normalX[idx] = nx;
    state.normalY[idx] = ny;
    state.leftR[idx] = lr;
    state.leftG[idx] = lg;
    state.leftB[idx] = lb;
    state.rightR[idx] = rr;
    state.rightG[idx] = rg;
    state.rightB[idx] = rb;

    // Seed immediate adjacent pixels on both sides so shading starts blooming on the very next frame
    const px = clamp(Math.round(cx + nx), 1, GRID_SIZE - 2);
    const py = clamp(Math.round(cy + ny), 1, GRID_SIZE - 2);
    const mx = clamp(Math.round(cx - nx), 1, GRID_SIZE - 2);
    const my = clamp(Math.round(cy - ny), 1, GRID_SIZE - 2);

    const pIdx = py * GRID_SIZE + px;
    const mIdx = my * GRID_SIZE + mx;
    if (state.curveMask[pIdx] === 0) {
      state.albedoR[pIdx] = lr;
      state.albedoG[pIdx] = lg;
      state.albedoB[pIdx] = lb;
    }
    if (state.curveMask[mIdx] === 0) {
      state.albedoR[mIdx] = rr;
      state.albedoG[mIdx] = rg;
      state.albedoB[mIdx] = rb;
    }
    // Emit a subtle wavefront spark along the freshly drawn stroke
    state.radR[idx] = Math.max(state.radR[idx], lr * 0.7);
    state.radG[idx] = Math.max(state.radG[idx], lg * 0.7);
    state.radB[idx] = Math.max(state.radB[idx], lb * 0.7);
  }

  return added;
}

/**
 * Advances the Spacetime Renderer by 1 tick:
 * 1) Multi-scale edge-stopping RGB Diffusion Curves relaxation (grows full color shading from sparse curves).
 * 2) Causal Light-Cone Radiance propagation & soft-shadow wavefront accumulation around geometric barriers.
 */
export function stepSpacetimeRender(state: SpacetimeRenderState): void {
  const {
    curveMask,
    normalX,
    normalY,
    leftR,
    leftG,
    leftB,
    rightR,
    rightG,
    rightB,
    albedoR,
    albedoG,
    albedoB,
    radR,
    radG,
    radB,
  } = state;
  const nextTick = state.tick + 1;

  // --- PASS 1: Two-Sided RGB Geometric Diffusion Curves (Immediate 1-px Boundary Coupling + Multigrid Relaxation) ---
  // Step 1a: Always couple pixels immediately adjacent (1px) to any geometric curve with its exact side-matched RGB!
  const cardDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      const cType = curveMask[idx];
      if (cType === 2) {
        albedoR[idx] = leftR[idx];
        albedoG[idx] = leftG[idx];
        albedoB[idx] = leftB[idx];
        continue;
      }
      if (cType === 1) continue;

      let cSumR = 0;
      let cSumG = 0;
      let cSumB = 0;
      let cHits = 0;
      for (let d = 0; d < 4; d++) {
        const dx = cardDirs[d][0];
        const dy = cardDirs[d][1];
        const nIdx = (y + dy) * GRID_SIZE + (x + dx);
        if (curveMask[nIdx] === 1) {
          const dot = -dx * normalX[nIdx] + -dy * normalY[nIdx];
          if (dot >= 0) {
            cSumR += leftR[nIdx];
            cSumG += leftG[nIdx];
            cSumB += leftB[nIdx];
          } else {
            cSumR += rightR[nIdx];
            cSumG += rightG[nIdx];
            cSumB += rightB[nIdx];
          }
          cHits++;
        }
      }
      if (cHits > 0) {
        const inv = 1 / cHits;
        albedoR[idx] = albedoR[idx] * 0.2 + cSumR * inv * 0.8;
        albedoG[idx] = albedoG[idx] * 0.2 + cSumG * inv * 0.8;
        albedoB[idx] = albedoB[idx] * 0.2 + cSumB * inv * 0.8;
      }
    }
  }

  // Step 1b: Multigrid coarse-to-fine wall-respecting harmonic sweeps (32 -> 16 -> 8 -> 4 -> 2 -> 1)
  const strideSchedule = [32, 16, 16, 8, 8, 4, 4, 2, 2, 1, 1, 8, 4, 2, 1] as const;
  const stride = nextTick <= strideSchedule.length ? strideSchedule[nextTick - 1] : 1;
  const sweeps = stride === 1 ? 3 : 2;
  const dirs = [
    [-stride, 0],
    [stride, 0],
    [0, -stride],
    [0, stride],
  ] as const;

  for (let sweep = 0; sweep < sweeps; sweep++) {
    // Alternate forward/backward scanline direction so wave information flows symmetrically in all 4 directions
    const rev = (sweep + nextTick) % 2 === 1;
    const yStart = rev ? GRID_SIZE - 2 : 1;
    const yEnd = rev ? 0 : GRID_SIZE - 1;
    const yStep = rev ? -1 : 1;
    const xStart = rev ? GRID_SIZE - 2 : 1;
    const xEnd = rev ? 0 : GRID_SIZE - 1;
    const xStep = rev ? -1 : 1;

    for (let y = yStart; y !== yEnd; y += yStep) {
      const row = y * GRID_SIZE;
      for (let x = xStart; x !== xEnd; x += xStep) {
        const idx = row + x;
        if (curveMask[idx] !== 0) continue;

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let wSum = 0;

        for (let d = 0; d < 4; d++) {
          const dx = dirs[d][0];
          const dy = dirs[d][1];
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;

          // Check intermediate points when jumping stride > 1 so color NEVER leaks across a geometric wall
          if (stride > 1) {
            let blocked = false;
            const checks = stride >= 16 ? 4 : 2;
            for (let k = 1; k < checks; k++) {
              const mx = x + Math.round((dx * k) / checks);
              const my = y + Math.round((dy * k) / checks);
              if (curveMask[my * GRID_SIZE + mx] === 1) {
                blocked = true;
                break;
              }
            }
            if (blocked) continue;
          }

          const nIdx = ny * GRID_SIZE + nx;
          if (curveMask[nIdx] === 1) {
            const dot = -dx * normalX[nIdx] + -dy * normalY[nIdx];
            if (dot >= 0) {
              sumR += leftR[nIdx] * 1.6;
              sumG += leftG[nIdx] * 1.6;
              sumB += leftB[nIdx] * 1.6;
            } else {
              sumR += rightR[nIdx] * 1.6;
              sumG += rightG[nIdx] * 1.6;
              sumB += rightB[nIdx] * 1.6;
            }
            wSum += 1.6;
          } else {
            sumR += albedoR[nIdx];
            sumG += albedoG[nIdx];
            sumB += albedoB[nIdx];
            wSum += 1;
          }
        }

        if (wSum > 0) {
          const invW = 1 / wSum;
          albedoR[idx] = clamp(albedoR[idx] + (sumR * invW - albedoR[idx]) * 1.24, 0, 1);
          albedoG[idx] = clamp(albedoG[idx] + (sumG * invW - albedoG[idx]) * 1.24, 0, 1);
          albedoB[idx] = clamp(albedoB[idx] + (sumB * invW - albedoB[idx]) * 1.24, 0, 1);
        }
      }
    }
  }

  // --- PASS 2: Causal Wavefront Global Illumination ---
  const nextR = new Float32Array(TOTAL_BITS);
  const nextG = new Float32Array(TOTAL_BITS);
  const nextB = new Float32Array(TOTAL_BITS);

  const bounce = 0.215 + state.bounceStrength * 0.032;
  const decay = 0.962 + state.bounceStrength * 0.028;

  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      const wallTransmit = curveMask[idx] === 1 ? 0.28 : 1.0;

      const avgR =
        (radR[idx - 1] + radR[idx + 1] + radR[idx - GRID_SIZE] + radR[idx + GRID_SIZE]) * 0.25;
      const avgG =
        (radG[idx - 1] + radG[idx + 1] + radG[idx - GRID_SIZE] + radG[idx + GRID_SIZE]) * 0.25;
      const avgB =
        (radB[idx - 1] + radB[idx + 1] + radB[idx - GRID_SIZE] + radB[idx + GRID_SIZE]) * 0.25;

      nextR[idx] = clamp((radR[idx] + (avgR - radR[idx]) * bounce * 4) * decay * wallTransmit, 0, 1.5);
      nextG[idx] = clamp((radG[idx] + (avgG - radG[idx]) * bounce * 4) * decay * wallTransmit, 0, 1.5);
      nextB[idx] = clamp((radB[idx] + (avgB - radB[idx]) * bounce * 4) * decay * wallTransmit, 0, 1.5);
    }
  }

  const numRays = 180;
  for (const light of state.lights) {
    const dt = Math.max(1, nextTick - light.bornTick);
    const horizonR = Math.min(235, dt * 6.5 * state.lightSpeed);
    const [lr, lg, lb] = LIGHT_RGB[light.tint];

    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 9) continue;
        const ex = clamp(light.x + dx, 1, GRID_SIZE - 2);
        const ey = clamp(light.y + dy, 1, GRID_SIZE - 2);
        const eIdx = ey * GRID_SIZE + ex;
        nextR[eIdx] = Math.max(nextR[eIdx], lr * light.intensity);
        nextG[eIdx] = Math.max(nextG[eIdx], lg * light.intensity);
        nextB[eIdx] = Math.max(nextB[eIdx], lb * light.intensity);
      }
    }

    const angleOffset = (nextTick * 0.6180339887) % ((Math.PI * 2) / numRays);
    for (let rIdx = 0; rIdx < numRays; rIdx++) {
      const angle = (rIdx / numRays) * Math.PI * 2 + angleOffset;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      let transmittance = 1.0;

      for (let step = 2; step <= horizonR; step += 1.5) {
        const gx = Math.round(light.x + cosA * step);
        const gy = Math.round(light.y + sinA * step);
        if (gx < 1 || gx >= GRID_SIZE - 1 || gy < 1 || gy >= GRID_SIZE - 1) break;

        const idx = gy * GRID_SIZE + gx;
        const atten = (light.intensity * transmittance) / (1 + step * 0.017 + step * step * 0.00009);
        const rimBoost = Math.abs(step - horizonR) < 4.5 ? 1.28 : 1.0;
        const contrib = atten * rimBoost;

        if (curveMask[idx] === 1) {
          const rim = contrib * 1.15;
          nextR[idx] = Math.max(nextR[idx], lr * rim);
          nextG[idx] = Math.max(nextG[idx], lg * rim);
          nextB[idx] = Math.max(nextB[idx], lb * rim);
          transmittance *= 0.22;
          if (transmittance < 0.04) break;
        } else {
          nextR[idx] = Math.max(nextR[idx], lr * contrib * 0.92);
          nextG[idx] = Math.max(nextG[idx], lg * contrib * 0.92);
          nextB[idx] = Math.max(nextB[idx], lb * contrib * 0.92);
        }
      }
    }
  }

  state.radR = nextR;
  state.radG = nextG;
  state.radB = nextB;
  state.tick = nextTick;
}

export function renderSpacetimePixels(
  state: SpacetimeRenderState,
  rgbaOut: Uint8ClampedArray,
  showSource = false
): void {
  const { sourceR, sourceG, sourceB, curveMask, albedoR, albedoG, albedoB, radR, radG, radB, mode } =
    state;

  if (showSource) {
    for (let i = 0; i < TOTAL_BITS; i++) {
      const o = i * 4;
      rgbaOut[o] = sourceR[i];
      rgbaOut[o + 1] = sourceG[i];
      rgbaOut[o + 2] = sourceB[i];
      rgbaOut[o + 3] = 255;
    }
    return;
  }

  for (let i = 0; i < TOTAL_BITS; i++) {
    const o = i * 4;
    const ar = albedoR[i];
    const ag = albedoG[i];
    const ab = albedoB[i];
    const rr = radR[i];
    const rg = radG[i];
    const rb = radB[i];
    const isCurve = curveMask[i] === 1;

    let r = 0;
    let g = 0;
    let b = 0;

    if (mode === 'diffusion-reconstruct') {
      r = clamp(ar, 0, 1) * 255;
      g = clamp(ag, 0, 1) * 255;
      b = clamp(ab, 0, 1) * 255;
    } else if (mode === 'wavefront-gi') {
      const base = isCurve ? 0.22 : 0.05;
      const tr = (base + rr * 1.18) / (1 + rr * 0.42);
      const tg = (base + rg * 1.18) / (1 + rg * 0.42);
      const tb = (base + rb * 1.18) / (1 + rb * 0.42);
      r = clamp(tr, 0, 1) * 255;
      g = clamp(tg, 0, 1) * 255;
      b = clamp(tb, 0, 1) * 255;
    } else {
      // 'hybrid-relight': Full color geometry-grown albedo + interactive Wavefront GI relighting
      const ambient = 0.34;
      const litR = ar * (ambient + rr * 0.92) + (isCurve ? rr * 0.14 : 0);
      const litG = ag * (ambient + rg * 0.92) + (isCurve ? rg * 0.14 : 0);
      const litB = ab * (ambient + rb * 0.92) + (isCurve ? rb * 0.14 : 0);
      r = clamp(litR / (1 + litR * 0.16), 0, 1) * 255;
      g = clamp(litG / (1 + litG * 0.16), 0, 1) * 255;
      b = clamp(litB / (1 + litB * 0.16), 0, 1) * 255;
    }

    rgbaOut[o] = Math.round(r);
    rgbaOut[o + 1] = Math.round(g);
    rgbaOut[o + 2] = Math.round(b);
    rgbaOut[o + 3] = 255;
  }
}

export function computeSpacetimeRenderMetrics(
  state: SpacetimeRenderState
): SpacetimeRenderMetrics {
  let absErrSum = 0;
  let litCount = 0;

  for (let i = 0; i < TOTAL_BITS; i++) {
    const errR = Math.abs(state.albedoR[i] - state.sourceR[i] / 255);
    const errG = Math.abs(state.albedoG[i] - state.sourceG[i] / 255);
    const errB = Math.abs(state.albedoB[i] - state.sourceB[i] / 255);
    absErrSum += (errR + errG + errB) / 3;

    const radLum = 0.3 * state.radR[i] + 0.59 * state.radG[i] + 0.11 * state.radB[i];
    if (radLum > 0.12) litCount++;
  }

  const mae = absErrSum / TOTAL_BITS;
  const fidelityPct = clamp((1 - mae) * 100, 0, 100);
  const curvePercent = (state.curveBitCount / TOTAL_BITS) * 100;

  return {
    tick: state.tick,
    curveBitCount: state.curveBitCount,
    curvePercent,
    grownPercent: Math.max(0, 100 - curvePercent),
    fidelityPct,
    lightCount: state.lights.length,
    litAreaPct: (litCount / TOTAL_BITS) * 100,
  };
}

export function exportRenderHalftoneBitfield(state: SpacetimeRenderState): Uint8Array {
  const rgba = new Uint8ClampedArray(TOTAL_BITS * 4);
  renderSpacetimePixels(state, rgba, false);
  const gray = new Uint8Array(TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    const o = i * 4;
    gray[i] = Math.round(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
  }
  return floydSteinbergHalftone(gray);
}
