import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import { buildDiscoverySeed } from './spacetime';

export const WATER_GRID = 128;
export const WATER_CELLS = WATER_GRID * WATER_GRID;
export const WATER_POOL_SIZE = 10.0;
export const WATER_FLOOR_Y = -1.65;
export const WATER_LEVEL_MIN = -1.05;
export const WATER_LEVEL_MAX = 1.65;
export const WATER_MAX_DEPTH_M = WATER_LEVEL_MAX - WATER_FLOOR_Y;
export const WALKER_HEIGHT_M = 1.55;
export const WATER_DENSITY_KGM3 = 998.0; // Real fresh water at 20°C
export const WATER_TEMP_K = 293.15;      // 20°C in Kelvin for entropy ΔS = ΔE / T
export const GRAVITY_MS2 = 9.81;

export type WaterPatternKind =
  | 'minkowski-ripples'
  | 'phase-vortex'
  | 'trabecular-channel'
  | 'ricci-harmonics';

export type WalkerPosture = 'dry' | 'wading' | 'swimming' | 'submerged';

export interface WaterWalker {
  enabled: boolean;
  u: number; // normalized [0, 1] pool X
  v: number; // normalized [0, 1] pool Z
  yaw: number; // heading in radians (0 = +X, PI/2 = +Z)
  speed: number; // base dry walking speed in UV units/sec
  actualSpeed: number; // current speed after quadratic water drag
  stridePhase: number;
  lastFootSign: number;
  pathAngle: number;
  targetU: number | null;
  targetV: number | null;
  bobY: number;
  footY: number; // world Y of feet (lifts above seabed when swimming buoyantly)
  waterHeightAtFeet: number; // local wave surface offset + waterLevel
  localDepth: number; // water depth (m) at walker column
  submersionDepth: number; // how much of walker height is underwater (0 .. WALKER_HEIGHT_M)
  submersionRatio: number; // 0 = dry, 0.25 = ankle, 0.55 = waist, 0.85 = chest, 1.0 = fully submerged
  buoyancyForceN: number; // Archimedes upward force in Newtons
  dragFactor: number; // 0.30..1.0 speed retention after hydrodynamic drag
  diving: boolean; // true = actively submerging below surface
  posture: WalkerPosture;
  walkingEntropyRateJK: number; // instantaneous entropy generation rate (J/K per s)
  cumulativeEntropyJK: number;  // cumulative thermodynamic entropy shed by walking (J/K)
}

export type DroppedBodyMaterial = 'stone' | 'wood';

export interface FallingRock {
  id: number;
  material: DroppedBodyMaterial;
  densityGcm3: number; // stone = 2.65 (sinks), wood = 0.62 (floats via Archimedes buoyancy!)
  x: number; // world X in [-5, 5]
  y: number; // world Y
  z: number; // world Z in [-5, 5]
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  rotVx: number;
  rotVy: number;
  radius: number;
  variant: number; // 0..3 deterministic angular silhouette
  submersionRatio: number; // 0..1 fraction of body volume submerged
  phase: 'falling' | 'sinking' | 'floating' | 'settled';
  age: number;
  splashTimer: number; // > 0 shortly after impact for expanding foam ring
}

export interface SplashDroplet {
  active: boolean;
  kind: 'droplet' | 'bubble';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  life: number;
}

export interface WaterMetrics {
  tick: number;
  avgWaveAmp: number;
  peakWaveAmp: number;
  avgFlowSpeed: number;
  causticEnergy: number;
  foamCoveragePct: number;
  avgDilation: number;
  rockCount: number;
  // Real-world water physics metrics
  waterLevelM: number;
  avgDepthM: number;
  walkerSubmersionPct: number;
  walkerPosture: WalkerPosture;
  walkerBuoyancyN: number;
  walkingEntropyJK: number;
  avgTurbidityPct: number;
  avgTurbulence: number;
}

export interface SpacetimeWaterState {
  size: number;
  pattern: WaterPatternKind;
  tick: number;
  simTime: number;
  // Coupled Physical & Spacetime parameters
  waveSpeedC: number; // 0.5 .. 1.5
  gravityLensing: number; // 0 .. 1
  flowDrive: number; // 0 .. 1.5
  viscosity: number; // 0.004 .. 0.04
  waterLevel: number; // World Y of equilibrium water surface (-0.35 shallow .. +0.90 deep submersion)
  // Core 2D Shallow-Water PDE buffers
  height: Float32Array;
  heightPrev: Float32Array;
  velX: Float32Array;
  velZ: Float32Array;
  foam: Float32Array;
  caustics: Float32Array;
  // Real-world Walking Entropy, Vorticity & Sediment Turbidity fields
  entropy: Float32Array;   // 0..1 local thermodynamic / turbulent mixing entropy trail
  turbidity: Float32Array; // 0..1 suspended seabed silt stirred up by footsteps & impacts
  vorticity: Float32Array; // signed curl (dvz/dx - dvx/dz) from Von Kármán vortex shedding
  // Geometric Substrate channels
  seabed: Float32Array; // 0 = deep floor, 1 = emergent stone pier/obstacle
  obstacleMask: Uint8Array; // 1 = emergent solid stone obstacle protruding through water
  dilation: Float32Array; // local spacetime clock rate [0.42, 1.0]
  // Interactive physical entities coupled directly to the water PDE
  walker: WaterWalker;
  rocks: FallingRock[];
  droplets: SplashDroplet[];
  nextRockId: number;
  // Preallocated scratch buffers (zero GC in animation loop)
  heightNext: Float32Array;
  entropyNext: Float32Array;
  turbidityNext: Float32Array;
  rgbaBuffer: Uint8Array;        // R=height, G=foam, B=caustics, A=dilation
  physicsRgbaBuffer: Uint8Array; // R=turbidity, G=entropy, B=depthNorm, A=seabed
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Computes world Y of the solid seabed floor at a given normalized seabed height [0..1].
 */
export function seabedWorldY(seabedNorm: number): number {
  return WATER_FLOOR_Y + seabedNorm * 0.56;
}

/**
 * Generates the submerged seabed bathymetry, emergent solid obstacles, and local gravitational
 * time-dilation field for each Spacetime Water Pattern.
 */
function buildSubstrate(
  pattern: WaterPatternKind,
  gravityLensing: number
): { seabed: Float32Array; obstacleMask: Uint8Array; dilation: Float32Array } {
  const seabed = new Float32Array(WATER_CELLS);
  const obstacleMask = new Uint8Array(WATER_CELLS);
  const dilation = new Float32Array(WATER_CELLS);

  const n = WATER_GRID;
  const half = n * 0.5;

  if (pattern === 'trabecular-channel') {
    const femur256 = buildDiscoverySeed('femur-truss');
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const idx = z * n + x;
        const sx = x * 2;
        const sy = z * 2;
        const sum =
          femur256[sy * GRID_SIZE + sx] +
          femur256[sy * GRID_SIZE + sx + 1] +
          femur256[(sy + 1) * GRID_SIZE + sx] +
          femur256[(sy + 1) * GRID_SIZE + sx + 1];
        const boneDensity = sum * 0.25;
        const nx = (x - half) / half;
        const nz = (z - half) / half;
        const bowl = Math.min(1, (nx * nx + nz * nz) * 0.16);
        seabed[idx] = clamp(0.14 + bowl + boneDensity * 0.56, 0, 1);

        const d1 = Math.hypot(x - n * 0.36, z - n * 0.44);
        const d2 = Math.hypot(x - n * 0.64, z - n * 0.58);
        if (d1 < 7.5 || d2 < 6.5) {
          obstacleMask[idx] = 1;
          seabed[idx] = 1.0;
        }
        dilation[idx] = clamp(1.0 - gravityLensing * boneDensity * 0.52, 0.42, 1.0);
      }
    }
    return { seabed, obstacleMask, dilation };
  }

  for (let z = 0; z < n; z++) {
    const nz = (z - half) / half;
    for (let x = 0; x < n; x++) {
      const nx = (x - half) / half;
      const idx = z * n + x;
      const r = Math.hypot(nx, nz);

      if (pattern === 'minkowski-ripples') {
        const dA = Math.hypot(nx + 0.38, nz + 0.12);
        const dB = Math.hypot(nx - 0.36, nz - 0.16);
        const lensA = Math.exp(-(dA * dA) / 0.045);
        const lensB = Math.exp(-(dB * dB) / 0.045);
        const mass = clamp(lensA + lensB, 0, 1);
        const rimSlope = Math.max(0, Math.max(Math.abs(nx), Math.abs(nz)) - 0.86) * 2.4;
        seabed[idx] = clamp(0.12 + mass * 0.65 + rimSlope, 0, 1);
        if (dA < 0.095 || dB < 0.095) {
          obstacleMask[idx] = 1;
          seabed[idx] = 1.0;
        }
        dilation[idx] = clamp(1.0 - gravityLensing * mass * 0.55, 0.42, 1.0);
      } else if (pattern === 'phase-vortex') {
        const ring = 0.5 + 0.5 * Math.cos(r * 16.0);
        const funnel = clamp(0.08 + r * 0.38 + ring * 0.05, 0, 0.85);
        seabed[idx] = funnel;
        const coreMass = Math.exp(-(r * r) / 0.055);
        dilation[idx] = clamp(1.0 - gravityLensing * coreMass * 0.56, 0.42, 1.0);
      } else {
        const theta = Math.atan2(nz, nx);
        const starR = 0.48 + 0.14 * Math.cos(5 * theta);
        const distToStar = Math.abs(r - starR);
        const ridge = Math.exp(-(distToStar * distToStar) / 0.024);
        const centerHub = Math.exp(-(r * r) / 0.055);
        const mass = clamp(ridge * 0.88 + centerHub, 0, 1);
        seabed[idx] = clamp(0.14 + mass * 0.62, 0, 1);
        if (r < 0.09) {
          obstacleMask[idx] = 1;
          seabed[idx] = 1.0;
        }
        dilation[idx] = clamp(1.0 - gravityLensing * mass * 0.56, 0.42, 1.0);
      }
    }
  }

  return { seabed, obstacleMask, dilation };
}

export function createSpacetimeWater(options?: {
  pattern?: WaterPatternKind;
  waveSpeedC?: number;
  gravityLensing?: number;
  flowDrive?: number;
  waterLevel?: number;
}): SpacetimeWaterState {
  const pattern = options?.pattern ?? 'minkowski-ripples';
  const waveSpeedC = clamp(options?.waveSpeedC ?? 1.0, 0.5, 1.5);
  const gravityLensing = clamp(options?.gravityLensing ?? 0.65, 0, 1);
  const flowDrive = clamp(options?.flowDrive ?? 0.9, 0, 1.5);
  const waterLevel = clamp(options?.waterLevel ?? 0.65, WATER_LEVEL_MIN, WATER_LEVEL_MAX);

  const { seabed, obstacleMask, dilation } = buildSubstrate(pattern, gravityLensing);
  const droplets: SplashDroplet[] = Array.from({ length: 96 }, () => ({
    active: false,
    kind: 'droplet',
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    scale: 1,
    life: 0,
  }));

  const state: SpacetimeWaterState = {
    size: WATER_GRID,
    pattern,
    tick: 0,
    simTime: 0,
    waveSpeedC,
    gravityLensing,
    flowDrive,
    viscosity: 0.012,
    waterLevel,
    height: new Float32Array(WATER_CELLS),
    heightPrev: new Float32Array(WATER_CELLS),
    velX: new Float32Array(WATER_CELLS),
    velZ: new Float32Array(WATER_CELLS),
    foam: new Float32Array(WATER_CELLS),
    caustics: new Float32Array(WATER_CELLS),
    entropy: new Float32Array(WATER_CELLS),
    turbidity: new Float32Array(WATER_CELLS),
    vorticity: new Float32Array(WATER_CELLS),
    seabed,
    obstacleMask,
    dilation,
    walker: {
      enabled: true,
      u: 0.26,
      v: 0.68,
      yaw: -0.45,
      speed: 0.145,
      actualSpeed: 0.11,
      stridePhase: 0,
      lastFootSign: 1,
      pathAngle: 0.3,
      targetU: null,
      targetV: null,
      bobY: 0,
      footY: WATER_FLOOR_Y + 0.1,
      waterHeightAtFeet: waterLevel,
      localDepth: Math.max(0, waterLevel - (WATER_FLOOR_Y + 0.1)),
      submersionDepth: 0.65,
      submersionRatio: 0.42,
      buoyancyForceN: 280,
      dragFactor: 0.72,
      diving: false,
      posture: 'wading',
      walkingEntropyRateJK: 0,
      cumulativeEntropyJK: 0,
    },
    rocks: [],
    droplets,
    nextRockId: 1,
    heightNext: new Float32Array(WATER_CELLS),
    entropyNext: new Float32Array(WATER_CELLS),
    turbidityNext: new Float32Array(WATER_CELLS),
    rgbaBuffer: new Uint8Array(WATER_CELLS * 4),
    physicsRgbaBuffer: new Uint8Array(WATER_CELLS * 4),
  };

  // Seed initial crisp disturbance so the first frame shows active water
  if (pattern === 'minkowski-ripples') {
    injectWaterImpulse(state, 0.28, 0.32, 0.055, 0.85);
    injectWaterImpulse(state, 0.72, 0.68, 0.055, 0.85);
  } else if (pattern === 'phase-vortex') {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      injectWaterImpulse(state, 0.5 + Math.cos(a) * 0.26, 0.5 + Math.sin(a) * 0.26, 0.05, 0.72);
    }
  } else if (pattern === 'trabecular-channel') {
    injectWaterImpulse(state, 0.16, 0.5, 0.07, 0.9);
    injectWaterImpulse(state, 0.48, 0.34, 0.05, 0.65);
  } else {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      injectWaterImpulse(state, 0.5 + Math.cos(a) * 0.34, 0.5 + Math.sin(a) * 0.34, 0.045, 0.78);
    }
  }

  packWaterTexture(state);
  return state;
}

export function setWaterLevel(state: SpacetimeWaterState, level: number): void {
  state.waterLevel = clamp(level, WATER_LEVEL_MIN, WATER_LEVEL_MAX);
}

export function setWalkerDiving(state: SpacetimeWaterState, diving: boolean): void {
  state.walker.diving = diving;
}

function isObstacleNearUv(state: SpacetimeWaterState, u: number, v: number, padCells = 3): boolean {
  const n = state.size;
  const cx = clamp(Math.round(u * (n - 1)), 0, n - 1);
  const cz = clamp(Math.round(v * (n - 1)), 0, n - 1);
  for (let dz = -padCells; dz <= padCells; dz++) {
    const gz = cz + dz;
    if (gz < 2 || gz >= n - 2) return true;
    const row = gz * n;
    for (let dx = -padCells; dx <= padCells; dx++) {
      const gx = cx + dx;
      if (gx < 2 || gx >= n - 2) return true;
      if (state.obstacleMask[row + gx] === 1) return true;
    }
  }
  return false;
}

function spawnAirBubble(state: SpacetimeWaterState, x: number, y: number, z: number, count = 1): void {
  let spawned = 0;
  for (let i = 0; i < state.droplets.length && spawned < count; i++) {
    const d = state.droplets[i];
    if (d.active && d.life > 0.12) continue;
    const ang = (state.tick * 0.73 + spawned * 2.1) % (Math.PI * 2);
    d.active = true;
    d.kind = 'bubble';
    d.x = x + Math.cos(ang) * 0.08;
    d.y = y;
    d.z = z + Math.sin(ang) * 0.08;
    d.vx = Math.cos(ang) * 0.14;
    d.vy = 0.75 + ((i * 13) % 7) * 0.08; // Buoyant air rising through water
    d.vz = Math.sin(ang) * 0.14;
    d.scale = 0.55 + ((i * 7) % 5) * 0.11;
    d.life = 1.4;
    spawned++;
  }
}

/**
 * Spawns a 3D falling body above the water pool at normalized (u, v).
 * Supports both dense 'stone' (ρ = 2.65 g/cm³, sinks & kicks up seabed silt)
 * and buoyant 'wood' (ρ = 0.62 g/cm³, plunges then bobs up & floats via Archimedes buoyancy!).
 */
export function spawnFallingRock(
  state: SpacetimeWaterState,
  u?: number,
  v?: number,
  radius?: number,
  material: DroppedBodyMaterial = 'stone'
): FallingRock {
  const id = state.nextRockId++;
  let targetU = u ?? (0.24 + ((id * 0.6180339887) % 1) * 0.52);
  let targetV = v ?? (0.24 + ((id * 0.3819660113 + 0.17) % 1) * 0.52);

  for (let attempt = 0; attempt < 8 && isObstacleNearUv(state, targetU, targetV, 4); attempt++) {
    const a = attempt * 1.1 + id;
    targetU = clamp(targetU + Math.cos(a) * 0.14, 0.16, 0.84);
    targetV = clamp(targetV + Math.sin(a) * 0.14, 0.16, 0.84);
  }

  const rockRadius = clamp(radius ?? (0.19 + ((id * 37) % 10) * 0.014), 0.16, 0.34);
  const worldX = (targetU - 0.5) * WATER_POOL_SIZE;
  const worldZ = (targetV - 0.5) * WATER_POOL_SIZE;

  const rock: FallingRock = {
    id,
    material,
    densityGcm3: material === 'wood' ? 0.62 : 2.65,
    x: worldX,
    y: state.waterLevel + 1.85 + (id % 3) * 0.28,
    z: worldZ,
    vx: (((id * 19) % 11) - 5) * 0.04,
    vy: -0.6,
    vz: (((id * 29) % 11) - 5) * 0.04,
    rotX: (id * 1.1) % 6.28,
    rotY: (id * 2.3) % 6.28,
    rotZ: (id * 0.7) % 6.28,
    rotVx: 2.2 - (id % 3) * 0.8,
    rotVy: -1.8 + (id % 4) * 0.6,
    radius: rockRadius,
    variant: id % 4,
    submersionRatio: 0,
    phase: 'falling',
    age: 0,
    splashTimer: 0,
  };

  state.rocks.push(rock);
  if (state.rocks.length > 14) {
    state.rocks.shift();
  }
  return rock;
}

export function clearFallingRocks(state: SpacetimeWaterState): void {
  state.rocks = [];
  for (let i = 0; i < state.droplets.length; i++) {
    state.droplets[i].active = false;
  }
}

export function setWalkerTarget(
  state: SpacetimeWaterState,
  u: number | null,
  v: number | null
): void {
  state.walker.targetU = u !== null ? clamp(u, 0.14, 0.86) : null;
  state.walker.targetV = v !== null ? clamp(v, 0.14, 0.86) : null;
}

function triggerRockWaterImpact(state: SpacetimeWaterState, rock: FallingRock, impactSpeed: number): void {
  const n = state.size;
  const u = clamp(rock.x / WATER_POOL_SIZE + 0.5, 0.04, 0.96);
  const v = clamp(rock.z / WATER_POOL_SIZE + 0.5, 0.04, 0.96);
  const cx = u * (n - 1);
  const cz = v * (n - 1);

  const densityScale = rock.material === 'wood' ? 0.72 : 1.0;
  const momentum = clamp((impactSpeed / 7.5) * (rock.radius / 0.24) * densityScale, 0.45, 1.35);
  const innerRad = Math.max(2.5, rock.radius * (n / WATER_POOL_SIZE) * 1.55);
  const outerRad = innerRad * 2.3;
  const radCeil = Math.ceil(outerRad);

  const x0 = Math.max(2, Math.floor(cx - radCeil));
  const x1 = Math.min(n - 3, Math.ceil(cx + radCeil));
  const z0 = Math.max(2, Math.floor(cz - radCeil));
  const z1 = Math.min(n - 3, Math.ceil(cz + radCeil));

  for (let z = z0; z <= z1; z++) {
    const dz = z - cz;
    const row = z * n;
    for (let x = x0; x <= x1; x++) {
      const idx = row + x;
      if (state.obstacleMask[idx] === 1) continue;
      const dx = x - cx;
      const dist = Math.hypot(dx, dz);
      if (dist > outerRad) continue;

      if (dist < innerRad) {
        const t = 1 - dist / innerRad;
        state.height[idx] = clamp(state.height[idx] - 0.72 * momentum * t * t, -0.95, 0.95);
        state.foam[idx] = clamp(state.foam[idx] + 0.45 * t * momentum, 0, 0.85);
        state.entropy[idx] = clamp(state.entropy[idx] + 0.42 * t * momentum, 0, 1);
      } else {
        const ringPos = (dist - innerRad) / (outerRad - innerRad);
        const rim = Math.sin(ringPos * Math.PI);
        state.height[idx] = clamp(state.height[idx] + 0.48 * momentum * rim, -0.95, 0.95);
        const invD = dist > 1e-4 ? 1 / dist : 0;
        state.velX[idx] = clamp(state.velX[idx] + dx * invD * 0.55 * rim * momentum, -1.5, 1.5);
        state.velZ[idx] = clamp(state.velZ[idx] + dz * invD * 0.55 * rim * momentum, -1.5, 1.5);
        state.foam[idx] = clamp(state.foam[idx] + 0.52 * rim * momentum, 0, 0.85);
        state.entropy[idx] = clamp(state.entropy[idx] + 0.25 * rim * momentum, 0, 1);
      }
    }
  }

  // Spawn ballistic 3D liquid crown splash droplets
  const dropCount = 16;
  let spawned = 0;
  for (let i = 0; i < state.droplets.length && spawned < dropCount; i++) {
    const d = state.droplets[i];
    if (d.active && d.life > 0.15) continue;
    const angle = (spawned / dropCount) * Math.PI * 2 + rock.id * 0.7;
    const radialSpeed = (1.1 + ((spawned * 17 + rock.id * 7) % 10) * 0.14) * momentum;
    const upSpeed = (2.8 + ((spawned * 23 + rock.id * 11) % 10) * 0.24) * momentum;
    d.active = true;
    d.kind = 'droplet';
    d.x = rock.x + Math.cos(angle) * rock.radius * 0.75;
    d.y = state.waterLevel + 0.08;
    d.z = rock.z + Math.sin(angle) * rock.radius * 0.75;
    d.vx = Math.cos(angle) * radialSpeed;
    d.vy = upSpeed;
    d.vz = Math.sin(angle) * radialSpeed;
    d.scale = 0.7 + ((spawned * 13) % 7) * 0.11;
    d.life = 0.75 + ((spawned * 11) % 5) * 0.08;
    spawned++;
  }
}

/**
 * Steps the wading/swimming/submerged walker, sinking stones, floating wood blocks,
 * splash droplets, and rising air bubbles—coupling submergibility, Archimedes buoyancy,
 * quadratic water drag, and walking entropy directly with the 2D Shallow-Water PDE.
 */
function stepWaterEntities(state: SpacetimeWaterState, dt: number): void {
  const n = state.size;
  const surfaceBaseY = state.waterLevel;

  // --- 1. Submergible Walker Kinematics + Buoyancy + Drag + Walking Entropy ---
  const w = state.walker;
  if (w.enabled) {
    let goalU: number;
    let goalV: number;
    if (w.targetU !== null && w.targetV !== null) {
      goalU = w.targetU;
      goalV = w.targetV;
      if (Math.hypot(goalU - w.u, goalV - w.v) < 0.04) {
        w.targetU = null;
        w.targetV = null;
      }
    } else {
      w.pathAngle += dt * 0.32;
      goalU = 0.5 + Math.sin(w.pathAngle) * 0.31;
      goalV = 0.5 + Math.sin(w.pathAngle * 2.0) * 0.24;
    }

    let desiredYaw = Math.atan2(goalV - w.v, goalU - w.u);
    const probeDist = 0.085;
    const probeU = w.u + Math.cos(desiredYaw) * probeDist;
    const probeV = w.v + Math.sin(desiredYaw) * probeDist;
    if (isObstacleNearUv(state, probeU, probeV, 4)) {
      for (const offset of [0.65, -0.65, 1.25, -1.25, 2.0]) {
        const altYaw = desiredYaw + offset;
        if (
          !isObstacleNearUv(
            state,
            w.u + Math.cos(altYaw) * probeDist,
            w.v + Math.sin(altYaw) * probeDist,
            4
          )
        ) {
          desiredYaw = altYaw;
          break;
        }
      }
    }

    let diff = desiredYaw - w.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    w.yaw += clamp(diff, -dt * 3.0, dt * 3.0);

    const curGx = clamp(Math.round(w.u * (n - 1)), 1, n - 2);
    const curGz = clamp(Math.round(w.v * (n - 1)), 1, n - 2);
    const curCellIdx = curGz * n + curGx;

    const floorY = seabedWorldY(state.seabed[curCellIdx]);
    const localWaveY = state.height[curCellIdx] * 0.22;
    const localSurfaceY = surfaceBaseY + localWaveY;
    const columnWaterDepth = Math.max(0, localSurfaceY - floorY);
    w.localDepth = columnWaterDepth;
    w.waterHeightAtFeet = localSurfaceY;

    // Submergibility & Archimedes Buoyancy vertical equilibrium:
    // - Walking/wading: feet rest on seabed
    // - Deep water (> 72% standing height) & NOT diving: Archimedes buoyancy lifts walker into buoyant swimming
    // - Diving: walker adopts prone horizontal profile (~0.65x upright height) and submerges fully underwater!
    const effectiveHeight = w.diving ? WALKER_HEIGHT_M * 0.65 : WALKER_HEIGHT_M;
    let targetFootY = floorY;
    if (w.diving && columnWaterDepth > 0.35) {
      targetFootY = Math.max(floorY + 0.04, localSurfaceY - effectiveHeight * 1.25);
    } else if (columnWaterDepth > WALKER_HEIGHT_M * 0.72) {
      targetFootY = localSurfaceY - WALKER_HEIGHT_M * 0.80;
    }
    w.footY += (targetFootY - w.footY) * Math.min(1, dt * 6.5);

    w.submersionDepth = clamp(localSurfaceY - w.footY, 0, WALKER_HEIGHT_M);
    w.submersionRatio = clamp(w.submersionDepth / effectiveHeight, 0, 1);

    // Real Archimedes buoyancy force: F_b = ρ_water * g * V_displaced (human volume ~0.072 m³)
    const humanVolumeM3 = 0.072;
    w.buoyancyForceN = WATER_DENSITY_KGM3 * GRAVITY_MS2 * humanVolumeM3 * w.submersionRatio;

    // Posture classification based on real submersion fraction
    if (w.submersionRatio < 0.06) {
      w.posture = 'dry';
    } else if (w.diving && w.submersionRatio >= 0.82) {
      w.posture = 'submerged';
    } else if (w.submersionRatio >= 0.72) {
      w.posture = 'swimming';
    } else {
      w.posture = 'wading';
    }

    // Real Quadratic Hydrodynamic Drag slows stride speed as submersion deepens
    // Dry = 1.0x, knee = 0.72x, waist = 0.54x, chest/swimming = 0.42x
    w.dragFactor = clamp(1.0 - 0.62 * Math.pow(w.submersionRatio, 1.15), 0.36, 1.0);

    const prevU = w.u;
    const prevV = w.v;
    const localClock = state.dilation[curCellIdx];
    const effectiveSpeed = w.speed * w.dragFactor * (0.78 + 0.22 * localClock);
    w.actualSpeed = effectiveSpeed;

    // Current advection: deeper submersion means the water current pushes the walker more!
    const advectScale = 0.028 * w.submersionRatio * dt;
    const moveDu = Math.cos(w.yaw) * effectiveSpeed * dt + state.velX[curCellIdx] * advectScale;
    const moveDv = Math.sin(w.yaw) * effectiveSpeed * dt + state.velZ[curCellIdx] * advectScale;

    const nextU = clamp(w.u + moveDu, 0.11, 0.89);
    const nextV = clamp(w.v + moveDv, 0.11, 0.89);

    if (!isObstacleNearUv(state, nextU, nextV, 3)) {
      w.u = nextU;
      w.v = nextV;
    } else {
      w.yaw += 0.9;
    }

    const strideRate = w.posture === 'swimming' || w.posture === 'submerged' ? 3.2 : 4.4 * w.dragFactor;
    w.stridePhase += dt * strideRate;
    w.bobY =
      w.posture === 'swimming' || w.posture === 'submerged'
        ? Math.sin(w.stridePhase * 0.8) * 0.032
        : Math.abs(Math.sin(w.stridePhase)) * 0.045 * (1 - w.submersionRatio * 0.45);

    const dirX = Math.cos(w.yaw);
    const dirZ = Math.sin(w.yaw);
    const movedDistUv = Math.hypot(w.u - prevU, w.v - prevV);
    const movedSpeedMs = (movedDistUv * WATER_POOL_SIZE) / Math.max(dt, 1e-4);

    if (movedDistUv > 1e-5 && w.submersionRatio > 0.04) {
      // --- Real Walking Entropy & Kelvin Wake + Von Kármán Vortex Shedding ---
      // Hydrodynamic drag power dissipated into turbulent eddies: P_diss = 0.5 * ρ * C_d * A_sub * v³
      const frontalAreaM2 = 0.52 * w.submersionRatio;
      const cd = 1.05;
      const powerDissipatedW = 0.5 * WATER_DENSITY_KGM3 * cd * frontalAreaM2 * Math.pow(movedSpeedMs, 3);
      // Thermodynamic entropy production rate ΔS/dt = P_diss / T (plus scaled eddy mixing index)
      const dSdt = powerDissipatedW / WATER_TEMP_K;
      w.walkingEntropyRateJK = dSdt;
      w.cumulativeEntropyJK += dSdt * dt;

      const wakeScale = clamp(0.45 + w.submersionRatio * 0.95, 0.4, 1.35);
      const bowU = clamp(w.u + dirX * 0.018, 0.04, 0.96);
      const bowV = clamp(w.v + dirZ * 0.018, 0.04, 0.96);
      const sternU = clamp(w.u - dirX * 0.022, 0.04, 0.96);
      const sternV = clamp(w.v - dirZ * 0.022, 0.04, 0.96);

      injectWaterImpulse(state, bowU, bowV, 0.025, 0.14 * wakeScale);
      injectWaterImpulse(state, sternU, sternV, 0.028, -0.14 * wakeScale);

      // Shed counter-rotating Von Kármán eddies + entropy + seabed silt turbidity behind legs
      const cx = clamp(Math.round(w.u * (n - 1)), 3, n - 4);
      const cz = clamp(Math.round(w.v * (n - 1)), 3, n - 4);
      const footNearBed = Math.max(0, 1.0 - (w.footY - floorY) * 2.2); // Only kicks up silt if feet touch/near seabed!
      const vortexSign = Math.sin(w.stridePhase * 1.5) >= 0 ? 1 : -1;

      for (let dz = -3; dz <= 3; dz++) {
        const row = (cz + dz) * n;
        for (let dx = -3; dx <= 3; dx++) {
          const r2 = dx * dx + dz * dz;
          if (r2 > 9) continue;
          const idx = row + (cx + dx);
          if (state.obstacleMask[idx] === 1) continue;
          const g = Math.exp(-r2 / 3.8);

          // Tangential vortex swirl + forward wake momentum
          const swirlX = -dz * 0.055 * vortexSign * wakeScale * g;
          const swirlZ = dx * 0.055 * vortexSign * wakeScale * g;
          state.velX[idx] = clamp(state.velX[idx] + (dirX * 0.14 * wakeScale + swirlX) * g, -1.5, 1.5);
          state.velZ[idx] = clamp(state.velZ[idx] + (dirZ * 0.14 * wakeScale + swirlZ) * g, -1.5, 1.5);
          state.foam[idx] = clamp(state.foam[idx] + 0.055 * wakeScale * g, 0, 0.78);
          state.entropy[idx] = clamp(state.entropy[idx] + 0.14 * wakeScale * g, 0, 1.0);
          if (footNearBed > 0.08) {
            // Resuspend sandy seabed silt into trailing turbidity plume!
            state.turbidity[idx] = clamp(
              state.turbidity[idx] + 0.11 * footNearBed * wakeScale * g,
              0,
              1.0
            );
          }
        }
      }

      // Alternating left/right footstep plunge ripples & silt puffs
      const footSign = Math.sin(w.stridePhase) >= 0 ? 1 : -1;
      if (footSign !== w.lastFootSign) {
        w.lastFootSign = footSign;
        const perpX = -dirZ * footSign * 0.022;
        const perpZ = dirX * footSign * 0.022;
        const fu = clamp(w.u + perpX, 0.05, 0.95);
        const fv = clamp(w.v + perpZ, 0.05, 0.95);
        injectWaterImpulse(state, fu, fv, 0.032, 0.30 * wakeScale);

        const fx = clamp(Math.round(fu * (n - 1)), 2, n - 3);
        const fz = clamp(Math.round(fv * (n - 1)), 2, n - 3);
        state.entropy[fz * n + fx] = clamp(state.entropy[fz * n + fx] + 0.38 * wakeScale, 0, 1);
        if (footNearBed > 0.1) {
          state.turbidity[fz * n + fx] = clamp(state.turbidity[fz * n + fx] + 0.34 * footNearBed, 0, 1);
        }
      }

      // Rising underwater air bubbles when swimming deeply or fully submerged!
      if (w.submersionRatio >= 0.78 && state.tick % 5 === 0) {
        const wx = (w.u - 0.5) * WATER_POOL_SIZE;
        const wz = (w.v - 0.5) * WATER_POOL_SIZE;
        const mouthY = Math.min(localSurfaceY - 0.08, w.footY + WALKER_HEIGHT_M * 0.82);
        spawnAirBubble(state, wx, mouthY, wz, w.posture === 'submerged' ? 2 : 1);
      }
    } else {
      w.walkingEntropyRateJK *= 0.85;
    }
  }

  // --- 2. Falling / Sinking / Buoyant Floating Bodies (Real Archimedes Density Physics) ---
  for (let i = 0; i < state.rocks.length; i++) {
    const rock = state.rocks[i];
    rock.age += dt;
    if (rock.splashTimer > 0) {
      rock.splashTimer = Math.max(0, rock.splashTimer - dt);
    }

    const ru = clamp(rock.x / WATER_POOL_SIZE + 0.5, 0.03, 0.97);
    const rv = clamp(rock.z / WATER_POOL_SIZE + 0.5, 0.03, 0.97);
    const rx = clamp(Math.round(ru * (n - 1)), 1, n - 2);
    const rz = clamp(Math.round(rv * (n - 1)), 1, n - 2);
    const rIdx = rz * n + rx;
    const localSurfY = surfaceBaseY + state.height[rIdx] * 0.22;
    const floorRestY = seabedWorldY(state.seabed[rIdx]) + rock.radius * 0.68;

    // Continuous submerged volume fraction (0 above water .. 1 completely underwater)
    rock.submersionRatio = clamp((localSurfY - (rock.y - rock.radius)) / (2 * rock.radius), 0, 1);

    if (rock.phase === 'falling') {
      rock.vy -= GRAVITY_MS2 * dt;
      rock.x = clamp(rock.x + rock.vx * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.y += rock.vy * dt;
      rock.z = clamp(rock.z + rock.vz * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.rotX += rock.rotVx * dt;
      rock.rotY += rock.rotVy * dt;

      if (rock.y - rock.radius * 0.35 <= localSurfY) {
        const impactSpeed = Math.abs(rock.vy);
        triggerRockWaterImpact(state, rock, impactSpeed);
        rock.phase = rock.densityGcm3 < 1.0 ? 'floating' : 'sinking';
        rock.splashTimer = 0.65;
        rock.vy *= 0.36;
        rock.vx *= 0.45;
        rock.vz *= 0.45;
      }
    } else if (rock.phase === 'floating') {
      // Archimedes buoyancy: a_net = g * (ρ_water / ρ_body * submersionRatio - 1)
      // For wood (ρ = 0.62 g/cm³), equilibrium is ~62% submerged, bobbing naturally on waves!
      const buoyAccel = GRAVITY_MS2 * ((1.0 / rock.densityGcm3) * rock.submersionRatio - 1.0);
      const drag = Math.exp(-3.4 * dt);
      rock.vy = (rock.vy + buoyAccel * dt) * drag;
      // Drift with local water current & walker wake!
      rock.vx = (rock.vx + (state.velX[rIdx] * 1.4 - rock.vx) * dt * 2.4) * Math.exp(-0.8 * dt);
      rock.vz = (rock.vz + (state.velZ[rIdx] * 1.4 - rock.vz) * dt * 2.4) * Math.exp(-0.8 * dt);
      rock.x = clamp(rock.x + rock.vx * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.y = Math.max(floorRestY, rock.y + rock.vy * dt);
      rock.z = clamp(rock.z + rock.vz * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.rotX += (rock.rotVx * 0.15 + state.velZ[rIdx] * 0.4) * dt;
      rock.rotY += rock.rotVy * 0.12 * dt;
    } else if (rock.phase === 'sinking') {
      // True net gravity minus Archimedes buoyancy: a = -g * (1 - ρ_water / ρ_stone)
      const netDownAccel = GRAVITY_MS2 * (1.0 - (1.0 / rock.densityGcm3) * rock.submersionRatio);
      const drag = Math.exp(-3.8 * dt);
      rock.vy = (rock.vy - netDownAccel * dt) * drag;
      rock.vx = (rock.vx + state.velX[rIdx] * 0.35 * dt) * drag;
      rock.vz = (rock.vz + state.velZ[rIdx] * 0.35 * dt) * drag;
      rock.x = clamp(rock.x + rock.vx * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.y += rock.vy * dt;
      rock.z = clamp(rock.z + rock.vz * dt, -WATER_POOL_SIZE * 0.44, WATER_POOL_SIZE * 0.44);
      rock.rotX += rock.rotVx * dt * 0.25;
      rock.rotY += rock.rotVy * dt * 0.25;

      if (rock.y <= floorRestY) {
        rock.y = floorRestY;
        rock.vx = 0;
        rock.vy = 0;
        rock.vz = 0;
        rock.phase = 'settled';
        // Floor impact kicks up a realistic radial seabed silt plume!
        for (let dz = -5; dz <= 5; dz++) {
          for (let dx = -5; dx <= 5; dx++) {
            const d2 = dx * dx + dz * dz;
            if (d2 > 25) continue;
            const gx = clamp(rx + dx, 1, n - 2);
            const gz = clamp(rz + dz, 1, n - 2);
            const g = Math.exp(-d2 / 8.5);
            state.turbidity[gz * n + gx] = clamp(state.turbidity[gz * n + gx] + 0.72 * g, 0, 1);
          }
        }
      }
    }
  }

  // --- 3. Ballistic Crown Splash Droplets & Rising Underwater Air Bubbles ---
  for (let i = 0; i < state.droplets.length; i++) {
    const d = state.droplets[i];
    if (!d.active) continue;
    d.life -= dt;
    if (d.kind === 'bubble') {
      // Rising air bubble wobbles gently upward and pops with a tiny surface ripple!
      d.x += (d.vx + Math.sin(state.simTime * 7.0 + i) * 0.08) * dt;
      d.y += d.vy * dt;
      d.z += (d.vz + Math.cos(state.simTime * 6.5 + i) * 0.08) * dt;
      if (d.y >= surfaceBaseY || d.life <= 0) {
        const du = d.x / WATER_POOL_SIZE + 0.5;
        const dv = d.z / WATER_POOL_SIZE + 0.5;
        if (du > 0.04 && du < 0.96 && dv > 0.04 && dv < 0.96) {
          injectWaterImpulse(state, du, dv, 0.015, 0.09);
        }
        d.active = false;
      }
    } else {
      d.vy -= GRAVITY_MS2 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y <= surfaceBaseY && d.vy < 0) {
        const du = d.x / WATER_POOL_SIZE + 0.5;
        const dv = d.z / WATER_POOL_SIZE + 0.5;
        if (du > 0.04 && du < 0.96 && dv > 0.04 && dv < 0.96) {
          injectWaterImpulse(state, du, dv, 0.018, 0.14);
        }
        d.active = false;
      } else if (d.life <= 0) {
        d.active = false;
      }
    }
  }
}

export function updateWaterGravityLensing(
  state: SpacetimeWaterState,
  gravityLensing: number
): void {
  state.gravityLensing = clamp(gravityLensing, 0, 1);
  const { dilation } = buildSubstrate(state.pattern, state.gravityLensing);
  state.dilation.set(dilation);
}

export function injectWaterImpulse(
  state: SpacetimeWaterState,
  u: number,
  v: number,
  radiusUv = 0.045,
  strength = 0.85
): void {
  const n = state.size;
  const cx = clamp(u, 0.03, 0.97) * (n - 1);
  const cz = clamp(v, 0.03, 0.97) * (n - 1);
  const rad = Math.max(2, Math.round(radiusUv * n));
  const r2Max = rad * rad;
  const sigma2 = Math.max(2.0, r2Max * 0.32);

  const x0 = Math.max(2, Math.floor(cx - rad));
  const x1 = Math.min(n - 3, Math.ceil(cx + rad));
  const z0 = Math.max(2, Math.floor(cz - rad));
  const z1 = Math.min(n - 3, Math.ceil(cz + rad));

  for (let z = z0; z <= z1; z++) {
    const dz = z - cz;
    const row = z * n;
    for (let x = x0; x <= x1; x++) {
      const idx = row + x;
      if (state.obstacleMask[idx] === 1) continue;
      const dx = x - cx;
      const r2 = dx * dx + dz * dz;
      if (r2 > r2Max) continue;
      const falloff = Math.exp(-r2 / sigma2);
      state.height[idx] = clamp(state.height[idx] + strength * falloff, -1.4, 1.4);
      state.foam[idx] = clamp(state.foam[idx] + Math.abs(strength) * falloff * 0.45, 0, 1);
      state.entropy[idx] = clamp(state.entropy[idx] + Math.abs(strength) * falloff * 0.18, 0, 1);
    }
  }
}

export function stampWaterWake(
  state: SpacetimeWaterState,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  strength = 0.65
): number {
  const n = state.size;
  const du = u1 - u0;
  const dv = v1 - v0;
  const distCells = Math.hypot(du * n, dv * n);
  const steps = Math.max(1, Math.ceil(distCells * 0.9));
  const invLen = distCells > 1e-4 ? 1 / Math.hypot(du, dv) : 0;
  const dirX = du * invLen;
  const dirZ = dv * invLen;
  let affected = 0;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = clamp(u0 + du * t, 0.03, 0.97) * (n - 1);
    const cz = clamp(v0 + dv * t, 0.03, 0.97) * (n - 1);
    const rad = 4;

    const x0 = Math.max(2, Math.floor(cx - rad));
    const x1 = Math.min(n - 3, Math.ceil(cx + rad));
    const z0 = Math.max(2, Math.floor(cz - rad));
    const z1 = Math.min(n - 3, Math.ceil(cz + rad));

    for (let z = z0; z <= z1; z++) {
      const dz = z - cz;
      const row = z * n;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (state.obstacleMask[idx] === 1) continue;
        const dx = x - cx;
        const r2 = dx * dx + dz * dz;
        if (r2 > rad * rad) continue;
        const w = Math.exp(-r2 / 6.8);
        const wakeProfile = r2 < 3.6 ? -0.42 : 0.48;
        state.height[idx] = clamp(state.height[idx] + strength * wakeProfile * w * 0.24, -0.95, 0.95);
        state.velX[idx] = clamp(state.velX[idx] + dirX * w * 0.38, -1.5, 1.5);
        state.velZ[idx] = clamp(state.velZ[idx] + dirZ * w * 0.38, -1.5, 1.5);
        state.foam[idx] = clamp(state.foam[idx] + w * 0.22, 0, 0.85);
        state.entropy[idx] = clamp(state.entropy[idx] + w * 0.26, 0, 1);
        state.turbidity[idx] = clamp(state.turbidity[idx] + w * 0.16, 0, 1);
        affected++;
      }
    }
  }
  return affected;
}

/**
 * Advances the coupled Real-World Shallow-Water PDE + Walking Entropy + Turbidity Advection-Diffusion
 * + Submergible Walker / Floating Wood / Sinking Rock Physics.
 */
export function stepSpacetimeWater(state: SpacetimeWaterState, dt = 1 / 60): void {
  const n = state.size;
  const {
    height,
    heightPrev,
    heightNext,
    velX,
    velZ,
    foam,
    caustics,
    entropy,
    entropyNext,
    turbidity,
    turbidityNext,
    vorticity,
    seabed,
    obstacleMask,
    dilation,
    pattern,
  } = state;

  const nextTick = state.tick + 1;
  const simTime = state.simTime + dt;
  const half = n * 0.5;

  const addSmoothEmitter = (cx: number, cz: number, amp: number, rad = 3) => {
    const r2Max = rad * rad;
    const sigma2 = Math.max(2.2, r2Max * 0.42);
    for (let dz = -rad; dz <= rad; dz++) {
      const gz = cz + dz;
      if (gz < 2 || gz >= n - 2) continue;
      const row = gz * n;
      for (let dx = -rad; dx <= rad; dx++) {
        const gx = cx + dx;
        if (gx < 2 || gx >= n - 2) continue;
        const r2 = dx * dx + dz * dz;
        if (r2 > r2Max) continue;
        const idx = row + gx;
        if (obstacleMask[idx] === 1) continue;
        height[idx] = clamp(height[idx] + amp * Math.exp(-r2 / sigma2), -0.95, 0.95);
      }
    }
  };

  if (state.flowDrive > 0.02) {
    const drive = state.flowDrive;
    if (pattern === 'minkowski-ripples') {
      const p1 = Math.sin(simTime * 4.4) * 0.14 * drive;
      const p2 = Math.sin(simTime * 4.4 + Math.PI * 0.7) * 0.14 * drive;
      addSmoothEmitter(Math.round(n * 0.25), Math.round(n * 0.28), p1, 4);
      addSmoothEmitter(Math.round(n * 0.75), Math.round(n * 0.72), p2, 4);
    } else if (pattern === 'phase-vortex') {
      const orbitA = simTime * 1.55;
      for (let arm = 0; arm < 2; arm++) {
        const a = orbitA + arm * Math.PI;
        const ex = clamp(Math.round(half + Math.cos(a) * n * 0.3), 5, n - 6);
        const ez = clamp(Math.round(half + Math.sin(a) * n * 0.3), 5, n - 6);
        addSmoothEmitter(ex, ez, Math.sin(simTime * 4.8 + arm * 1.6) * 0.12 * drive, 4);
      }
    } else if (pattern === 'trabecular-channel') {
      for (let z = 14; z < n - 14; z += 8) {
        const wave = Math.sin(simTime * 4.4 + z * 0.18) * 0.1 * drive;
        addSmoothEmitter(7, z, wave, 3);
        const idx = z * n + 7;
        if (obstacleMask[idx] === 0) {
          velX[idx] = clamp(velX[idx] + 0.18 * drive, -1.4, 1.4);
        }
      }
    } else {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 - Math.PI / 2 + Math.sin(simTime * 0.35) * 0.06;
        const ex = clamp(Math.round(half + Math.cos(a) * n * 0.36), 5, n - 6);
        const ez = clamp(Math.round(half + Math.sin(a) * n * 0.36), 5, n - 6);
        addSmoothEmitter(ex, ez, Math.sin(simTime * 4.8) * 0.12 * drive, 3);
      }
    }
  }

  const baseC = clamp(state.waveSpeedC * 0.45, 0.2, 0.65);
  const baseC2 = baseC * baseC;
  const damping = 1.0 - clamp(state.viscosity, 0.004, 0.04);

  for (let z = 1; z < n - 1; z++) {
    const row = z * n;
    const nz = (z - half) / half;
    for (let x = 1; x < n - 1; x++) {
      const idx = row + x;
      if (obstacleMask[idx] === 1) {
        heightNext[idx] = 0;
        velX[idx] = 0;
        velZ[idx] = 0;
        caustics[idx] = 0;
        foam[idx] *= 0.85;
        entropyNext[idx] = 0;
        turbidityNext[idx] = 0;
        vorticity[idx] = 0;
        continue;
      }

      const hC = height[idx];
      const hP = heightPrev[idx];

      const hL = obstacleMask[idx - 1] === 1 ? hC : height[idx - 1];
      const hR = obstacleMask[idx + 1] === 1 ? hC : height[idx + 1];
      const hU = obstacleMask[idx - n] === 1 ? hC : height[idx - n];
      const hD = obstacleMask[idx + n] === 1 ? hC : height[idx + n];

      const laplacian = hL + hR + hU + hD - 4 * hC;
      const gradX = (hR - hL) * 0.5;
      const gradZ = (hD - hU) * 0.5;

      // True shallow-water wave speed scales with sqrt(local water depth)!
      const localDepth = Math.max(0.08, state.waterLevel - seabedWorldY(seabed[idx]));
      const depthFactor = clamp(Math.sqrt(localDepth / 0.85), 0.38, 1.15);
      const dil = dilation[idx];
      const c2Local = Math.min(0.45, baseC2 * depthFactor * dil * dil);

      const nx = (x - half) / half;
      // Perpetual baseline oceanic gyre & subtle thermohaline drift (water is never static!)
      const oceanDrive = Math.max(0.28, state.flowDrive);
      const gyreAngle = simTime * 0.22;
      const baseOceanVx =
        (-nz * 0.14 + Math.cos(nz * 2.6 + gyreAngle) * 0.09) * oceanDrive * dil;
      const baseOceanVz =
        (nx * 0.14 + Math.sin(nx * 2.4 - gyreAngle * 0.85) * 0.09) * oceanDrive * dil;

      let bgVx = baseOceanVx;
      let bgVz = baseOceanVz;
      if (pattern === 'phase-vortex') {
        const r = Math.hypot(nx, nz) + 0.08;
        const swirl = (0.48 * oceanDrive * dil) / (r + 0.28);
        bgVx = -nz * swirl - nx * 0.05 * oceanDrive;
        bgVz = nx * swirl - nz * 0.05 * oceanDrive;
      } else if (pattern === 'trabecular-channel') {
        const channelBoost = 1.0 + (1.0 - seabed[idx]) * 0.65;
        bgVx = 0.28 * oceanDrive * channelBoost * dil;
        bgVz = Math.sin(nx * 5.0 + simTime * 1.1) * 0.09 * oceanDrive;
      } else if (pattern === 'ricci-harmonics') {
        const theta = Math.atan2(nz, nx);
        const harmonic = Math.cos(5 * theta) * 0.14 * oceanDrive;
        bgVx = baseOceanVx * 0.65 + Math.cos(theta) * harmonic;
        bgVz = baseOceanVz * 0.65 + Math.sin(theta) * harmonic;
      }

      const nextVx = clamp(velX[idx] * 0.88 - gradX * 0.28 + (bgVx - velX[idx]) * 0.14, -1.5, 1.5);
      const nextVz = clamp(velZ[idx] * 0.88 - gradZ * 0.28 + (bgVz - velZ[idx]) * 0.14, -1.5, 1.5);
      velX[idx] = nextVx;
      velZ[idx] = nextVz;

      // Compute vorticity curl (∂vz/∂x - ∂vx/∂z) -> shear enstrophy drives real fluid entropy!
      const curl = (velZ[idx + 1] - velZ[idx - 1] - (velX[idx + n] - velX[idx - n])) * 0.5;
      vorticity[idx] = curl;

      const advect = (bgVx * gradX + bgVz * gradZ) * 0.16;
      const edgeDist = Math.min(x, n - 1 - x, z, n - 1 - z);
      const edgeDamp = edgeDist < 5 ? damping - (5 - edgeDist) * 0.012 : damping;

      let vortexBowlBias = 0;
      if (pattern === 'phase-vortex') {
        const r2 = nx * nx + nz * nz;
        vortexBowlBias = -0.012 * state.flowDrive * Math.exp(-r2 / 0.045);
      }

      const nextH = clamp(
        (2 * hC - hP + c2Local * laplacian - advect + vortexBowlBias) * edgeDamp,
        -0.95,
        0.95
      );
      heightNext[idx] = nextH;

      const convergence = clamp(-laplacian * 5.2 + Math.hypot(gradX, gradZ) * 1.15, 0, 1);
      caustics[idx] = caustics[idx] * 0.65 + convergence * 0.35;

      const nearObstacle =
        obstacleMask[idx - 1] === 1 ||
        obstacleMask[idx + 1] === 1 ||
        obstacleMask[idx - n] === 1 ||
        obstacleMask[idx + n] === 1;
      const slope = Math.hypot(gradX, gradZ);
      const foamGen =
        (slope > 0.18 ? (slope - 0.18) * 1.05 : 0) +
        (nearObstacle && Math.abs(nextH) > 0.06 ? 0.11 : 0) +
        (nextH > 0.42 ? (nextH - 0.42) * 0.5 : 0);
      foam[idx] = clamp(foam[idx] * 0.92 + foamGen * 0.16, 0, 0.85);

      // Advect-diffuse Walking Entropy (spreads outward & dissipates viscously)
      const eAvg =
        (entropy[idx - 1] + entropy[idx + 1] + entropy[idx - n] + entropy[idx + n]) * 0.25;
      const enstrophyAdd = Math.min(0.06, curl * curl * 0.16);
      entropyNext[idx] = clamp((entropy[idx] * 0.82 + eAvg * 0.18 + enstrophyAdd) * 0.986, 0, 1);

      // Advect-diffuse Seabed Silt Turbidity + Stokes gravitational settling
      const tAvg =
        (turbidity[idx - 1] + turbidity[idx + 1] + turbidity[idx - n] + turbidity[idx + n]) * 0.25;
      const tGradX = (turbidity[idx + 1] - turbidity[idx - 1]) * 0.5;
      const tGradZ = (turbidity[idx + n] - turbidity[idx - n]) * 0.5;
      const tAdvected = turbidity[idx] - (nextVx * tGradX + nextVz * tGradZ) * 0.12;
      turbidityNext[idx] = clamp((tAdvected * 0.84 + tAvg * 0.16) * 0.993, 0, 1);
    }
  }

  for (let i = 0; i < n; i++) {
    heightNext[i] = heightNext[n + i] * 0.94;
    heightNext[(n - 1) * n + i] = heightNext[(n - 2) * n + i] * 0.94;
    heightNext[i * n] = heightNext[i * n + 1] * 0.94;
    heightNext[i * n + (n - 1)] = heightNext[i * n + (n - 2)] * 0.94;
  }

  state.heightPrev = height;
  state.height = heightNext;
  state.heightNext = heightPrev;

  state.entropy.set(entropyNext);
  state.turbidity.set(turbidityNext);

  state.tick = nextTick;
  state.simTime = simTime;

  stepWaterEntities(state, dt);
  packWaterTexture(state);
}

/**
 * Packs both primary wave texture (R=height, G=foam, B=caustics, A=dilation)
 * and real-world physics texture (R=turbidity, G=walkingEntropy, B=depthNorm, A=seabed)
 * for zero-allocation GPU upload.
 */
export function packWaterTexture(state: SpacetimeWaterState): Uint8Array {
  const buf = state.rgbaBuffer;
  const pBuf = state.physicsRgbaBuffer;
  const { height, foam, caustics, dilation, turbidity, entropy, seabed, waterLevel } = state;

  for (let i = 0; i < WATER_CELLS; i++) {
    const o = i * 4;
    buf[o] = clamp(Math.round((height[i] * 0.5 + 0.5) * 255), 0, 255);
    buf[o + 1] = clamp(Math.round(foam[i] * 255), 0, 255);
    buf[o + 2] = clamp(Math.round(caustics[i] * 255), 0, 255);
    buf[o + 3] = clamp(Math.round(dilation[i] * 255), 0, 255);

    const depthM = Math.max(0, waterLevel - seabedWorldY(seabed[i]));
    pBuf[o] = clamp(Math.round(turbidity[i] * 255), 0, 255);
    pBuf[o + 1] = clamp(Math.round(entropy[i] * 255), 0, 255);
    pBuf[o + 2] = clamp(Math.round((depthM / WATER_MAX_DEPTH_M) * 255), 0, 255);
    pBuf[o + 3] = clamp(Math.round(seabed[i] * 255), 0, 255);
  }
  return buf;
}

export function computeWaterMetrics(state: SpacetimeWaterState): WaterMetrics {
  let ampSum = 0;
  let peakAmp = 0;
  let speedSum = 0;
  let causticSum = 0;
  let foamCells = 0;
  let dilSum = 0;
  let depthSum = 0;
  let turbSum = 0;
  let entSum = 0;
  let fluidCount = 0;

  for (let i = 0; i < WATER_CELLS; i++) {
    if (state.obstacleMask[i] === 1) continue;
    fluidCount++;
    const a = Math.abs(state.height[i]);
    ampSum += a;
    if (a > peakAmp) peakAmp = a;
    speedSum += Math.hypot(state.velX[i], state.velZ[i]);
    causticSum += state.caustics[i];
    if (state.foam[i] > 0.22) foamCells++;
    dilSum += state.dilation[i];
    depthSum += Math.max(0, state.waterLevel - seabedWorldY(state.seabed[i]));
    turbSum += state.turbidity[i];
    entSum += state.entropy[i];
  }

  const denom = Math.max(1, fluidCount);
  return {
    tick: state.tick,
    avgWaveAmp: ampSum / denom,
    peakWaveAmp: peakAmp,
    avgFlowSpeed: speedSum / denom,
    causticEnergy: (causticSum / denom) * 100,
    foamCoveragePct: (foamCells / denom) * 100,
    avgDilation: dilSum / denom,
    rockCount: state.rocks.length,
    waterLevelM: state.waterLevel - WATER_FLOOR_Y,
    avgDepthM: depthSum / denom,
    walkerSubmersionPct: Math.round(state.walker.submersionRatio * 100),
    walkerPosture: state.walker.posture,
    walkerBuoyancyN: Math.round(state.walker.buoyancyForceN),
    walkingEntropyJK: state.walker.cumulativeEntropyJK,
    avgTurbidityPct: (turbSum / denom) * 100,
    avgTurbulence: entSum / denom,
  };
}

export function exportWaterBitfield(state: SpacetimeWaterState): Uint8Array {
  const out = new Uint8Array(TOTAL_BITS);
  const n = state.size;

  for (let y = 0; y < GRID_SIZE; y++) {
    const wz = Math.min(n - 1, Math.floor((y / GRID_SIZE) * n));
    const rowOff = y * GRID_SIZE;
    const wRow = wz * n;
    for (let x = 0; x < GRID_SIZE; x++) {
      const wx = Math.min(n - 1, Math.floor((x / GRID_SIZE) * n));
      const idx = wRow + wx;
      const isObstacle = state.obstacleMask[idx] === 1;
      const isCrest = state.height[idx] > 0.045;
      const isCaustic = state.caustics[idx] > 0.24;
      const isFoam = state.foam[idx] > 0.22;
      const isWake = state.entropy[idx] > 0.28;
      out[rowOff + x] = isObstacle || isCrest || isCaustic || isFoam || isWake ? 1 : 0;
    }
  }
  return out;
}
