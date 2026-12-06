import {
  WATER_FLOOR_Y,
  WATER_GRID,
  WATER_POOL_SIZE,
  injectWaterImpulse,
  seabedWorldY,
  type SpacetimeWaterState,
  type WaterPatternKind,
} from './spacetimeWater';

export type InteriorEngineeringMode = 'full' | 'streams' | 'strata' | 'off';

export interface WaterTracer3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  properTimeRate: number; // local dτ/dt in [0.42, 1.0]
  depthFrac: number;      // 0 = abyssal seabed, 1 = sunlit surface
  age: number;
  phase: number;
}

export interface OceanCurrentRibbon {
  pointsX: Float32Array;
  pointsY: Float32Array;
  pointsZ: Float32Array;
  pointsDil: Float32Array;
  pointsSpd: Float32Array;
  headX: number;
  headY: number;
  headZ: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  layerBias: number; // 0 = deep return current, 0.5 = mid thermocline, 1 = upper Ekman current
}

export interface WorldlineSample {
  x: number;
  y: number;
  z: number;
  entropy: number;
  dilation: number;
}

export interface SpacetimeWaterInteriorState {
  mode: InteriorEngineeringMode;
  dimWarp: number; // 0 .. 1.5 diffused 4D spatio-temporal ocean current coupling
  properTime: number; // accumulated interior proper time τ
  // Diffused 4D spatio-temporal rotor angles (drive internal baroclinic waves & helical eddies)
  phaseXW: number;
  phaseZW: number;
  phaseYW: number;
  // 44 Continuous Flowing 3D Ocean Current Stream-Ribbons (packed into both segment & volumetric 3D ribbon mesh buffers)
  ribbons: OceanCurrentRibbon[];
  ribbonPositions: Float32Array;     // RIBBON_COUNT * (RIBBON_POINTS - 1) * 6 (used by diagnostics/tests)
  ribbonColors: Float32Array;        // RIBBON_COUNT * (RIBBON_POINTS - 1) * 6
  ribbonSegmentCount: number;
  ribbonMeshPositions: Float32Array; // RIBBON_COUNT * RIBBON_POINTS * 2 * 3
  ribbonMeshColors: Float32Array;    // RIBBON_COUNT * RIBBON_POINTS * 2 * 3
  ribbonMeshUvs: Float32Array;       // RIBBON_COUNT * RIBBON_POINTS * 2 * 2
  ribbonMeshAlphas: Float32Array;    // RIBBON_COUNT * RIBBON_POINTS * 2
  ribbonMeshIndices: Uint16Array;    // RIBBON_COUNT * (RIBBON_POINTS - 1) * 6
  // 240 Suspended 3D Oceanic Drift Motes / Micro-Current Tracers
  tracers: WaterTracer3D[];
  // Diffusing 3D Underwater Walker Wake-Current Trail (advects downstream with the live ocean current!)
  worldline: WorldlineSample[];
  worldlineHead: number;
  worldlineCount: number;
  worldlineTimer: number;
  // Live interior diagnostics
  meanProperTimeRate: number;
  meanCurrentSpeedMs: number;
  ekmanTwistDeg: number;
  activeDimensionIndex: number; // 3.0 .. 4.0 diffused spatio-temporal current coupling
}

export const RIBBON_COUNT = 44;
export const RIBBON_POINTS = 18;
export const TRACER_COUNT = 240;
export const WORLDLINE_MAX = 68;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Evaluates the diffused 4D-coupled 3D Oceanic Velocity & Proper-Time Field at any submerged point (x, y, z).
 * Combines:
 * 1) Real-world stratified Ekman Spiral rotation (surface currents veer relative to deep return flow)
 * 2) Diverge-free 3D thermohaline / baroclinic eddies modulated by the 4D spatio-temporal phase rotor
 * 3) Live 2D shallow-water PDE currents + 3D continuity upwelling/downwelling (∂vy/∂y = -∇·u_h)
 * 4) Hydrodynamic deflection around submerged obstacles, diving walker wake, and sinking stones
 */
export function sampleOceanCurrentField3D(
  water: SpacetimeWaterState,
  x: number,
  y: number,
  z: number,
  dimWarp: number,
  phaseXW = 0,
  phaseZW = 0,
  phaseYW = 0
): {
  vx: number;
  vy: number;
  vz: number;
  dilation: number;
  depthFrac: number;
  waveSurfaceY: number;
  floorY: number;
} {
  const n = WATER_GRID;
  const half = WATER_POOL_SIZE * 0.5;
  const u = clamp((x + half) / WATER_POOL_SIZE, 0.01, 0.99);
  const v = clamp((z + half) / WATER_POOL_SIZE, 0.01, 0.99);
  const gx = clamp(Math.round(u * (n - 1)), 1, n - 2);
  const gz = clamp(Math.round(v * (n - 1)), 1, n - 2);
  const idx = gz * n + gx;

  const floorY = seabedWorldY(water.seabed[idx]);
  const waveSurfaceY = water.waterLevel + water.height[idx] * 0.30;
  const colH = Math.max(0.28, waveSurfaceY - floorY);
  const depthFrac = clamp((y - floorY) / colH, 0, 1); // 0 = seabed, 1 = surface

  // --- 1. Live Shallow-Water PDE Velocity with Ekman Depth-Spiral Shear ---
  // In real oceans, Coriolis + turbulent viscosity twists velocity direction with depth (Ekman spiral)
  const ekmanAngle = (1.0 - depthFrac) * (0.95 + dimWarp * 0.42);
  const cosE = Math.cos(ekmanAngle);
  const sinE = Math.sin(ekmanAngle);
  const boundaryProfile = 0.48 + 0.52 * Math.sqrt(depthFrac);
  const rawVx = water.velX[idx] * 2.1 * boundaryProfile;
  const rawVz = water.velZ[idx] * 2.1 * boundaryProfile;
  let vx = rawVx * cosE - rawVz * sinE;
  let vz = rawVx * sinE + rawVz * cosE;

  // --- 2. Perpetual Oceanic Gyre & Deep Thermohaline Return Counter-Current ---
  // Water is NEVER static: even with flowDrive = 0, an ocean current circulates across upper & deep strata!
  const oceanAmp = 0.42 + Math.max(0.25, water.flowDrive) * 0.48;
  const t = water.simTime;
  const nx = x / half;
  const nz = z / half;
  const r2 = nx * nx + nz * nz;
  const r = Math.sqrt(r2) + 0.001;

  // Upper ocean flows in a broad sweeping current; deep water returns smoothly in an opposing undercurrent
  // (smooth vertical reversal around depthFrac = 0.42 mimics real baroclinic ocean stratification!)
  const stratumShear = (depthFrac - 0.38) * 1.45;
  const wallSoft = clamp(1.0 - Math.pow(Math.max(Math.abs(nx), Math.abs(nz)), 4.0) * 0.55, 0.25, 1.0);

  if (water.pattern === 'trabecular-channel') {
    // Channel jet near surface + sinuous abyssal counter-eddy beneath
    vx += (0.85 * Math.max(0.2, depthFrac) - 0.32 * (1.0 - depthFrac)) * oceanAmp * wallSoft;
    vz += Math.sin(nx * 3.1 + t * 0.9 + depthFrac * 2.2) * 0.42 * oceanAmp * wallSoft;
  } else if (water.pattern === 'phase-vortex') {
    // Deep helical oceanic mesoscale eddy (fast tangential swirl + spiraling vertical upwelling)
    const swirl = (1.35 * oceanAmp) / (r + 0.36);
    vx += (-nz * swirl - nx * 0.16 * stratumShear) * wallSoft;
    vz += (nx * swirl - nz * 0.16 * stratumShear) * wallSoft;
  } else if (water.pattern === 'ricci-harmonics') {
    // 5-lobe Rossby-wave planetary gyre meandering continuously around the basin
    const theta = Math.atan2(nz, nx);
    const rossby = Math.sin(5.0 * theta - t * 0.65 + depthFrac * 1.8);
    vx += (-nz * (0.72 + 0.34 * rossby) + Math.cos(theta) * 0.22 * stratumShear) * oceanAmp * wallSoft;
    vz += (nx * (0.72 + 0.34 * rossby) + Math.sin(theta) * 0.22 * stratumShear) * oceanAmp * wallSoft;
  } else {
    // 'minkowski-ripples': Dual counter-rotating oceanic subtropical gyres + cross-basin baroclinic jet
    const jetAngle = t * 0.16 + depthFrac * 1.15;
    const gyreSwirl = 0.68 * oceanAmp * wallSoft;
    vx += (-nz * gyreSwirl + Math.cos(nz * 2.4 + jetAngle) * 0.52 * oceanAmp * (0.55 + 0.65 * depthFrac));
    vz += (nx * gyreSwirl + Math.sin(nx * 2.4 - jetAngle * 0.85) * 0.52 * oceanAmp * (0.55 + 0.65 * depthFrac));
    // Subtle deep return flow beneath thermocline
    vx += -Math.cos(jetAngle) * 0.24 * (1.0 - depthFrac) * oceanAmp;
    vz += -Math.sin(jetAngle) * 0.24 * (1.0 - depthFrac) * oceanAmp;
  }

  // --- 3. Diffused 4D Spatio-Temporal Curl-Noise & Helical Folding into the Fluid Motion ---
  // Instead of a rigid geometric 4D cage, the 4D hyper-phase (phaseXW, phaseZW, phaseYW) smoothly
  // warps a 3D divergence-free curl stream-function throughout the entire water volume!
  const k = 0.62;
  const wScale = 0.22 + dimWarp * 0.72;
  const sx = x * k;
  const sy = (y - WATER_FLOOR_Y) * 1.15;
  const sz = z * k;

  // Analytical 3D curl of 4D-rotated trigonometric vector potential (naturally incompressible!)
  const curlX =
    Math.cos(sy + phaseYW) * Math.sin(sz * 1.15 + phaseZW) -
    Math.sin(sz * 0.9 - phaseXW) * Math.cos(sx * 0.85 + phaseYW * 0.7);
  const curlZ =
    Math.sin(sx * 1.15 - phaseXW) * Math.cos(sy + phaseZW) -
    Math.cos(sx * 0.9 + phaseZW) * Math.sin(sz * 0.85 - phaseYW * 0.7);
  const curlY =
    Math.sin(sx * 1.1 + phaseXW) * Math.cos(sz * 1.1 - phaseZW) +
    Math.cos((sx - sz) * 0.8 + phaseYW) * 0.55;

  vx += curlX * 0.56 * wScale * wallSoft;
  vz += curlZ * 0.56 * wScale * wallSoft;

  // --- 4. Vertical Upwelling & Downwelling (Continuity + 4D Baroclinic Internal Waves) ---
  const divX = (water.velX[idx + 1] - water.velX[idx - 1]) * 0.5;
  const divZ = (water.velZ[idx + n] - water.velZ[idx - n]) * 0.5;
  const divergence = divX + divZ;
  const vertEnvelope = Math.sin(depthFrac * Math.PI); // Zero vertical flux through seabed & surface
  let vy = (-divergence * 3.1 + curlY * 0.42 * wScale) * vertEnvelope;

  // Soft wall-normal return circulation: currents approaching a cuboid wall gently turn & overturn vertically
  if (Math.abs(nx) > 0.78) {
    const push = (Math.abs(nx) - 0.78) / 0.22;
    vx -= Math.sign(nx) * push * 0.75;
    vy += (depthFrac > 0.5 ? -1 : 1) * push * 0.28 * vertEnvelope;
  }
  if (Math.abs(nz) > 0.78) {
    const push = (Math.abs(nz) - 0.78) / 0.22;
    vz -= Math.sign(nz) * push * 0.75;
    vy += (depthFrac > 0.5 ? -1 : 1) * push * 0.28 * vertEnvelope;
  }

  // --- 5. Hydrodynamic Deflection & Swirl Around Submerged Explorer & Sinking Stones ---
  if (water.walker.enabled && water.walker.submersionRatio > 0.08) {
    const wx = (water.walker.u - 0.5) * WATER_POOL_SIZE;
    const wz = (water.walker.v - 0.5) * WATER_POOL_SIZE;
    const wy = water.walker.footY + 0.65;
    const dxW = x - wx;
    const dyW = y - wy;
    const dzW = z - wz;
    const d2W = dxW * dxW + dyW * dyW + dzW * dzW;
    if (d2W < 4.5) {
      const env = Math.exp(-d2W / 1.35) * water.walker.submersionRatio;
      const fwdX = Math.cos(water.walker.yaw);
      const fwdZ = Math.sin(water.walker.yaw);
      // Swept turbulent wake behind & helical vortex curl around the wading/diving explorer
      vx += (fwdX * 0.65 - dzW * 0.55) * env;
      vz += (fwdZ * 0.65 + dxW * 0.55) * env;
      vy += Math.sin(t * 4.5 + dxW * 2.0) * 0.24 * env * vertEnvelope;
    }
  }

  for (let i = 0; i < water.rocks.length; i++) {
    const rock = water.rocks[i];
    if (rock.phase === 'falling') continue;
    const dxR = x - rock.x;
    const dyR = y - rock.y;
    const dzR = z - rock.z;
    const d2R = dxR * dxR + dyR * dyR + dzR * dzR;
    if (d2R > 3.6) continue;
    const env = Math.exp(-d2R / 0.85);
    // Sinking stone drags surrounding water downward & sheds radial wake curl
    vy += rock.vy * 0.45 * env * vertEnvelope;
    vx += (-dzR * 0.42 + rock.vx * 0.35) * env;
    vz += (dxR * 0.42 + rock.vz * 0.35) * env;
  }

  // --- 6. Diffused Local Proper-Time Dilation Rate τ(x,y,z,t) ---
  // Flowing 4D wave packets softly modulate proper time inside the moving current!
  const dilBase = water.dilation[idx];
  const wavePhase = 0.5 + 0.5 * Math.sin(sx * 1.4 - sz * 1.1 + phaseXW * 1.3 - depthFrac * 2.4);
  const properRate = clamp(
    dilBase - (1.0 - depthFrac) * 0.08 * dimWarp - wavePhase * 0.14 * dimWarp,
    0.38,
    1.0
  );

  return {
    vx,
    vy,
    vz,
    dilation: properRate,
    depthFrac,
    waveSurfaceY,
    floorY,
  };
}

// Preserve backwards-compatible alias for any external callers
export const sampleInteriorField3D = sampleOceanCurrentField3D;

function seedRibbon(
  ribbon: OceanCurrentRibbon,
  idx: number,
  tickSeed: number,
  water: SpacetimeWaterState
): void {
  const half = WATER_POOL_SIZE * 0.43;
  const h1 = ((idx * 0.6180339887 + tickSeed * 0.137) % 1) * 2 - 1;
  const h2 = ((idx * 0.3819660113 + tickSeed * 0.293 + 0.21) % 1) * 2 - 1;
  const layer = (idx % 3) * 0.34 + 0.16 + (((idx * 0.271828) % 1) - 0.5) * 0.16;
  const layerFrac = clamp(layer, 0.1, 0.9);
  const minY = WATER_FLOOR_Y + 0.16;
  const spanY = Math.max(0.32, water.waterLevel - minY - 0.14);

  const sx = h1 * half;
  const sz = h2 * half;
  const sy = minY + layerFrac * spanY;

  ribbon.headX = sx;
  ribbon.headY = sy;
  ribbon.headZ = sz;
  ribbon.vx = 0;
  ribbon.vy = 0;
  ribbon.vz = 0;
  ribbon.age = 0;
  ribbon.maxAge = 5.5 + (idx % 5) * 1.15;
  ribbon.layerBias = layerFrac;

  for (let p = 0; p < RIBBON_POINTS; p++) {
    ribbon.pointsX[p] = sx;
    ribbon.pointsY[p] = sy;
    ribbon.pointsZ[p] = sz;
    ribbon.pointsDil[p] = 0.88;
    ribbon.pointsSpd[p] = 0.4;
  }
}

export function createSpacetimeWaterInterior(
  water: SpacetimeWaterState,
  options?: { mode?: InteriorEngineeringMode; dimWarp?: number }
): SpacetimeWaterInteriorState {
  const mode = options?.mode ?? 'full';
  const dimWarp = clamp(options?.dimWarp ?? 0.85, 0, 1.5);

  const ribbons: OceanCurrentRibbon[] = [];
  for (let i = 0; i < RIBBON_COUNT; i++) {
    const r: OceanCurrentRibbon = {
      pointsX: new Float32Array(RIBBON_POINTS),
      pointsY: new Float32Array(RIBBON_POINTS),
      pointsZ: new Float32Array(RIBBON_POINTS),
      pointsDil: new Float32Array(RIBBON_POINTS),
      pointsSpd: new Float32Array(RIBBON_POINTS),
      headX: 0,
      headY: 0,
      headZ: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 6.5,
      layerBias: 0.5,
    };
    seedRibbon(r, i, 1, water);
    // Stagger ages so ribbons respawn asynchronously instead of all at once
    r.age = (i / RIBBON_COUNT) * r.maxAge;
    ribbons.push(r);
  }

  const tracers: WaterTracer3D[] = [];
  const half = WATER_POOL_SIZE * 0.45;
  const colSpan = Math.max(0.45, water.waterLevel - WATER_FLOOR_Y - 0.24);
  for (let i = 0; i < TRACER_COUNT; i++) {
    const fx = ((i * 0.6180339887) % 1) * 2 - 1;
    const fz = ((i * 0.3819660113 + 0.19) % 1) * 2 - 1;
    const fy = (i * 0.2718281828 + 0.11) % 1;
    tracers.push({
      x: fx * half,
      y: WATER_FLOOR_Y + 0.14 + fy * colSpan,
      z: fz * half,
      vx: 0,
      vy: 0,
      vz: 0,
      properTimeRate: 0.9,
      depthFrac: fy,
      age: (i / TRACER_COUNT) * 7.5,
      phase: (i * 1.37) % (Math.PI * 2),
    });
  }

  const worldline: WorldlineSample[] = Array.from({ length: WORLDLINE_MAX }, () => ({
    x: 0,
    y: WATER_FLOOR_Y,
    z: 0,
    entropy: 0,
    dilation: 1,
  }));

  const ribbonSegmentCount = RIBBON_COUNT * (RIBBON_POINTS - 1);
  const ribbonVertCount = RIBBON_COUNT * RIBBON_POINTS * 2;
  const ribbonMeshUvs = new Float32Array(ribbonVertCount * 2);
  const ribbonMeshIndices = new Uint16Array(ribbonSegmentCount * 6);

  // Pre-build static UVs & triangle strip index topology once (zero GC per frame)
  let idxCursor = 0;
  for (let i = 0; i < RIBBON_COUNT; i++) {
    const baseV = i * RIBBON_POINTS * 2;
    for (let p = 0; p < RIBBON_POINTS; p++) {
      const along = p / (RIBBON_POINTS - 1);
      const v0 = baseV + p * 2;
      ribbonMeshUvs[v0 * 2] = along;
      ribbonMeshUvs[v0 * 2 + 1] = 0;
      ribbonMeshUvs[(v0 + 1) * 2] = along;
      ribbonMeshUvs[(v0 + 1) * 2 + 1] = 1;
      if (p < RIBBON_POINTS - 1) {
        const a = v0;
        const b = v0 + 1;
        const c = v0 + 2;
        const d = v0 + 3;
        ribbonMeshIndices[idxCursor++] = a;
        ribbonMeshIndices[idxCursor++] = c;
        ribbonMeshIndices[idxCursor++] = b;
        ribbonMeshIndices[idxCursor++] = b;
        ribbonMeshIndices[idxCursor++] = c;
        ribbonMeshIndices[idxCursor++] = d;
      }
    }
  }

  const state: SpacetimeWaterInteriorState = {
    mode,
    dimWarp,
    properTime: 0,
    phaseXW: 0.35,
    phaseZW: 0.18,
    phaseYW: 0.12,
    ribbons,
    ribbonPositions: new Float32Array(ribbonSegmentCount * 6),
    ribbonColors: new Float32Array(ribbonSegmentCount * 6),
    ribbonSegmentCount,
    ribbonMeshPositions: new Float32Array(ribbonVertCount * 3),
    ribbonMeshColors: new Float32Array(ribbonVertCount * 3),
    ribbonMeshUvs,
    ribbonMeshAlphas: new Float32Array(ribbonVertCount),
    ribbonMeshIndices,
    tracers,
    worldline,
    worldlineHead: 0,
    worldlineCount: 0,
    worldlineTimer: 0,
    meanProperTimeRate: 0.86,
    meanCurrentSpeedMs: 0.65,
    ekmanTwistDeg: 58,
    activeDimensionIndex: 3.0 + clamp(dimWarp * 0.72, 0, 1.0),
  };

  // Pre-warm 26 steps so stream ribbons are already lush, curved, and flowing on frame 1!
  for (let k = 0; k < 26; k++) {
    stepSpacetimeWaterInterior(state, water, 1 / 30);
  }
  return state;
}

export function resetInteriorForPattern(
  interior: SpacetimeWaterInteriorState,
  water: SpacetimeWaterState
): void {
  for (let i = 0; i < interior.ribbons.length; i++) {
    seedRibbon(interior.ribbons[i], i, water.tick + 7, water);
    interior.ribbons[i].age = (i / RIBBON_COUNT) * interior.ribbons[i].maxAge;
  }
  for (let k = 0; k < 22; k++) {
    stepSpacetimeWaterInterior(interior, water, 1 / 30);
  }
  // Keep walker wake trail crisp and clean after pattern switch pre-warm
  interior.worldlineCount = 0;
  interior.worldlineHead = 0;
  interior.worldlineTimer = 0;
}

/**
 * Advances the diffused 4D-coupled 3D Oceanic Currents inside the water cuboid:
 * 1) Evolves the hidden 4D spatio-temporal phase rotor by local proper time dτ
 * 2) Advects 44 continuous 3D ocean stream-ribbons through stratified Ekman + baroclinic currents
 * 3) Advects 240 suspended 3D fluid motes across upwelling, downwelling & eddy swirls
 * 4) Advects the explorer's underwater turbulent wake downstream with the live ocean current
 * 5) Gently diffuses internal 4D current eddies upward into the surface shallow-water PDE
 */
export function stepSpacetimeWaterInterior(
  interior: SpacetimeWaterInteriorState,
  water: SpacetimeWaterState,
  dt = 1 / 60
): void {
  const warp = clamp(interior.dimWarp, 0, 1.5);
  interior.activeDimensionIndex =
    interior.mode === 'off' ? 3.0 : 3.0 + clamp(warp * 0.78, 0, 1.0);
  interior.ekmanTwistDeg = Math.round(((0.95 + warp * 0.42) * 180) / Math.PI);

  // Advance interior proper time τ and 4D diffused wave phases
  const centerIdx = Math.floor(WATER_GRID * 0.5) * WATER_GRID + Math.floor(WATER_GRID * 0.5);
  const centerDil = water.dilation[centerIdx];
  const dTau = dt * clamp(centerDil, 0.42, 1.0);
  interior.properTime += dTau;

  const phaseRate = 0.52 + warp * 0.58;
  interior.phaseXW += dTau * phaseRate;
  interior.phaseZW += dTau * phaseRate * 0.73;
  interior.phaseYW += dTau * phaseRate * 0.41;

  // Diffused upward upwelling coupling: moving internal 4D baroclinic eddies softly stir the surface water!
  if (interior.mode !== 'off' && warp > 0.1 && water.tick % 11 === 0) {
    const phaseA = interior.phaseXW * 1.15;
    const phaseB = interior.phaseZW * 0.95;
    const u = clamp(0.5 + Math.cos(phaseA) * 0.28, 0.14, 0.86);
    const v = clamp(0.5 + Math.sin(phaseB) * 0.28, 0.14, 0.86);
    const swell = Math.sin(interior.phaseYW * 2.1) * 0.085 * warp;
    injectWaterImpulse(water, u, v, 0.048, swell);
  }

  const boundXZ = WATER_POOL_SIZE * 0.46;
  const posOut = interior.ribbonPositions;
  const colOut = interior.ribbonColors;
  const meshPos = interior.ribbonMeshPositions;
  const meshCol = interior.ribbonMeshColors;
  const meshAlpha = interior.ribbonMeshAlphas;
  let segCursor = 0;
  let dilSum = 0;
  let spdSum = 0;
  let sampleCount = 0;

  // --- 1. Advect 44 Continuous Flowing 3D Ocean Current Stream-Ribbons ---
  for (let i = 0; i < interior.ribbons.length; i++) {
    const r = interior.ribbons[i];
    const s = sampleOceanCurrentField3D(
      water,
      r.headX,
      r.headY,
      r.headZ,
      warp,
      interior.phaseXW,
      interior.phaseZW,
      interior.phaseYW
    );

    const localDt = dt * (0.58 + 0.42 * s.dilation);
    r.vx += (s.vx - r.vx) * Math.min(1, dt * 6.5);
    r.vy += (s.vy - r.vy) * Math.min(1, dt * 6.5);
    r.vz += (s.vz - r.vz) * Math.min(1, dt * 6.5);

    r.headX += r.vx * localDt * 1.45;
    r.headY += r.vy * localDt * 1.35;
    r.headZ += r.vz * localDt * 1.45;
    r.age += localDt;

    const minY = Math.max(WATER_FLOOR_Y + 0.13, s.floorY + 0.08);
    const maxY = Math.max(minY + 0.14, s.waveSurfaceY - 0.11);
    // Gently stratify ribbons across the full live water column height when depth changes
    const targetStratumY = minY + r.layerBias * (maxY - minY);
    r.headY += (targetStratumY - r.headY) * Math.min(1, dt * 1.4);
    r.headY = clamp(r.headY, minY, maxY);

    const outOfBounds = Math.abs(r.headX) > boundXZ || Math.abs(r.headZ) > boundXZ;
    if (outOfBounds || r.age > r.maxAge) {
      seedRibbon(r, i, water.tick + i * 3, water);
    } else {
      // Shift ribbon history tail backward smoothly
      for (let p = RIBBON_POINTS - 1; p > 0; p--) {
        r.pointsX[p] = r.pointsX[p - 1];
        r.pointsY[p] = clamp(r.pointsY[p - 1], minY, maxY);
        r.pointsZ[p] = r.pointsZ[p - 1];
        r.pointsDil[p] = r.pointsDil[p - 1];
        r.pointsSpd[p] = r.pointsSpd[p - 1];
      }
      r.pointsX[0] = r.headX;
      r.pointsY[0] = r.headY;
      r.pointsZ[0] = r.headZ;
      r.pointsDil[0] = s.dilation;
      const spd = Math.hypot(r.vx, r.vy, r.vz);
      r.pointsSpd[0] = spd;
      dilSum += s.dilation;
      spdSum += spd;
      sampleCount++;
    }

    // Fade ribbon smoothly at head & tail and during spawn/despawn so transitions are silky liquid
    const lifeFrac = clamp(r.age / Math.max(0.1, r.maxAge), 0, 1);
    const lifeFade = Math.sin(lifeFrac * Math.PI);

    // Pack volumetric tilted 3D ribbon strip vertices (legible from both 3/4 Cuboid & Side Cutaway!)
    const baseV = i * RIBBON_POINTS * 2;
    const tiltSign = i % 2 === 0 ? 1 : -1;
    for (let p = 0; p < RIBBON_POINTS; p++) {
      const px = r.pointsX[p];
      const py = r.pointsY[p];
      const pz = r.pointsZ[p];
      const pPrev = p > 0 ? p - 1 : 0;
      const pNext = p < RIBBON_POINTS - 1 ? p + 1 : RIBBON_POINTS - 1;
      let tx = r.pointsX[pPrev] - r.pointsX[pNext];
      let ty = r.pointsY[pPrev] - r.pointsY[pNext];
      let tz = r.pointsZ[pPrev] - r.pointsZ[pNext];
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen > 1e-4) {
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
      } else {
        tx = 1;
        ty = 0;
        tz = 0;
      }

      // Horizontal binormal (tangent × up) blended with vertical up at 45° so ribbon catches BOTH side and top views!
      let bx = -tz;
      let bz = tx;
      const bLen = Math.hypot(bx, bz);
      if (bLen > 1e-4) {
        bx /= bLen;
        bz /= bLen;
      } else {
        bx = 0;
        bz = 1;
      }

      const along = p / (RIBBON_POINTS - 1);
      // Graceful teardrop profile: tapered tip -> lush flowing midbody -> wispy tail
      const widthProfile = Math.sin(Math.pow(along, 0.72) * Math.PI);
      const halfW = (0.042 + clamp(r.pointsSpd[p] * 0.024, 0, 0.036)) * (0.35 + 0.85 * widthProfile);

      const ox = bx * 0.68 * tiltSign * halfW;
      const oy = 0.73 * halfW;
      const oz = bz * 0.68 * tiltSign * halfW;

      const v0 = baseV + p * 2;
      const v1 = v0 + 1;
      meshPos[v0 * 3] = px - ox;
      meshPos[v0 * 3 + 1] = clamp(py - oy, WATER_FLOOR_Y + 0.06, water.waterLevel + 0.16);
      meshPos[v0 * 3 + 2] = pz - oz;
      meshPos[v1 * 3] = px + ox;
      meshPos[v1 * 3 + 1] = clamp(py + oy, WATER_FLOOR_Y + 0.06, water.waterLevel + 0.16);
      meshPos[v1 * 3 + 2] = pz + oz;

      const dil = r.pointsDil[p];
      const spdNorm = clamp(r.pointsSpd[p] / 1.35, 0, 1);
      const tDil = clamp((1.0 - dil) / 0.46, 0, 1);
      // Rich underwater oceanic contrast: luminous white-cyan surface currents, deep marine teal return flow,
      // and warm sunlit amber-gold refraction inside slowed spacetime dilation eddies
      const depthMix = clamp((py - WATER_FLOOR_Y) / Math.max(0.4, water.waterLevel - WATER_FLOOR_Y), 0, 1);
      const cR = clamp(0.18 + depthMix * 0.48 + tDil * 0.56 + spdNorm * 0.16, 0, 1);
      const cG = clamp(0.68 + depthMix * 0.28 - tDil * 0.06 + spdNorm * 0.12, 0, 1);
      const cB = clamp(0.84 + depthMix * 0.14 - tDil * 0.48 + spdNorm * 0.06, 0, 1);

      meshCol[v0 * 3] = cR;
      meshCol[v0 * 3 + 1] = cG;
      meshCol[v0 * 3 + 2] = cB;
      meshCol[v1 * 3] = cR;
      meshCol[v1 * 3 + 1] = cG;
      meshCol[v1 * 3 + 2] = cB;

      const alphaVal = widthProfile * (0.28 + 0.72 * lifeFade) * (0.65 + 0.35 * spdNorm);
      meshAlpha[v0] = alphaVal;
      meshAlpha[v1] = alphaVal;
    }

    for (let p = 0; p < RIBBON_POINTS - 1; p++) {
      const o = segCursor * 6;
      posOut[o] = r.pointsX[p];
      posOut[o + 1] = r.pointsY[p];
      posOut[o + 2] = r.pointsZ[p];
      posOut[o + 3] = r.pointsX[p + 1];
      posOut[o + 4] = r.pointsY[p + 1];
      posOut[o + 5] = r.pointsZ[p + 1];

      const writeRibbonCol = (offset: number, ptIdx: number) => {
        const along = ptIdx / (RIBBON_POINTS - 1);
        const tailFade = (1.0 - along * 0.78) * (0.45 + 0.55 * lifeFade);
        const dil = r.pointsDil[ptIdx];
        const tDil = clamp((1.0 - dil) / 0.52, 0, 1);
        colOut[offset] = clamp((0.28 + tDil * 0.64) * tailFade, 0, 1);
        colOut[offset + 1] = clamp((0.86 - tDil * 0.14) * tailFade, 0, 1);
        colOut[offset + 2] = clamp((0.94 - tDil * 0.56) * tailFade, 0, 1);
      };

      writeRibbonCol(o, p);
      writeRibbonCol(o + 3, p + 1);
      segCursor++;
    }
  }

  // --- 2. Advect 240 Suspended 3D Oceanic Drift Motes / Micro-Current Tracers ---
  for (let i = 0; i < interior.tracers.length; i++) {
    const tr = interior.tracers[i];
    const s = sampleOceanCurrentField3D(
      water,
      tr.x,
      tr.y,
      tr.z,
      warp,
      interior.phaseXW,
      interior.phaseZW,
      interior.phaseYW
    );

    const localDt = dt * (0.55 + 0.45 * s.dilation);
    tr.vx += (s.vx - tr.vx) * Math.min(1, dt * 5.2);
    tr.vy += (s.vy - tr.vy) * Math.min(1, dt * 5.2);
    tr.vz += (s.vz - tr.vz) * Math.min(1, dt * 5.2);

    tr.x += tr.vx * localDt;
    tr.y += tr.vy * localDt;
    tr.z += tr.vz * localDt;
    tr.properTimeRate = s.dilation;
    tr.depthFrac = s.depthFrac;
    tr.age += localDt;

    dilSum += s.dilation;
    spdSum += Math.hypot(tr.vx, tr.vy, tr.vz);
    sampleCount++;

    const minY = Math.max(WATER_FLOOR_Y + 0.12, s.floorY + 0.07);
    const maxY = Math.max(minY + 0.12, s.waveSurfaceY - 0.10);
    if (tr.x > boundXZ) tr.x = -boundXZ + 0.08;
    else if (tr.x < -boundXZ) tr.x = boundXZ - 0.08;
    if (tr.z > boundXZ) tr.z = -boundXZ + 0.08;
    else if (tr.z < -boundXZ) tr.z = boundXZ - 0.08;
    tr.y = clamp(tr.y, minY, maxY);

    if (tr.age > 9.0) {
      tr.age = 0;
      const seed = (i + water.tick) * 0.6180339887;
      tr.x = ((seed % 1) * 2 - 1) * (boundXZ * 0.88);
      tr.z = (((seed * 1.618) % 1) * 2 - 1) * (boundXZ * 0.88);
      tr.y = minY + ((seed * 2.718) % 1) * Math.max(0.15, maxY - minY);
    }
  }

  interior.meanProperTimeRate = sampleCount > 0 ? dilSum / sampleCount : 0.86;
  interior.meanCurrentSpeedMs = sampleCount > 0 ? (spdSum / sampleCount) * 0.65 : 0.42;

  // --- 3. Advect & Record 3D Submerged Walker Wake-Current Trail ---
  // Existing wake samples visibly drift downstream with the live 3D ocean current!
  for (let k = 0; k < interior.worldlineCount; k++) {
    const sample = interior.worldline[k];
    const s = sampleOceanCurrentField3D(
      water,
      sample.x,
      sample.y,
      sample.z,
      warp,
      interior.phaseXW,
      interior.phaseZW,
      interior.phaseYW
    );
    sample.x = clamp(sample.x + s.vx * dt * 0.35, -boundXZ, boundXZ);
    sample.y = clamp(
      sample.y + s.vy * dt * 0.35,
      WATER_FLOOR_Y + 0.14,
      Math.max(WATER_FLOOR_Y + 0.22, s.waveSurfaceY - 0.09)
    );
    sample.z = clamp(sample.z + s.vz * dt * 0.35, -boundXZ, boundXZ);
  }

  interior.worldlineTimer += dt;
  if (water.walker.enabled && interior.worldlineTimer >= 0.055) {
    interior.worldlineTimer = 0;
    const wx = (water.walker.u - 0.5) * WATER_POOL_SIZE;
    const wz = (water.walker.v - 0.5) * WATER_POOL_SIZE;
    const wy = clamp(
      water.walker.footY + 0.72,
      WATER_FLOOR_Y + 0.18,
      Math.max(WATER_FLOOR_Y + 0.24, water.waterLevel - 0.10)
    );
    const s = sampleOceanCurrentField3D(
      water,
      wx,
      wy,
      wz,
      warp,
      interior.phaseXW,
      interior.phaseZW,
      interior.phaseYW
    );
    const sample = interior.worldline[interior.worldlineHead];
    sample.x = wx;
    sample.y = wy;
    sample.z = wz;
    sample.entropy = clamp(water.walker.walkingEntropyRateJK * 0.35, 0, 1);
    sample.dilation = s.dilation;
    interior.worldlineHead = (interior.worldlineHead + 1) % WORLDLINE_MAX;
    if (interior.worldlineCount < WORLDLINE_MAX) interior.worldlineCount++;
  }
}

export function getPatternOceanLabel(pattern: WaterPatternKind): string {
  switch (pattern) {
    case 'phase-vortex':
      return 'Mesoscale Eddy';
    case 'trabecular-channel':
      return 'Baroclinic Jet';
    case 'ricci-harmonics':
      return 'Rossby Gyre';
    default:
      return 'Ekman Gyre';
  }
}
