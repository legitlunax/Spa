import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import {
  BLOCK_GYPSUM,
  BLOCK_IRON_OXIDE,
  BLOCK_MARBLE,
  BLOCK_MINERAL_SPRING,
  BLOCK_OLD_GROWTH_LEAVES,
  BLOCK_PYRITE,
  BLOCK_QUARTZ,
  BLOCK_SULFUR_ASH,
  ELEMENT_COUNT,
  ELEMENT_REACTIONS,
  EL_C,
  EL_H,
  EL_N,
  EL_O,
  evaluateColumnReaction,
  getBlockDensityGcm3,
  parseDnaSequence,
  readColumnDna,
  writeBaselineColumnDna,
  type BlockDnaReading,
  type CompoundId,
  type ElementIndex,
  type ElementReactionDef,
} from './elementDna';

export {
  BLOCK_GYPSUM,
  BLOCK_IRON_OXIDE,
  BLOCK_MARBLE,
  BLOCK_MINERAL_SPRING,
  BLOCK_OLD_GROWTH_LEAVES,
  BLOCK_PYRITE,
  BLOCK_QUARTZ,
  BLOCK_SULFUR_ASH,
  ELEMENT_COUNT,
  ELEMENT_REACTIONS,
  type BlockDnaReading,
  type CompoundId,
  type ElementIndex,
  type ElementReactionDef,
};

// 9x larger horizontal footprint: 84 x 84 = 7,056 columns (exact 9.0x area of 28 x 28 = 784)
export const VOXEL_X = 84;
export const VOXEL_Y = 18;
export const VOXEL_Z = 84;
export const VOXEL_WATER_LEVEL = 5; // Air voxels with y < 5 fill with live caustic water at y = 4.82
export const VOXEL_WATER_SURFACE_Y = 4.82;
export const VOXEL_WATER_GRID = 84; // 1:1 matched 84x84 hydrology, shallow-water & dilation field

export const BLOCK_AIR = 0;
export const BLOCK_GRASS = 1;
export const BLOCK_DIRT = 2;
export const BLOCK_STONE = 3;
export const BLOCK_SAND = 4;
export const BLOCK_BASALT = 5;
export const BLOCK_WOOD = 6;
export const BLOCK_LEAVES = 7;
export const BLOCK_CHRONO = 8; // Relativistic time-dilation anchor
export const BLOCK_SNOW = 9; // Alpine snowpack & seasonal winter snow
export const BLOCK_MOSS_STONE = 10; // Damp ancient weathered mossy stone

export type BlockId =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18;

export type SpacetimeWorldLaw =
  | 'earth-sim'
  | 'world-awakening'
  | 'giant-atlas'
  | 'causal-tectonics'
  | 'phase-vortex';

export type MacroBiomeName =
  | 'Alpine Watershed'
  | 'Emerald Riverlands'
  | 'Turquoise Atolls'
  | 'Limestone Mesas'
  | 'Basalt Caldera'
  | 'Chrono Sanctuary'
  | 'Primordial Barren';

export type SeasonName = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

export interface TectonicPulse {
  x: number;
  z: number;
  bornTick: number;
  strength: number;
}

export interface VoxelDebris {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  blockId: BlockId;
  life: number;
  maxLife: number;
}

export interface VoxelExplorerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  stridePhase: number;
  targetX: number;
  targetZ: number;
  inWater: boolean;
  submersionRatio: number; // 0 = dry, 0.4 = wading, 0.8 = swimming, 1.0 = fully submerged
  dragFactor: number; // 0.38..1.0 hydrodynamic speed retention
  buoyancyForceN: number; // Archimedes buoyancy force in Newtons
  walkingEntropyJK: number; // Cumulative fluid entropy shed by wading/walking in water
  syncRadius: number; // Portable relativistic slow-time bubble keeping explorer synced with environment
}

export interface VoxelMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  ao: Float32Array;
  blockIds: Float32Array;
  faceDirs: Float32Array; // 0=+Y, 1=-Y, 2=side
  moistureAttr: Float32Array; // 0..1 ground moisture for lush vs arid biome tinting
  indices: Uint32Array;
  faceCount: number;
  solidCount: number;
}

export interface SpacetimeVoxelMetrics {
  tick: number;
  epoch: number;
  worldYears: number;
  explorerSeconds: number;
  season: SeasonName;
  seasonPhase: number; // 0..1
  solidBlocks: number;
  exposedFaces: number;
  culledPct: number;
  chronoCores: number;
  avgDilation: number;
  waterCoveragePct: number;
  greenCoveragePct: number;
  snowCoveragePct: number;
  avgMoisturePct: number;
  treeCount: number;
  totalEroded: number;
  totalDeposited: number;
  activeTectonicEnergy: number;
  blocksReshaped: number;
  worldX: number;
  worldZ: number;
  distanceTraveled: number;
  macroBiome: MacroBiomeName;
  causalEditCount: number;
  discoveredCount: number;
  totalCompounds: number;
  discoveredCompounds: CompoundId[];
  reactionCount: number;
  lastReactionLabel: string | null;
  explorerSubmersionPct: number;
  walkingEntropyJK: number;
}

export interface ElementDnaSeed {
  wx: number;
  wz: number;
  element: ElementIndex;
  strength: number;
  radius: number;
}

export interface SpacetimeVoxelWorld {
  law: SpacetimeWorldLaw;
  tick: number;
  epoch: number;
  worldYears: number; // Total years passed in the world environment
  explorerSeconds: number; // Total seconds experienced by the explorer
  yearsPerSecond: number; // Relativistic time scale: 1..40 yrs/s
  evolving: boolean;
  roaming: boolean;
  gravityWarp: number; // 0..1 strength of Chrono Cores & explorer time-sync bubble
  timeRate: number; // Derived/normalized speed multiplier (yearsPerSecond / 10)
  // Global streaming position of the single 84x84 window inside the infinite world
  originX: number;
  originZ: number;
  streamFracX: number;
  streamFracZ: number;
  roamAngle: number;
  distanceTraveled: number;
  // Sparse Causal Event Memory: O(edits) persistence across travel
  causalEdits: Map<string, BlockId>;
  // Persistent Periodic Element DNA Seeds across the infinite Giant World
  dnaSeeds: Map<string, ElementDnaSeed>;
  elementDna: Float32Array; // 84 * 84 * 8 live chemical DNA vector per column
  discoveredCompounds: Set<CompoundId>;
  reactionCount: number;
  lastReactionLabel: string | null;
  // Active 84x18x84 voxel chunk buffer
  voxels: Uint8Array;
  userMask: Uint8Array; // 1 if user edited this local column
  properTime: Float32Array; // Accumulated local years per column (affected by dilation!)
  // Real-World Physical Environment Fields (84 x 84 = 7,056 columns)
  bedrockHeight: Float32Array; // Continuous rock elevation
  sedimentDepth: Float32Array; // Loose alluvial/weathered soil & sand thickness
  columnHeight: Float32Array; // bedrockHeight + sedimentDepth
  moisture: Float32Array; // 0..1 soil moisture (orographic rain, rivers, rain-shadow)
  runoff: Float32Array; // Downhill accumulated water flow (drives real valley carving!)
  vegAge: Float32Array; // Ecological age in years (0..220)
  rockExposureAge: Float32Array; // Years damp rock has weathered (turns stone -> mossy stone)
  treeStage: Uint8Array; // 0=none, 1=sapling, 2=young, 3=mature forest tree
  // Coupled 84x84 shallow-water & tectonic wave PDE fields
  waterCurr: Float32Array;
  waterPrev: Float32Array;
  waterVelX: Float32Array;
  waterVelZ: Float32Array;
  waterFoam: Float32Array;
  waterObstacle: Uint8Array;
  dilationField: Float32Array;
  tectonicCurr: Float32Array;
  tectonicPrev: Float32Array;
  fieldRgba: Uint8Array;
  pulses: TectonicPulse[];
  debris: VoxelDebris[];
  explorer: VoxelExplorerState;
  dirtyMesh: boolean;
  chronoCount: number;
  blocksReshaped: number;
  totalEroded: number;
  totalDeposited: number;
  treeCount: number;
  rainBoost: Float32Array; // Localized monsoon storm moisture injection (decays slowly)
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function voxelIndex(x: number, y: number, z: number): number {
  return (y * VOXEL_Z + z) * VOXEL_X + x;
}

export function colIndex(x: number, z: number): number {
  return z * VOXEL_X + x;
}

export function editKey(wx: number, wy: number, wz: number): string {
  return `${wx},${wy},${wz}`;
}

export function inVoxelBounds(x: number, y: number, z: number): boolean {
  return x >= 0 && x < VOXEL_X && y >= 0 && y < VOXEL_Y && z >= 0 && z < VOXEL_Z;
}

export function getVoxel(world: SpacetimeVoxelWorld, x: number, y: number, z: number): BlockId {
  if (!inVoxelBounds(x, y, z)) return BLOCK_AIR;
  return world.voxels[voxelIndex(x, y, z)] as BlockId;
}

export function isSolidBlock(id: number): boolean {
  return id !== BLOCK_AIR;
}

export function getSeasonFromYears(worldYears: number): { season: SeasonName; phase: number } {
  // 1 full climate/seasonal visual cycle every 40 simulated years so seasons read gracefully at multi-year speed
  const phase = ((worldYears % 40) + 40) % 40 / 40;
  if (phase < 0.25) return { season: 'Spring', phase };
  if (phase < 0.50) return { season: 'Summer', phase };
  if (phase < 0.75) return { season: 'Autumn', phase };
  return { season: 'Winter', phase };
}

function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2(x: number, z: number, seed: number): number {
  return (
    smoothNoise(x, z, seed) * 0.54 +
    smoothNoise(x * 2.04 + 11.3, z * 2.04 - 7.1, seed + 17) * 0.29 +
    smoothNoise(x * 4.12 - 5.2, z * 4.12 + 9.4, seed + 41) * 0.17
  );
}

/**
 * Classifies the continuous Giant World macro-biome at any global coordinate (wx, wz) in O(1).
 */
export function sampleMacroBiome(wx: number, wz: number): {
  name: MacroBiomeName;
  continent: number;
  volcanic: number;
  chronoField: number;
} {
  const continent = fbm2(wx * 0.011 + 4.2, wz * 0.011 - 2.7, 501);
  const volcanic = fbm2(wx * 0.016 - 11.4, wz * 0.016 + 8.3, 733);
  const chronoField = fbm2(wx * 0.019 + 19.1, wz * 0.019 + 3.5, 911);

  let name: MacroBiomeName = 'Emerald Riverlands';
  if (chronoField > 0.67) {
    name = 'Chrono Sanctuary';
  } else if (volcanic > 0.63 && continent > 0.46) {
    name = 'Basalt Caldera';
  } else if (continent < 0.42) {
    name = 'Turquoise Atolls';
  } else if (continent > 0.63) {
    name = 'Limestone Mesas';
  }
  return { name, continent, volcanic, chronoField };
}

/**
 * Analytical 4D Elevation Manifold H(wx, wz, tau) used to initialize all 5 world laws
 * and stream infinite continents seamlessly through the 84x84 chunk.
 */
export function sampleSpacetimeManifoldHeight(
  law: SpacetimeWorldLaw,
  wx: number,
  wz: number,
  tau: number,
  localX = VOXEL_X * 0.5,
  localZ = VOXEL_Z * 0.5
): number {
  const nx = (localX - VOXEL_X * 0.5) / (VOXEL_X * 0.5); // -1..1
  const nz = (localZ - VOXEL_Z * 0.5) / (VOXEL_Z * 0.5); // -1..1
  const r = Math.hypot(nx, nz);

  if (law === 'earth-sim') {
    // Realistic 84x84 watershed continent:
    // - Back-left alpine mountain range (y 11..15) catching moist ocean wind
    // - Winding central river valley & tributaries flowing toward front-right coastal delta bay
    // - Dry leeward plateau on back-right flank
    const detail = fbm2(wx * 0.055 + 2.1, wz * 0.055 - 1.4, 307);
    const ridges = 1.0 - Math.abs(fbm2(wx * 0.042 - 3.7, wz * 0.042 + 5.2, 613) * 2.0 - 1.0);

    // Alpine range concentrated in the NW quadrant (nx < 0, nz < 0) with natural twin peaks & ridges
    const peakA = Math.exp(-(Math.pow((nx + 0.44) * 1.6, 2) + Math.pow((nz + 0.36) * 1.6, 2)));
    const peakB = Math.exp(-(Math.pow((nx + 0.14) * 1.85, 2) + Math.pow((nz + 0.52) * 1.85, 2)));
    const sharpRidge = Math.pow(ridges, 1.35);
    const alpineMassif = (peakA * 6.4 + peakB * 5.0) * (0.68 + sharpRidge * 0.58);

    // Secondary foothills ridge in NE
    const hillDist = Math.hypot((nx - 0.38) * 1.3, (nz + 0.42) * 1.45);
    const foothills = Math.exp(-hillDist * hillDist * 2.6) * (3.6 + detail * 2.4);

    // Broad rolling coastal plain in center/SW
    const islandFalloff = clamp(1.06 - r * 0.86, 0, 1);
    const baseLand = 3.0 + islandFalloff * 3.8 + detail * 2.0;

    // Main glacial river meandering from NW mountains down into SE turquoise coastal bay
    const riverCenter = -nx * 0.48 + Math.sin(nx * 3.4 + 0.7) * 0.17 + 0.08;
    const riverDist = Math.abs(nz - riverCenter);
    const riverWidth = 0.08 + clamp((nx + nz + 1.0) * 0.09, 0, 0.22); // widens into delta estuary!
    const riverMask = clamp((riverDist - riverWidth * 0.35) / riverWidth, 0, 1);

    // Coastal lagoon cove in front-right (SE) so water caustics are immediately dramatic
    const bayDist = Math.hypot(nx - 0.52, nz - 0.52);
    const bayCarve = Math.exp(-bayDist * bayDist * 4.2) * 5.5;

    let raw = (baseLand + alpineMassif + foothills) * (0.45 + 0.55 * riverMask) - bayCarve;
    // Smooth peak compression above y=11.2 prevents any flat tabletop clipping while preserving rugged ridges
    if (raw > 11.2) {
      raw = 11.2 + Math.tanh((raw - 11.2) / 4.2) * 4.3;
    }
    return clamp(raw, 1.3, VOXEL_Y - 2.3);
  }

  if (law === 'world-awakening') {
    // Primordial barren cratered world: rugged volcanic rim, central dry basin ready to fill with rain & life!
    const detail = fbm2(wx * 0.065 + 7.3, wz * 0.065 + 3.1, 881);
    const ridges = 1.0 - Math.abs(fbm2(wx * 0.048, wz * 0.048, 419) * 2.0 - 1.0);
    const rimRing = Math.exp(-Math.pow((r - 0.56) / 0.24, 2)) * (5.8 + ridges * 3.8);
    const centralBasin = -Math.exp(-r * r * 5.5) * 2.8;
    const coastDrop = clamp(1.12 - r * 0.92, 0, 1);
    const raw = 2.6 + coastDrop * 4.4 + rimRing + centralBasin + detail * 2.2;
    return clamp(raw, 1.4, VOXEL_Y - 2.6);
  }

  if (law === 'giant-atlas') {
    const { continent, volcanic, chronoField } = sampleMacroBiome(wx, wz);
    const detail = fbm2(wx * 0.065 + tau * 0.02, wz * 0.065 - tau * 0.02, 104);
    const ridges = 1.0 - Math.abs(fbm2(wx * 0.045, wz * 0.045, 223) * 2.0 - 1.0);

    const riverPhase =
      Math.sin(wx * 0.055 + Math.cos(wz * 0.042 + tau * 0.14) * 1.9) +
      Math.cos(wz * 0.052 - Math.sin(wx * 0.038 - tau * 0.12) * 1.6);
    const riverCarve = clamp((Math.abs(riverPhase) - 0.16) / 0.52, 0, 1);

    const causalBreath =
      Math.sin(wx * 0.09 + wz * 0.07 - tau * 0.5) * 0.5 +
      Math.cos(wx * 0.06 - wz * 0.10 + tau * 0.35) * 0.4;

    let h = 2.6 + continent * 8.4 + detail * 2.2;
    if (continent < 0.42) {
      h = 2.0 + continent * 5.8 + Math.sin(wx * 0.14 + wz * 0.12 + tau * 0.35) * 0.95 + detail * 1.5;
    } else if (continent > 0.63) {
      const terraced = Math.floor((6.4 + ridges * 5.6 + detail * 1.4) * 0.65) / 0.65;
      h = terraced + 0.5;
    }
    if (volcanic > 0.63 && continent > 0.46) {
      h += (volcanic - 0.63) * 16.0 * ridges;
    }
    if (chronoField > 0.67) {
      h = h * 0.55 + (6.6 + Math.sin(wx * 0.18) * Math.cos(wz * 0.18) * 1.4) * 0.45;
    }

    h = h * (0.48 + 0.52 * riverCarve) + causalBreath * 0.45;
    return clamp(h, 1.4, VOXEL_Y - 2.4);
  }

  if (law === 'causal-tectonics') {
    const detail = fbm2(wx * 0.06, wz * 0.06, 17);
    const waveA = Math.sin(wx * 0.11 + wz * 0.08 - tau * 0.55) * 1.85;
    const waveB = Math.cos(wx * 0.08 - wz * 0.12 + tau * 0.42) * 1.45;
    const river = clamp((Math.abs(nx + nz * 0.72 + Math.sin(nx * 2.6 + tau * 0.18) * 0.22) - 0.10) / 0.24, 0, 1);
    const dome = clamp(1.06 - r * 0.85, 0, 1) * 7.8;
    return clamp((2.6 + dome + waveA + waveB + detail * 2.2) * (0.42 + 0.58 * river), 1.4, VOXEL_Y - 2.4);
  }

  // 'phase-vortex'
  const angle = Math.atan2(nz, nx);
  const spiral = Math.sin(angle * 3.0 + r * 6.5 - tau * 0.65) * 2.3;
  const ring = Math.exp(-Math.pow((r - 0.52) / 0.28, 2)) * 5.8;
  const detail = fbm2(wx * 0.065, wz * 0.065, 99) * 1.8;
  const lagoon = Math.exp(-r * r * 6.0) * 3.6;
  return clamp(3.4 + ring + spiral + detail - lagoon, 1.4, VOXEL_Y - 2.4);
}

/**
 * Computes realistic climate moisture (orographic rainfall from west wind + coastal humidity + river moisture)
 * and downhill D8 runoff accumulation across the 84x84 heightfield.
 */
function recomputeHydrologyAndClimate(world: SpacetimeVoxelWorld): void {
  const { columnHeight, moisture, runoff, rainBoost } = world;
  const { phase } = getSeasonFromYears(world.worldYears);
  // Seasonal precipitation cycle (wetter in Spring/Autumn, slightly drier in late Summer)
  const seasonalRain = 0.88 + 0.24 * Math.sin(phase * Math.PI * 2.0);
  const isBarrenStart = world.law === 'world-awakening' && world.worldYears < 15;
  const awakenFactor =
    world.law === 'world-awakening' ? clamp(0.18 + world.worldYears / 95, 0.18, 1.0) : 1.0;

  // 1. Orographic moisture sweep (prevailing West -> East wind across x = 0..VOXEL_X-1)
  for (let z = 0; z < VOXEL_Z; z++) {
    let airVapor = (isBarrenStart ? 0.34 : 0.78) * seasonalRain * awakenFactor;
    for (let x = 0; x < VOXEL_X; x++) {
      const ci = colIndex(x, z);
      const h = columnHeight[ci];
      const prevH = x > 0 ? columnHeight[colIndex(x - 1, z)] : VOXEL_WATER_LEVEL - 1;
      const slopeUp = Math.max(0, h - prevH);

      // Ocean / lake evaporation recharges atmospheric vapor
      if (h < VOXEL_WATER_LEVEL) {
        airVapor = Math.min(1.0, airVapor + 0.14);
      }

      // Windward slope triggers orographic rainfall and depletes airVapor (creating realistic rain shadows!)
      const oroRain = slopeUp * 0.18 * airVapor;
      const baseRain = (0.045 + airVapor * 0.16) * seasonalRain * awakenFactor;
      const rainHere = baseRain + oroRain + rainBoost[ci] * 0.55;
      airVapor = clamp(airVapor - oroRain * 0.58 - (h > 9 ? 0.025 : 0.006), 0.12, 1.0);

      // Water proximity + existing runoff keeps riverbanks lush
      const nearWater = h < VOXEL_WATER_LEVEL ? 1.0 : Math.exp(-Math.max(0, h - VOXEL_WATER_LEVEL) * 0.38) * 0.42;
      const targetM = clamp(rainHere * 2.15 + nearWater + Math.min(0.45, runoff[ci] * 0.22), 0.05, 1.0);
      moisture[ci] = moisture[ci] * 0.72 + targetM * 0.28;

      // Slowly decay localized monsoon storm boosts
      if (rainBoost[ci] > 0.001) {
        rainBoost[ci] *= 0.94;
      }
    }
  }

  // 2. Fast downhill D8 runoff routing (2-pass steepest-descent flow accumulation)
  // Seed each land cell with local rainfall + alpine snowmelt
  const meltBonus = phase < 0.35 ? 0.22 : 0.04; // Spring snowmelt swells rivers!
  for (let i = 0; i < VOXEL_X * VOXEL_Z; i++) {
    const h = columnHeight[i];
    if (h < VOXEL_WATER_LEVEL) {
      runoff[i] = 0;
    } else {
      const snowMelt = h >= 11.5 ? meltBonus : 0;
      runoff[i] = 0.06 + moisture[i] * 0.22 + snowMelt + rainBoost[i] * 0.85;
    }
  }

  // Propagate runoff downhill along steepest 4+4 neighbor (2 sweeps covers long valleys cleanly in O(N))
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (let pass = 0; pass < 2; pass++) {
    for (let z = 1; z < VOXEL_Z - 1; z++) {
      for (let x = 1; x < VOXEL_X - 1; x++) {
        const ci = colIndex(x, z);
        const h = columnHeight[ci];
        if (h < VOXEL_WATER_LEVEL) continue;
        const flow = runoff[ci];
        if (flow < 0.02) continue;

        let bestCi = -1;
        let bestDrop = 0.02;
        for (let d = 0; d < 8; d++) {
          const nci = colIndex(x + dirs[d][0], z + dirs[d][1]);
          const drop = h - columnHeight[nci];
          if (drop > bestDrop) {
            bestDrop = drop;
            bestCi = nci;
          }
        }
        if (bestCi >= 0) {
          runoff[bestCi] = Math.min(4.5, runoff[bestCi] + flow * 0.52);
        }
      }
    }
  }
}

/**
 * Returns the ecologically realistic surface block for a column given elevation,
 * moisture, sediment, weathering age, and season.
 */
function pickRealWorldSurfaceBlock(
  world: SpacetimeVoxelWorld,
  x: number,
  z: number,
  topY: number
): BlockId {
  const ci = colIndex(x, z);
  const wx = world.originX + x;
  const wz = world.originZ + z;
  const m = world.moisture[ci];
  const sed = world.sedimentDepth[ci];
  const veg = world.vegAge[ci];
  const rockAge = world.rockExposureAge[ci];
  const { phase } = getSeasonFromYears(world.worldYears);

  // 0. Block DNA Reaction Expression: real Periodic-Table mineral compounds take priority!
  const dnaBase = ci * ELEMENT_COUNT;
  const rxn = evaluateColumnReaction(world.elementDna, dnaBase, m);
  if (rxn && rxn.resultingBlock !== undefined && rxn.resultingBlock !== BLOCK_OLD_GROWTH_LEAVES) {
    const rb = rxn.resultingBlock as BlockId;
    if (
      topY >= VOXEL_WATER_LEVEL ||
      rb === BLOCK_MINERAL_SPRING ||
      rb === BLOCK_GYPSUM ||
      rb === BLOCK_MARBLE
    ) {
      return rb;
    }
  }

  // Seasonal snowline: drops to y=11 in Winter, retreats to y=13 in Summer
  const snowLine = 12.6 + Math.sin((phase - 0.12) * Math.PI * 2.0) * 1.1;

  if (world.law === 'giant-atlas') {
    const b = sampleMacroBiome(wx, wz);
    if (topY < VOXEL_WATER_LEVEL) return BLOCK_SAND;
    if (b.name === 'Basalt Caldera') {
      if (topY >= 12) return BLOCK_SNOW;
      return topY >= 7 ? BLOCK_BASALT : BLOCK_STONE;
    }
    if (b.name === 'Turquoise Atolls') {
      return topY <= VOXEL_WATER_LEVEL + 1 ? BLOCK_SAND : BLOCK_GRASS;
    }
    if (b.name === 'Limestone Mesas') {
      return topY >= 8 ? BLOCK_STONE : BLOCK_SAND;
    }
  }

  // Underwater riverbed / coastal sandbars
  if (topY < VOXEL_WATER_LEVEL) {
    return topY <= 1 ? BLOCK_BASALT : BLOCK_SAND;
  }

  // Alpine snowpeaks
  if (topY >= snowLine && m > 0.24) {
    return BLOCK_SNOW;
  }

  // Steep or high rocky peaks
  if (topY >= 11) {
    return rockAge > 45 && m > 0.45 ? BLOCK_MOSS_STONE : BLOCK_STONE;
  }

  // Coastal beach or arid rain-shadow sand
  if (topY === VOXEL_WATER_LEVEL && (sed > 0.35 || m < 0.34)) {
    return BLOCK_SAND;
  }
  if (m < 0.23 && veg < 12) {
    return sed > 0.25 ? BLOCK_SAND : BLOCK_STONE;
  }

  // Barren young rock before soil & grass colonize
  if (veg < 5.5) {
    if (sed > 0.45) return BLOCK_DIRT;
    return rockAge > 38 && m > 0.48 ? BLOCK_MOSS_STONE : BLOCK_STONE;
  }

  // Damp mossy cliffs vs fertile meadow turf
  if (sed < 0.16 && topY >= 8) {
    return rockAge > 30 && m > 0.42 ? BLOCK_MOSS_STONE : BLOCK_STONE;
  }

  return BLOCK_GRASS;
}

/**
 * Stamps a multi-stage living tree (stage 1 = sapling, 2 = young, 3 = mature oak/pine)
 * cleanly without colliding with existing structures or borders.
 */
function placeTreeStage(
  world: SpacetimeVoxelWorld,
  x: number,
  baseY: number,
  z: number,
  stage: number
): void {
  if (stage <= 0) return;
  if (x < 2 || x >= VOXEL_X - 2 || z < 2 || z >= VOXEL_Z - 2) return;
  if (baseY < VOXEL_WATER_LEVEL || baseY + 5 >= VOXEL_Y) return;

  const trunkH = stage === 1 ? 1 : stage === 2 ? 2 : 3;
  const dnaBase = colIndex(x, z) * ELEMENT_COUNT;
  const leafBlock: BlockId =
    world.elementDna[dnaBase + EL_N] >= 0.34 && world.elementDna[dnaBase + EL_C] >= 0.34
      ? BLOCK_OLD_GROWTH_LEAVES
      : BLOCK_LEAVES;

  for (let ty = 1; ty <= trunkH; ty++) {
    const idx = voxelIndex(x, baseY + ty, z);
    if (
      world.voxels[idx] === BLOCK_AIR ||
      world.voxels[idx] === BLOCK_LEAVES ||
      world.voxels[idx] === BLOCK_OLD_GROWTH_LEAVES
    ) {
      world.voxels[idx] = BLOCK_WOOD;
    }
  }

  const crownY = baseY + trunkH + 1;
  if (stage === 1) {
    if (inVoxelBounds(x, crownY, z) && world.voxels[voxelIndex(x, crownY, z)] === BLOCK_AIR) {
      world.voxels[voxelIndex(x, crownY, z)] = leafBlock;
    }
    return;
  }

  const rad = stage === 2 ? 1 : 2;
  for (let dy = -1; dy <= 1; dy++) {
    const ly = crownY + dy;
    if (ly < 1 || ly >= VOXEL_Y) continue;
    const layerR = dy === 1 ? Math.max(0, rad - 1) : rad;
    for (let dz = -layerR; dz <= layerR; dz++) {
      for (let dx = -layerR; dx <= layerR; dx++) {
        if (dx === 0 && dz === 0 && dy < 0) continue;
        if (layerR === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        const tx = x + dx;
        const tz = z + dz;
        if (inVoxelBounds(tx, ly, tz) && world.voxels[voxelIndex(tx, ly, tz)] === BLOCK_AIR) {
          world.voxels[voxelIndex(tx, ly, tz)] = leafBlock;
        }
      }
    }
  }
}

function clearTreeAtColumn(world: SpacetimeVoxelWorld, x: number, z: number, minY: number): void {
  for (let dz = -2; dz <= 2; dz++) {
    const tz = z + dz;
    if (tz < 0 || tz >= VOXEL_Z) continue;
    for (let dx = -2; dx <= 2; dx++) {
      const tx = x + dx;
      if (tx < 0 || tx >= VOXEL_X) continue;
      for (let y = minY; y < VOXEL_Y; y++) {
        const idx = voxelIndex(tx, y, tz);
        const b = world.voxels[idx];
        if (
          b === BLOCK_LEAVES ||
          b === BLOCK_OLD_GROWTH_LEAVES ||
          (dx === 0 && dz === 0 && b === BLOCK_WOOD)
        ) {
          world.voxels[idx] = BLOCK_AIR;
        }
      }
    }
  }
  world.treeStage[colIndex(x, z)] = 0;
}

/**
 * Removes any leaf voxel with no wood trunk within 3D Manhattan distance <= 3.
 * Guarantees zero floating leaves across erosion, morphogenesis, streaming, and mining.
 */
function pruneOrphanedLeaves(world: SpacetimeVoxelWorld): number {
  let pruned = 0;
  for (let y = 1; y < VOXEL_Y; y++) {
    for (let z = 0; z < VOXEL_Z; z++) {
      for (let x = 0; x < VOXEL_X; x++) {
        const idx = voxelIndex(x, y, z);
        const b = world.voxels[idx];
        if (b !== BLOCK_LEAVES && b !== BLOCK_OLD_GROWTH_LEAVES) continue;
        let hasTrunk = false;
        for (let dy = -2; dy <= 1 && !hasTrunk; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= VOXEL_Y) continue;
          for (let dz = -2; dz <= 2 && !hasTrunk; dz++) {
            const nz = z + dz;
            if (nz < 0 || nz >= VOXEL_Z) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= VOXEL_X) continue;
              if (Math.abs(dx) + Math.abs(dz) > 3) continue;
              if (world.voxels[voxelIndex(nx, ny, nz)] === BLOCK_WOOD) {
                hasTrunk = true;
                break;
              }
            }
          }
        }
        if (!hasTrunk) {
          world.voxels[idx] = BLOCK_AIR;
          pruned++;
        }
      }
    }
  }
  return pruned;
}

function canSupportTree(world: SpacetimeVoxelWorld, x: number, z: number): boolean {
  if (x < 3 || x >= VOXEL_X - 3 || z < 3 || z >= VOXEL_Z - 3) return false;
  const ci = colIndex(x, z);
  if (world.userMask[ci] === 1) return false;
  const topY = getTopTerrainY(world, x, z);
  if (topY < VOXEL_WATER_LEVEL + 1 || topY > 10) return false;
  if (world.voxels[voxelIndex(x, topY, z)] !== BLOCK_GRASS) return false;
  if (world.moisture[ci] < 0.34) return false;
  // Keep pleasant grove spacing (no overlapping trunks within 4 blocks)
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = x + dx;
      const nz = z + dz;
      if (nx >= 0 && nx < VOXEL_X && nz >= 0 && nz < VOXEL_Z && world.treeStage[colIndex(nx, nz)] > 0) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Materializes the entire 84x18x84 chunk at (world.originX, world.originZ) from the
 * analytical manifold + environmental fields + sparse causalEdits.
 */
export function materializeChunkAtOrigin(world: SpacetimeVoxelWorld): void {
  const {
    voxels,
    userMask,
    properTime,
    bedrockHeight,
    sedimentDepth,
    columnHeight,
    moisture,
    runoff,
    vegAge,
    rockExposureAge,
    treeStage,
    originX,
    originZ,
    law,
  } = world;

  voxels.fill(BLOCK_AIR);
  userMask.fill(0);
  treeStage.fill(0);
  runoff.fill(0);

  const isBarren = law === 'world-awakening' && world.worldYears < 5;

  // 1. Initialize continuous bedrock, sediment & initial ecological age
  for (let z = 0; z < VOXEL_Z; z++) {
    const wz = originZ + z;
    for (let x = 0; x < VOXEL_X; x++) {
      const wx = originX + x;
      const ci = colIndex(x, z);
      properTime[ci] = world.worldYears;

      const h = sampleSpacetimeManifoldHeight(law, wx, wz, world.epoch, x, z);
      const sedInit = isBarren
        ? 0.08 + hash2(wx, wz, 31) * 0.14
        : h < VOXEL_WATER_LEVEL + 1
          ? 0.85
          : h < 10
            ? 0.55 + hash2(wx, wz, 31) * 0.35
            : 0.12;
      bedrockHeight[ci] = Math.max(1.0, h - sedInit);
      sedimentDepth[ci] = sedInit;
      columnHeight[ci] = h;
      moisture[ci] = isBarren ? 0.14 : h < VOXEL_WATER_LEVEL ? 0.95 : 0.48;
      rockExposureAge[ci] = isBarren ? 0 : 22 + hash2(wx, wz, 59) * 35;
      vegAge[ci] = isBarren
        ? 0
        : h >= VOXEL_WATER_LEVEL + 0.4 && h <= 10.2
          ? 18 + hash2(wx, wz, 73) * 60
          : 0;
    }
  }

  // 2. Run 3 initial hydrology sweeps so moisture & runoff are immediately physically accurate
  for (let i = 0; i < 3; i++) {
    recomputeHydrologyAndClimate(world);
  }

  // 2b. Initialize baseline 8-Element Chemical DNA per column + replay persistent Giant ∞ DNA seeds
  for (let z = 0; z < VOXEL_Z; z++) {
    const wz = originZ + z;
    for (let x = 0; x < VOXEL_X; x++) {
      const wx = originX + x;
      const ci = colIndex(x, z);
      const biomeName =
        law === 'earth-sim'
          ? 'Alpine Watershed'
          : law === 'world-awakening'
            ? 'Primordial Barren'
            : sampleMacroBiome(wx, wz).name;
      writeBaselineColumnDna(world.elementDna, ci * ELEMENT_COUNT, {
        elevation: columnHeight[ci],
        waterLevel: VOXEL_WATER_LEVEL,
        moisture: moisture[ci],
        biomeName,
        isBarren,
      });
    }
  }

  // Replay sparse Planet Master DNA seeds that overlap this active 84x84 Giant World window
  for (const seed of world.dnaSeeds.values()) {
    const lx = seed.wx - originX;
    const lz = seed.wz - originZ;
    const rad = seed.radius;
    if (lx + rad < 0 || lx - rad >= VOXEL_X || lz + rad < 0 || lz - rad >= VOXEL_Z) continue;
    for (let dz = -rad; dz <= rad; dz++) {
      const z = lz + dz;
      if (z < 0 || z >= VOXEL_Z) continue;
      for (let dx = -rad; dx <= rad; dx++) {
        const x = lx + dx;
        if (x < 0 || x >= VOXEL_X) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 > rad * rad) continue;
        const falloff = Math.exp(-d2 / (rad * rad * 0.42));
        const base = colIndex(x, z) * ELEMENT_COUNT + seed.element;
        world.elementDna[base] = clamp(world.elementDna[base] + seed.strength * falloff, 0, 1);
      }
    }
  }

  // 3. Discretize columns into realistic geological strata + ecological & elemental DNA surface blocks
  for (let z = 0; z < VOXEL_Z; z++) {
    for (let x = 0; x < VOXEL_X; x++) {
      const ci = colIndex(x, z);
      const topY = clamp(Math.round(columnHeight[ci]), 1, VOXEL_Y - 3);
      const surf = pickRealWorldSurfaceBlock(world, x, z, topY);
      const sedBlocks = Math.min(2, Math.round(sedimentDepth[ci]));

      for (let y = 0; y <= topY; y++) {
        let block: BlockId = BLOCK_STONE;
        if (y === 0) {
          block = BLOCK_BASALT;
        } else if (y === topY) {
          block = surf;
        } else if (y >= topY - sedBlocks && surf !== BLOCK_STONE && surf !== BLOCK_BASALT) {
          block = surf === BLOCK_SAND || topY < VOXEL_WATER_LEVEL ? BLOCK_SAND : BLOCK_DIRT;
        } else if (y <= 2 && hash2(originX + x, originZ + z, y * 13) > 0.65) {
          block = BLOCK_BASALT;
        }
        voxels[voxelIndex(x, y, z)] = block;
      }
    }
  }

  // 4. Plant natural ecological groves (skipped on barren Year 0 awakening start!)
  let trees = 0;
  if (!isBarren) {
    for (let z = 4; z < VOXEL_Z - 4; z += 3) {
      for (let x = 4; x < VOXEL_X - 4; x += 3) {
        const wx = originX + x;
        const wz = originZ + z;
        const ci = colIndex(x, z);
        const hVal = hash2(wx, wz, 211);
        const forestProb = clamp((moisture[ci] - 0.34) * 1.15, 0, 0.55);
        if (hVal < forestProb && canSupportTree(world, x, z)) {
          const topY = getTopTerrainY(world, x, z);
          const stage = vegAge[ci] > 55 ? 3 : vegAge[ci] > 32 ? 2 : 1;
          treeStage[ci] = stage;
          placeTreeStage(world, x, topY, z, stage);
          trees++;
        }
      }
    }
  }
  world.treeCount = trees;

  // 5. Place 1–2 ancient Chrono Anchors on scenic landmarks (skip barren start so user awakens it)
  if (!isBarren) {
    const shrineX = Math.floor(VOXEL_X * 0.42);
    const shrineZ = Math.floor(VOXEL_Z * 0.48);
    const sy = getTopTerrainY(world, shrineX, shrineZ);
    if (sy >= VOXEL_WATER_LEVEL && sy + 1 < VOXEL_Y) {
      clearTreeAtColumn(world, shrineX, shrineZ, sy + 1);
      voxels[voxelIndex(shrineX, sy + 1, shrineZ)] = BLOCK_CHRONO;
    }
  }

  // 6. Overlay sparse player causalEdits in O(edits)
  for (const [key, blockId] of world.causalEdits.entries()) {
    const parts = key.split(',');
    const wx = Number(parts[0]);
    const wy = Number(parts[1]);
    const wz = Number(parts[2]);
    const lx = wx - originX;
    const lz = wz - originZ;
    if (inVoxelBounds(lx, wy, lz)) {
      voxels[voxelIndex(lx, wy, lz)] = blockId;
      userMask[colIndex(lx, lz)] = 1;
    }
  }

  pruneOrphanedLeaves(world);
  world.dirtyMesh = true;
  recomputeSpacetimeFields(world);
}

/**
 * Streams the entire 84x84 single chunk seamlessly across the infinite world by (stepX, stepZ).
 */
export function streamChunkBy(world: SpacetimeVoxelWorld, stepX: number, stepZ: number): void {
  if (stepX === 0 && stepZ === 0) return;

  const N = VOXEL_WATER_GRID;
  const shiftW = (arr: Float32Array) => {
    const copy = new Float32Array(arr);
    arr.fill(0);
    for (let gz = 0; gz < N; gz++) {
      const sz = gz + stepZ;
      if (sz < 0 || sz >= N) continue;
      for (let gx = 0; gx < N; gx++) {
        const sx = gx + stepX;
        if (sx < 0 || sx >= N) continue;
        arr[gz * N + gx] = copy[sz * N + sx];
      }
    }
  };

  shiftW(world.waterCurr);
  shiftW(world.waterPrev);
  shiftW(world.waterVelX);
  shiftW(world.waterVelZ);
  shiftW(world.waterFoam);
  shiftW(world.tectonicCurr);
  shiftW(world.tectonicPrev);

  world.originX += stepX;
  world.originZ += stepZ;
  world.distanceTraveled += Math.hypot(stepX, stepZ);

  world.explorer.x = clamp(world.explorer.x - stepX, 8.5, VOXEL_X - 8.5);
  world.explorer.z = clamp(world.explorer.z - stepZ, 8.5, VOXEL_Z - 8.5);

  materializeChunkAtOrigin(world);

  const vx = clamp(Math.floor(world.explorer.x), 0, VOXEL_X - 1);
  const vz = clamp(Math.floor(world.explorer.z), 0, VOXEL_Z - 1);
  const ground = getTopSolidY(world, vx, vz) + 1.0;
  world.explorer.y = ground;
  world.explorer.inWater = ground < VOXEL_WATER_SURFACE_Y - 0.1;
  packFieldRgba(world);
}

export function teleportSpacetimeChunk(
  world: SpacetimeVoxelWorld,
  targetOriginX: number,
  targetOriginZ: number
): void {
  const tx = Math.round(targetOriginX);
  const tz = Math.round(targetOriginZ);
  world.distanceTraveled += Math.hypot(tx - world.originX, tz - world.originZ);
  world.originX = tx;
  world.originZ = tz;
  world.streamFracX = 0;
  world.streamFracZ = 0;
  materializeChunkAtOrigin(world);
  const cx = Math.floor(VOXEL_X * 0.5);
  const cz = Math.floor(VOXEL_Z * 0.5);
  world.explorer.x = cx + 0.5;
  world.explorer.z = cz + 0.5;
  world.explorer.y = getTopSolidY(world, cx, cz) + 1.0;
  triggerTectonicPulse(world, VOXEL_X * 0.5, VOXEL_Z * 0.5, 0.72);
  packFieldRgba(world);
}

/**
 * Syncs a single column's discrete voxel stack to its continuous physical elevation,
 * sediment, moisture, and weathering age — returning number of blocks changed.
 */
function syncColumnVoxels(
  world: SpacetimeVoxelWorld,
  x: number,
  z: number,
  allowSplash: boolean
): number {
  const ci = colIndex(x, z);
  if (world.userMask[ci] === 1) return 0;

  for (let y = 0; y < VOXEL_Y; y++) {
    if (world.voxels[voxelIndex(x, y, z)] === BLOCK_CHRONO) return 0;
  }

  const targetH = clamp(Math.round(world.columnHeight[ci]), 1, VOXEL_Y - 3);
  const currentTop = getTopTerrainY(world, x, z);
  const surf = pickRealWorldSurfaceBlock(world, x, z, targetH);
  let changed = 0;

  if (targetH > currentTop) {
    for (let y = Math.max(1, currentTop); y <= targetH; y++) {
      const idx = voxelIndex(x, y, z);
      const prev = world.voxels[idx];
      let next: BlockId = BLOCK_STONE;
      if (y === targetH) {
        next = surf;
      } else if (y === targetH - 1 && surf !== BLOCK_STONE && surf !== BLOCK_BASALT) {
        next = surf === BLOCK_SAND || targetH < VOXEL_WATER_LEVEL ? BLOCK_SAND : BLOCK_DIRT;
      }
      if (prev !== next) {
        world.voxels[idx] = next;
        changed++;
      }
    }
    if (allowSplash && currentTop < VOXEL_WATER_LEVEL && targetH >= VOXEL_WATER_LEVEL) {
      injectVoxelWaterSplash(world, x + 0.5, z + 0.5, 0.45);
    }
  } else if (targetH < currentTop) {
    for (let y = targetH + 1; y <= currentTop; y++) {
      const idx = voxelIndex(x, y, z);
      const b = world.voxels[idx];
      if (b !== BLOCK_AIR && b !== BLOCK_CHRONO) {
        world.voxels[idx] = BLOCK_AIR;
        changed++;
      }
    }
    if (world.treeStage[ci] > 0) {
      clearTreeAtColumn(world, x, z, targetH + 1);
    }
    const idxTop = voxelIndex(x, targetH, z);
    if (world.voxels[idxTop] !== surf) {
      world.voxels[idxTop] = surf;
      changed++;
    }
    if (allowSplash && currentTop >= VOXEL_WATER_LEVEL && targetH < VOXEL_WATER_LEVEL) {
      injectVoxelWaterSplash(world, x + 0.5, z + 0.5, 0.55);
    }
  } else {
    const idxTop = voxelIndex(x, currentTop, z);
    if (world.voxels[idxTop] !== surf) {
      world.voxels[idxTop] = surf;
      changed++;
    }
  }

  return changed;
}

/**
 * Real-World Environmental Year Simulation Step:
 * Advances hydraulic erosion, river sediment deposition, thermal weathering,
 * snowmelt, moss weathering, and multi-decade botanical forest succession!
 * Every column ages by `dYears * dilationField[ci]`, so Chrono Cores & the explorer's
 * Time-Sync Bubble genuinely slow centuries down to human time locally!
 */
function stepRealWorldEnvironment(world: SpacetimeVoxelWorld, dYearsBase: number): number {
  const {
    bedrockHeight,
    sedimentDepth,
    columnHeight,
    moisture,
    runoff,
    vegAge,
    rockExposureAge,
    treeStage,
    dilationField,
    userMask,
  } = world;

  // Refresh climate & downhill river runoff every 2 ticks
  if (world.tick % 2 === 0) {
    recomputeHydrologyAndClimate(world);
  }

  const dirs4 = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  let erodedSum = 0;
  let depositedSum = 0;

  // 1. Hydraulic Erosion, Sediment Deposition, Thermal Weathering & Ecological Succession
  for (let z = 1; z < VOXEL_Z - 1; z++) {
    for (let x = 1; x < VOXEL_X - 1; x++) {
      const ci = colIndex(x, z);
      const dil = dilationField[ci];
      const localYears = dYearsBase * dil;
      world.properTime[ci] += localYears;

      if (userMask[ci] === 1) continue;

      const h = columnHeight[ci];
      const m = moisture[ci];
      const flow = runoff[ci];

      // Find steepest downhill neighbor for real hydraulic transport & talus slump
      let lowCi = -1;
      let maxDrop = 0;
      for (let d = 0; d < 4; d++) {
        const nci = colIndex(x + dirs4[d][0], z + dirs4[d][1]);
        const drop = h - columnHeight[nci];
        if (drop > maxDrop) {
          maxDrop = drop;
          lowCi = nci;
        }
      }

      // A. Hydraulic Erosion & Alluvial Deposition (river carving on slopes, deltas on flats!)
      if (lowCi >= 0 && h >= VOXEL_WATER_LEVEL - 0.5) {
        const vegProtection = 1.0 - clamp(vegAge[ci] / 120, 0, 0.58); // Roots bind soil!
        const streamPower = flow * maxDrop * vegProtection;
        if (streamPower > 0.14) {
          const erode = Math.min(0.22, streamPower * localYears * 0.014);
          if (sedimentDepth[ci] >= erode) {
            sedimentDepth[ci] -= erode;
          } else {
            const rem = erode - sedimentDepth[ci];
            sedimentDepth[ci] = 0;
            bedrockHeight[ci] = Math.max(1.2, bedrockHeight[ci] - rem * 0.65);
          }
          // Deposit carried silt downstream (more deposition where downstream flattens or enters water!)
          const depositRatio = columnHeight[lowCi] < VOXEL_WATER_LEVEL + 0.5 ? 0.82 : 0.52;
          const dep = erode * depositRatio;
          sedimentDepth[lowCi] = Math.min(3.5, sedimentDepth[lowCi] + dep);
          erodedSum += erode;
          depositedSum += dep;
        }

        // B. Thermal Weathering / Talus Collapse (steep cliffs > 2.2 blocks slowly soften over centuries)
        if (maxDrop > 2.15) {
          const slump = Math.min(0.14, (maxDrop - 2.15) * localYears * 0.0085);
          bedrockHeight[ci] = Math.max(1.2, bedrockHeight[ci] - slump);
          sedimentDepth[lowCi] = Math.min(3.5, sedimentDepth[lowCi] + slump * 0.85);
          erodedSum += slump;
          depositedSum += slump * 0.85;
        }
      }

      // C. Gentle Geological Uplift on high tectonic ridges (keeps mountains alive over millennia!)
      if (world.law === 'causal-tectonics' || world.law === 'phase-vortex') {
        const target = sampleSpacetimeManifoldHeight(world.law, world.originX + x, world.originZ + z, world.epoch, x, z);
        bedrockHeight[ci] += (target - sedimentDepth[ci] - bedrockHeight[ci]) * Math.min(0.18, localYears * 0.018);
      } else if (world.law === 'earth-sim' && bedrockHeight[ci] > 8.5) {
        // Subtle alpine isostatic rebound balancing long-term erosion
        bedrockHeight[ci] = Math.min(VOXEL_Y - 3.2, bedrockHeight[ci] + localYears * 0.0018);
      }

      // D. Chemical Weathering: rain breaks bare rock slowly into fertile soil & mossy stone
      if (h >= VOXEL_WATER_LEVEL && h < 12.5) {
        if (m > 0.30) {
          sedimentDepth[ci] = Math.min(2.2, sedimentDepth[ci] + m * localYears * 0.0038);
          rockExposureAge[ci] = Math.min(200, rockExposureAge[ci] + m * localYears * 1.35);
        }
      }

      columnHeight[ci] = clamp(bedrockHeight[ci] + sedimentDepth[ci], 1.1, VOXEL_Y - 2.4);

      // E. Botanical Succession (Grass -> Sapling -> Young Tree -> Mature Forest over decades!)
      if (columnHeight[ci] >= VOXEL_WATER_LEVEL + 0.15 && columnHeight[ci] <= 10.6 && m >= 0.27) {
        const growthBoost = (m - 0.22) * (0.65 + Math.min(1.0, sedimentDepth[ci]));
        vegAge[ci] = Math.min(220, vegAge[ci] + localYears * growthBoost * 1.5);
      } else if (columnHeight[ci] < VOXEL_WATER_LEVEL || m < 0.20) {
        // Flooded or drought-stricken land loses vegetation
        vegAge[ci] = Math.max(0, vegAge[ci] - localYears * 2.4);
      }
    }
  }

  world.totalEroded += erodedSum * 12.0; // scale to readable metric tons
  world.totalDeposited += depositedSum * 12.0;

  // 2. Spacetime Elemental DNA Diffusion, Catalysis & Voxel Transmutation every 4 ticks
  let mutated = 0;
  if (world.tick % 4 === 0) {
    stepElementalDnaCatalysis(world, dYearsBase * 4);
    for (let z = 1; z < VOXEL_Z - 1; z++) {
      for (let x = 1; x < VOXEL_X - 1; x++) {
        mutated += syncColumnVoxels(world, x, z, true);
      }
    }

    // Living Forest Lifecycle (Saplings sprout & mature into full trees over decades!)
    let liveTrees = 0;
    for (let z = 3; z < VOXEL_Z - 3; z++) {
      for (let x = 3; x < VOXEL_X - 3; x++) {
        const ci = colIndex(x, z);
        const st = treeStage[ci];
        const age = vegAge[ci];
        const m = moisture[ci];
        const topY = getTopTerrainY(world, x, z);

        if (st > 0) {
          // Existing tree: check if flooded/drought/old-age turnover or ready to grow taller!
          if (topY < VOXEL_WATER_LEVEL || m < 0.22 || age > 205) {
            clearTreeAtColumn(world, x, z, topY + 1);
            vegAge[ci] = 10; // Reseeds meadow after old-growth cycle
            mutated += 4;
          } else {
            const desiredStage = age > 62 ? 3 : age > 34 ? 2 : 1;
            if (desiredStage > st && topY + 5 < VOXEL_Y) {
              treeStage[ci] = desiredStage;
              placeTreeStage(world, x, topY, z, desiredStage);
              mutated += 6;
            }
            liveTrees++;
          }
        } else if (
          age > 24 &&
          m > 0.36 &&
          hash2(world.originX + x, world.originZ + z, 977 + Math.floor(world.worldYears / 15)) < 0.045 &&
          canSupportTree(world, x, z)
        ) {
          treeStage[ci] = 1;
          placeTreeStage(world, x, topY, z, 1);
          liveTrees++;
          mutated += 2;
        }
      }
    }
    world.treeCount = liveTrees;

    if (mutated > 0) {
      mutated += pruneOrphanedLeaves(world);
      world.blocksReshaped += mutated;
      world.dirtyMesh = true;
      recomputeSpacetimeFields(world);
    }
  }

  return mutated;
}

export function recomputeSpacetimeFields(world: SpacetimeVoxelWorld): void {
  const N = VOXEL_WATER_GRID;
  const { voxels, waterObstacle, dilationField } = world;

  const chronoSites: Array<{ x: number; z: number }> = [];
  for (let y = 0; y < VOXEL_Y; y++) {
    for (let z = 0; z < VOXEL_Z; z++) {
      for (let x = 0; x < VOXEL_X; x++) {
        if (voxels[voxelIndex(x, y, z)] === BLOCK_CHRONO) {
          chronoSites.push({ x: x + 0.5, z: z + 0.5 });
        }
      }
    }
  }
  world.chronoCount = chronoSites.length;

  const warp = clamp(world.gravityWarp, 0, 1);
  const ex = world.explorer;
  const syncR2 = ex.syncRadius * ex.syncRadius;

  for (let gz = 0; gz < N; gz++) {
    for (let gx = 0; gx < N; gx++) {
      const gi = gz * N + gx;
      const columnTop = getTopTerrainY(world, gx, gz);
      waterObstacle[gi] = columnTop >= VOXEL_WATER_LEVEL ? 1 : 0;

      // 1. Subtle topographic gravitational time dilation on high peaks
      let massWell = Math.max(0, (columnTop - 6) * 0.015) * warp;

      // 2. Chrono Core gravity wells (strong local slow-time sanctuaries!)
      for (let c = 0; c < chronoSites.length; c++) {
        const dx = gx + 0.5 - chronoSites[c].x;
        const dz = gz + 0.5 - chronoSites[c].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 140) {
          massWell += (0.76 * warp + 0.14) * Math.exp(-d2 / 28.0);
        }
      }

      // 3. Synced Explorer Presence Bubble (slows local environmental aging right around the character!)
      const edx = gx + 0.5 - ex.x;
      const edz = gz + 0.5 - ex.z;
      const ed2 = edx * edx + edz * edz;
      if (ed2 < syncR2 * 2.5) {
        massWell += (0.68 * warp + 0.18) * Math.exp(-ed2 / syncR2);
      }

      dilationField[gi] = clamp(1.0 - massWell, 0.14, 1.0);
    }
  }
}

export function getTopTerrainY(world: SpacetimeVoxelWorld, x: number, z: number): number {
  if (x < 0 || x >= VOXEL_X || z < 0 || z >= VOXEL_Z) return 0;
  for (let y = VOXEL_Y - 1; y >= 0; y--) {
    const b = world.voxels[voxelIndex(x, y, z)];
    if (
      b !== BLOCK_AIR &&
      b !== BLOCK_LEAVES &&
      b !== BLOCK_OLD_GROWTH_LEAVES &&
      b !== BLOCK_WOOD &&
      b !== BLOCK_CHRONO
    ) {
      return y;
    }
  }
  return 0;
}

export function getTopSolidY(world: SpacetimeVoxelWorld, x: number, z: number): number {
  if (x < 0 || x >= VOXEL_X || z < 0 || z >= VOXEL_Z) return 0;
  for (let y = VOXEL_Y - 1; y >= 0; y--) {
    const b = world.voxels[voxelIndex(x, y, z)];
    if (b !== BLOCK_AIR && b !== BLOCK_LEAVES && b !== BLOCK_OLD_GROWTH_LEAVES) return y;
  }
  return 0;
}

export function createSpacetimeVoxelWorld(
  opts: {
    law?: SpacetimeWorldLaw;
    gravityWarp?: number;
    timeRate?: number;
    yearsPerSecond?: number;
    evolving?: boolean;
    roaming?: boolean;
  } = {}
): SpacetimeVoxelWorld {
  const law = opts.law ?? 'earth-sim';
  const gravityWarp = opts.gravityWarp ?? 0.78;
  const yearsPerSecond = opts.yearsPerSecond ?? (opts.timeRate ? opts.timeRate * 10 : 14);
  const evolving = opts.evolving ?? true;
  const roaming = opts.roaming ?? (law === 'giant-atlas');

  const voxels = new Uint8Array(VOXEL_X * VOXEL_Y * VOXEL_Z);
  const colLen = VOXEL_X * VOXEL_Z;
  const wLen = VOXEL_WATER_GRID * VOXEL_WATER_GRID;

  const world: SpacetimeVoxelWorld = {
    law,
    tick: 0,
    epoch: 0,
    worldYears: 0,
    explorerSeconds: 0,
    yearsPerSecond,
    evolving,
    roaming,
    gravityWarp,
    timeRate: yearsPerSecond / 10,
    originX: 0,
    originZ: 0,
    streamFracX: 0,
    streamFracZ: 0,
    roamAngle: 0.42,
    distanceTraveled: 0,
    causalEdits: new Map<string, BlockId>(),
    dnaSeeds: new Map<string, ElementDnaSeed>(),
    elementDna: new Float32Array(colLen * ELEMENT_COUNT),
    discoveredCompounds: new Set<CompoundId>(),
    reactionCount: 0,
    lastReactionLabel: null,
    voxels,
    userMask: new Uint8Array(colLen),
    properTime: new Float32Array(colLen),
    bedrockHeight: new Float32Array(colLen),
    sedimentDepth: new Float32Array(colLen),
    columnHeight: new Float32Array(colLen),
    moisture: new Float32Array(colLen),
    runoff: new Float32Array(colLen),
    vegAge: new Float32Array(colLen),
    rockExposureAge: new Float32Array(colLen),
    treeStage: new Uint8Array(colLen),
    waterCurr: new Float32Array(wLen),
    waterPrev: new Float32Array(wLen),
    waterVelX: new Float32Array(wLen),
    waterVelZ: new Float32Array(wLen),
    waterFoam: new Float32Array(wLen),
    waterObstacle: new Uint8Array(wLen),
    dilationField: new Float32Array(wLen).fill(1.0),
    tectonicCurr: new Float32Array(wLen),
    tectonicPrev: new Float32Array(wLen),
    fieldRgba: new Uint8Array(wLen * 4),
    pulses: [],
    debris: [],
    explorer: {
      x: VOXEL_X * 0.52,
      y: 7.0,
      z: VOXEL_Z * 0.54,
      yaw: 0.42,
      stridePhase: 0,
      targetX: VOXEL_X * 0.58,
      targetZ: VOXEL_Z * 0.52,
      inWater: false,
      submersionRatio: 0,
      dragFactor: 1.0,
      buoyancyForceN: 0,
      walkingEntropyJK: 0,
      syncRadius: 7.5,
    },
    dirtyMesh: true,
    chronoCount: 0,
    blocksReshaped: 0,
    totalEroded: 0,
    totalDeposited: 0,
    treeCount: 0,
    rainBoost: new Float32Array(colLen),
  };

  materializeChunkAtOrigin(world);

  // Place explorer cleanly in the scenic central valley on solid ground
  const cx = Math.floor(VOXEL_X * 0.52);
  const cz = Math.floor(VOXEL_Z * 0.54);
  world.explorer.x = cx + 0.5;
  world.explorer.z = cz + 0.5;
  world.explorer.y = getTopSolidY(world, cx, cz) + 1.0;

  recomputeSpacetimeFields(world);
  triggerTectonicPulse(world, VOXEL_X * 0.65, VOXEL_Z * 0.68, 0.55);
  packFieldRgba(world);
  return world;
}

export function mineVoxelAt(world: SpacetimeVoxelWorld, x: number, y: number, z: number): boolean {
  if (!inVoxelBounds(x, y, z) || y <= 0) return false;
  const idx = voxelIndex(x, y, z);
  const prev = world.voxels[idx] as BlockId;
  if (prev === BLOCK_AIR) return false;

  world.voxels[idx] = BLOCK_AIR;
  const ci = colIndex(x, z);
  world.userMask[ci] = 1;
  world.causalEdits.set(editKey(world.originX + x, y, world.originZ + z), BLOCK_AIR);
  world.columnHeight[ci] = getTopTerrainY(world, x, z);
  world.bedrockHeight[ci] = Math.min(world.bedrockHeight[ci], world.columnHeight[ci]);
  world.dirtyMesh = true;
  world.blocksReshaped++;

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + world.tick * 0.37;
    const spd = 1.6 + (i % 3) * 0.7;
    world.debris.push({
      x: x + 0.5 + Math.cos(ang) * 0.2,
      y: y + 0.55,
      z: z + 0.5 + Math.sin(ang) * 0.2,
      vx: Math.cos(ang) * spd,
      vy: 2.3 + (i % 2) * 1.2,
      vz: Math.sin(ang) * spd,
      blockId: prev,
      life: 0,
      maxLife: 0.75 + (i % 3) * 0.12,
    });
  }
  if (world.debris.length > 48) {
    world.debris.splice(0, world.debris.length - 48);
  }

  if (prev === BLOCK_WOOD) {
    world.treeStage[ci] = 0;
    pruneOrphanedLeaves(world);
  }
  recomputeHydrologyAndClimate(world);
  recomputeSpacetimeFields(world);

  if (y <= VOXEL_WATER_LEVEL) {
    injectVoxelWaterSplash(world, x + 0.5, z + 0.5, 0.95);
  } else {
    triggerTectonicPulse(world, x + 0.5, z + 0.5, 0.38);
  }
  return true;
}

export function placeVoxelAt(
  world: SpacetimeVoxelWorld,
  x: number,
  y: number,
  z: number,
  blockId: BlockId
): boolean {
  if (!inVoxelBounds(x, y, z) || blockId === BLOCK_AIR) return false;
  const idx = voxelIndex(x, y, z);
  if (world.voxels[idx] !== BLOCK_AIR) return false;

  world.voxels[idx] = blockId;
  const ci = colIndex(x, z);
  world.userMask[ci] = 1;
  world.causalEdits.set(editKey(world.originX + x, y, world.originZ + z), blockId);
  world.columnHeight[ci] = Math.max(world.columnHeight[ci], y);
  world.dirtyMesh = true;
  world.blocksReshaped++;
  recomputeHydrologyAndClimate(world);
  recomputeSpacetimeFields(world);

  if (blockId === BLOCK_CHRONO) {
    triggerTectonicPulse(world, x + 0.5, z + 0.5, 1.0);
  } else if (y <= VOXEL_WATER_LEVEL) {
    injectVoxelWaterSplash(world, x + 0.5, z + 0.5, 0.85);
  } else {
    triggerTectonicPulse(world, x + 0.5, z + 0.5, 0.32);
  }
  return true;
}

/**
 * Triggers a localized real-world monsoon storm at (wx, wz):
 * saturates soil moisture, boosts downhill river runoff & valley carving, and splashes surface water.
 */
export function triggerMonsoonRain(
  world: SpacetimeVoxelWorld,
  wx: number,
  wz: number,
  strength = 1.0
): void {
  const cx = Math.round(wx);
  const cz = Math.round(wz);
  const rad = 14;
  for (let dz = -rad; dz <= rad; dz++) {
    const z = cz + dz;
    if (z < 1 || z >= VOXEL_Z - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const x = cx + dx;
      if (x < 1 || x >= VOXEL_X - 1) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > rad * rad) continue;
      const w = Math.exp(-d2 / (rad * rad * 0.36)) * strength;
      const ci = colIndex(x, z);
      world.rainBoost[ci] = Math.min(2.0, world.rainBoost[ci] + w * 1.15);
      world.moisture[ci] = Math.min(1.0, world.moisture[ci] + w * 0.35);
      if (world.waterObstacle[ci] === 0) {
        world.waterCurr[ci] = clamp(world.waterCurr[ci] + Math.sin(d2 * 0.45) * w * 0.25, -1.2, 1.2);
        world.waterFoam[ci] = clamp(world.waterFoam[ci] + w * 0.35, 0, 1);
      }
    }
  }
  recomputeHydrologyAndClimate(world);
  packFieldRgba(world);
}

/**
 * Advances chemical DNA catalysis and slow downhill diffusion across centuries.
 * Emergent compounds (Water of Life, Spirit Crystal, Brimstone, Hydro Springs)
 * actively reshape surrounding moisture, soil fertility, and nearby DNA!
 */
function stepElementalDnaCatalysis(world: SpacetimeVoxelWorld, dYears: number): void {
  const { elementDna, moisture, rainBoost, vegAge, sedimentDepth, columnHeight, dilationField } =
    world;
  const dirs4 = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  const rate = clamp(dYears * 0.012, 0.002, 0.085);

  for (let z = 1; z < VOXEL_Z - 1; z++) {
    for (let x = 1; x < VOXEL_X - 1; x++) {
      const ci = colIndex(x, z);
      const base = ci * ELEMENT_COUNT;
      const m = moisture[ci];
      const rxn = evaluateColumnReaction(elementDna, base, m);
      if (!rxn) continue;

      const localRate = rate * dilationField[ci];
      if (!world.discoveredCompounds.has(rxn.id)) {
        world.discoveredCompounds.add(rxn.id);
        world.reactionCount++;
        world.lastReactionLabel = `${rxn.name} (${rxn.formula})`;
      }

      if (rxn.id === 'mineral-aquifer') {
        // Real pressurized karst spring: feeds downhill water moisture & dissolved minerals
        rainBoost[ci] = Math.min(2.0, rainBoost[ci] + localRate * 3.8);
        moisture[ci] = Math.min(1.0, moisture[ci] + localRate * 2.2);
        vegAge[ci] = Math.min(220, vegAge[ci] + dYears * 2.0);
        for (let d = 0; d < 4; d++) {
          const nci = colIndex(x + dirs4[d][0], z + dirs4[d][1]);
          const nb = nci * ELEMENT_COUNT;
          const downhill = columnHeight[nci] <= columnHeight[ci] + 0.35 ? 1.5 : 0.65;
          moisture[nci] = Math.min(1.0, moisture[nci] + localRate * 1.45 * downhill);
          vegAge[nci] = Math.min(220, vegAge[nci] + dYears * 1.1 * downhill);
          elementDna[nb + EL_H] = Math.min(0.95, elementDna[nb + EL_H] + localRate * 0.36 * downhill);
          elementDna[nb + EL_O] = Math.min(0.95, elementDna[nb + EL_O] + localRate * 0.32 * downhill);
          elementDna[nb + EL_C] = Math.min(0.95, elementDna[nb + EL_C] + localRate * 0.24 * downhill);
        }
      } else if (rxn.id === 'water-liquid') {
        // Gravity-driven liquid H₂O seeps downhill, raising moisture & aquifer flow
        rainBoost[ci] = Math.min(1.8, rainBoost[ci] + localRate * 2.6);
        moisture[ci] = Math.min(1.0, moisture[ci] + localRate * 1.7);
        for (let d = 0; d < 4; d++) {
          const nci = colIndex(x + dirs4[d][0], z + dirs4[d][1]);
          if (columnHeight[nci] <= columnHeight[ci] + 0.15) {
            moisture[nci] = Math.min(1.0, moisture[nci] + localRate * 0.9);
          }
        }
      } else if (rxn.id === 'sulfur-brimstone') {
        // Volcanic mineral weathering enriches neighboring sediment depth over decades
        for (let d = 0; d < 4; d++) {
          const nci = colIndex(x + dirs4[d][0], z + dirs4[d][1]);
          sedimentDepth[nci] = Math.min(2.6, sedimentDepth[nci] + localRate * 0.35);
          vegAge[nci] = Math.min(220, vegAge[nci] + dYears * 0.45);
        }
      } else if (rxn.id === 'nitrate-soil') {
        // Biological nitrogen fixation fertilizes topsoil & nearby meadows
        vegAge[ci] = Math.min(220, vegAge[ci] + dYears * 2.0);
        sedimentDepth[ci] = Math.min(2.4, sedimentDepth[ci] + localRate * 0.32);
        for (let d = 0; d < 4; d++) {
          const nci = colIndex(x + dirs4[d][0], z + dirs4[d][1]);
          const nb = nci * ELEMENT_COUNT;
          if (elementDna[nb + EL_N] < 0.42) {
            elementDna[nb + EL_N] = Math.min(0.42, elementDna[nb + EL_N] + localRate * 0.16);
          }
        }
      } else if (rxn.id === 'old-growth-forest') {
        vegAge[ci] = Math.min(220, vegAge[ci] + dYears * 2.2);
        for (let y = VOXEL_WATER_LEVEL; y < VOXEL_Y; y++) {
          const idx = voxelIndex(x, y, z);
          if (world.voxels[idx] === BLOCK_LEAVES) {
            world.voxels[idx] = BLOCK_OLD_GROWTH_LEAVES;
            world.dirtyMesh = true;
          }
        }
      }
    }
  }
}

/**
 * Inspects the 8-element chemical DNA vector and active compound at local (x, z).
 */
export function inspectBlockDnaAt(
  world: SpacetimeVoxelWorld,
  x: number,
  z: number
): BlockDnaReading {
  const cx = clamp(Math.round(x), 0, VOXEL_X - 1);
  const cz = clamp(Math.round(z), 0, VOXEL_Z - 1);
  const ci = colIndex(cx, cz);
  const topY = getTopTerrainY(world, cx, cz);
  const blockId = world.voxels[voxelIndex(cx, topY, cz)];
  return readColumnDna(
    world.elementDna,
    ci * ELEMENT_COUNT,
    world.originX + cx,
    world.originZ + cz,
    blockId,
    world.moisture[ci]
  );
}

/**
 * Planet Master Element Seeding: drops a Periodic Element (H, O, C, Si, Fe, Ca, S, or Æ)
 * onto local terrain coordinate (x, z). Anchors persistently in global Giant ∞ coordinates,
 * immediately triggers matching Periodic Reaction Table syntheses, and emits a physical pulse.
 */
export function seedElementAt(
  world: SpacetimeVoxelWorld,
  x: number,
  z: number,
  element: ElementIndex,
  strength = 0.62,
  radius = 6
): { reaction: ElementReactionDef | null; reading: BlockDnaReading; changedBlocks: number } {
  const cx = clamp(Math.round(x), 1, VOXEL_X - 2);
  const cz = clamp(Math.round(z), 1, VOXEL_Z - 2);
  const gwx = world.originX + cx;
  const gwz = world.originZ + cz;

  // Store persistently by global Giant World coordinate + element so it survives roaming/jumping
  const seedKey = `${gwx},${gwz},${element}`;
  const prevSeed = world.dnaSeeds.get(seedKey);
  world.dnaSeeds.set(seedKey, {
    wx: gwx,
    wz: gwz,
    element,
    strength: clamp((prevSeed?.strength ?? 0) + strength * 0.85, 0.25, 1.0),
    radius,
  });

  let topReaction: ElementReactionDef | null = null;
  let changedBlocks = 0;

  for (let dz = -radius; dz <= radius; dz++) {
    const tz = cz + dz;
    if (tz < 1 || tz >= VOXEL_Z - 1) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx;
      if (tx < 1 || tx >= VOXEL_X - 1) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > radius * radius) continue;

      const falloff = Math.exp(-d2 / (radius * radius * 0.44));
      const ci = colIndex(tx, tz);
      const base = ci * ELEMENT_COUNT;
      world.elementDna[base + element] = clamp(
        world.elementDna[base + element] + strength * falloff,
        0,
        1
      );

      // Direct physical side-effects for H/O moisture and C fertility
      if (element === EL_H || element === EL_O) {
        if (world.elementDna[base + EL_H] >= 0.42 && world.elementDna[base + EL_O] >= 0.42) {
          world.moisture[ci] = clamp(world.moisture[ci] + 0.35 * falloff, 0, 1);
          world.rainBoost[ci] = Math.min(2.0, world.rainBoost[ci] + 0.7 * falloff);
        }
      } else if (element === EL_C) {
        world.sedimentDepth[ci] = Math.min(2.6, world.sedimentDepth[ci] + 0.22 * falloff);
        world.vegAge[ci] = Math.min(220, world.vegAge[ci] + 18 * falloff);
      }

      const rxn = evaluateColumnReaction(world.elementDna, base, world.moisture[ci]);
      if (rxn) {
        if (dx === 0 && dz === 0) {
          topReaction = rxn;
        } else if (!topReaction) {
          topReaction = rxn;
        }
        if (!world.discoveredCompounds.has(rxn.id)) {
          world.discoveredCompounds.add(rxn.id);
          world.reactionCount++;
          world.lastReactionLabel = `${rxn.name} (${rxn.formula})`;
        } else if (dx === 0 && dz === 0) {
          world.reactionCount++;
          world.lastReactionLabel = `${rxn.name} (${rxn.formula})`;
        }
        // Immediately grow old-growth leaves for nitrogen-fed cellulose reactions
        if (rxn.id === 'old-growth-forest') {
          for (let y = VOXEL_WATER_LEVEL; y < VOXEL_Y; y++) {
            const idx = voxelIndex(tx, y, tz);
            if (world.voxels[idx] === BLOCK_LEAVES) {
              world.voxels[idx] = BLOCK_OLD_GROWTH_LEAVES;
              changedBlocks++;
            }
          }
        }
      }

      // Immediately materialize any transmuted compound surface blocks (even on user columns)
      const prevMask = world.userMask[ci];
      world.userMask[ci] = 0;
      changedBlocks += syncColumnVoxels(world, tx, tz, false);
      world.userMask[ci] = prevMask;
    }
  }

  // If Old-Growth Cellulose Forest was catalyzed, sprout a dense old-growth tree on dry land!
  if (topReaction?.id === 'old-growth-forest') {
    let sprouted = false;
    for (let r = 0; r <= 3 && !sprouted; r++) {
      for (let dz = -r; dz <= r && !sprouted; dz++) {
        for (let dx = -r; dx <= r && !sprouted; dx++) {
          const sx = cx + dx;
          const sz = cz + dz;
          if (sx < 2 || sx >= VOXEL_X - 2 || sz < 2 || sz >= VOXEL_Z - 2) continue;
          const topY = getTopTerrainY(world, sx, sz);
          if (topY >= VOXEL_WATER_LEVEL && topY + 5 < VOXEL_Y) {
            world.treeStage[colIndex(sx, sz)] = 3;
            placeTreeStage(world, sx, topY, sz, 3);
            world.treeCount++;
            changedBlocks += 10;
            sprouted = true;
          }
        }
      }
    }
  }

  if (changedBlocks > 0) {
    world.blocksReshaped += changedBlocks;
    world.dirtyMesh = true;
  }

  recomputeHydrologyAndClimate(world);
  recomputeSpacetimeFields(world);
  triggerTectonicPulse(world, cx + 0.5, cz + 0.5, topReaction ? 0.62 : 0.34);
  packFieldRgba(world);

  const reading = inspectBlockDnaAt(world, cx, cz);
  return { reaction: topReaction, reading, changedBlocks };
}

/**
 * Seeds a complete stoichiometric DNA sequence (e.g. "2H·1O", "2o1h", "1Si·2O", "2Fe·3O", "1Fe·2S")
 * directly onto local terrain (x, z), adding each element proportional to its atom count!
 */
export function seedDnaSequenceAt(
  world: SpacetimeVoxelWorld,
  x: number,
  z: number,
  sequence: string,
  radius = 6
): { reaction: ElementReactionDef | null; reading: BlockDnaReading; changedBlocks: number } {
  const atoms = parseDnaSequence(sequence);
  let lastRes: { reaction: ElementReactionDef | null; reading: BlockDnaReading; changedBlocks: number } | null =
    null;
  let totalChanged = 0;

  for (const [element, count] of atoms.entries()) {
    const strength = clamp(0.42 + count * 0.14, 0.45, 0.85);
    const res = seedElementAt(world, x, z, element, strength, radius);
    totalChanged += res.changedBlocks;
    lastRes = res;
  }

  if (!lastRes) {
    return { reaction: null, reading: inspectBlockDnaAt(world, x, z), changedBlocks: 0 };
  }
  return {
    reaction: lastRes.reaction,
    reading: inspectBlockDnaAt(world, x, z),
    changedBlocks: totalChanged,
  };
}

export function injectVoxelWaterSplash(
  world: SpacetimeVoxelWorld,
  wx: number,
  wz: number,
  strength = 0.85
): void {
  const N = VOXEL_WATER_GRID;
  const gx0 = Math.round(wx);
  const gz0 = Math.round(wz);
  const rad = 4;
  for (let dz = -rad; dz <= rad; dz++) {
    const gz = gz0 + dz;
    if (gz < 1 || gz >= N - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const gx = gx0 + dx;
      if (gx < 1 || gx >= N - 1) continue;
      const gi = gz * N + gx;
      if (world.waterObstacle[gi] === 1) continue;
      const d2 = dx * dx + dz * dz;
      const g = Math.exp(-d2 / 4.8) * strength;
      world.waterCurr[gi] = clamp(world.waterCurr[gi] + g * 0.72, -1.2, 1.2);
      world.waterFoam[gi] = clamp(world.waterFoam[gi] + g * 0.65, 0, 1);
    }
  }
}

export function triggerTectonicPulse(
  world: SpacetimeVoxelWorld,
  wx: number,
  wz: number,
  strength = 1.0
): void {
  world.pulses.push({ x: wx, z: wz, bornTick: world.tick, strength });
  if (world.pulses.length > 8) world.pulses.shift();

  const N = VOXEL_WATER_GRID;
  const gx0 = Math.round(wx);
  const gz0 = Math.round(wz);
  const rad = 7;
  for (let dz = -rad; dz <= rad; dz++) {
    const gz = gz0 + dz;
    if (gz < 1 || gz >= N - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const gx = gx0 + dx;
      if (gx < 1 || gx >= N - 1) continue;
      const gi = gz * N + gx;
      const d2 = dx * dx + dz * dz;
      const bump = Math.exp(-d2 / 14.0) * strength;
      world.tectonicCurr[gi] = clamp(world.tectonicCurr[gi] + bump * 0.95, -1.2, 1.2);
      if (world.waterObstacle[gi] === 0) {
        world.waterCurr[gi] = clamp(world.waterCurr[gi] + bump * 0.62, -1.2, 1.2);
        world.waterFoam[gi] = clamp(world.waterFoam[gi] + bump * 0.45, 0, 1);
      }
    }
  }
}

export function updateVoxelGravityWarp(world: SpacetimeVoxelWorld, warp: number): void {
  world.gravityWarp = clamp(warp, 0, 1);
  recomputeSpacetimeFields(world);
}

function stepExplorerAndStream(
  world: SpacetimeVoxelWorld,
  dt: number,
  moveX: number,
  moveZ: number
): void {
  const ex = world.explorer;
  const hasManualMove = Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05;

  if (world.law === 'giant-atlas' && (hasManualMove || world.roaming)) {
    let dirX = moveX;
    let dirZ = moveZ;
    if (!hasManualMove) {
      world.roamAngle += Math.sin(world.tick * 0.015) * dt * 0.16;
      dirX = Math.cos(world.roamAngle);
      dirZ = Math.sin(world.roamAngle);
    }
    const mag = Math.hypot(dirX, dirZ) || 1;
    dirX /= mag;
    dirZ /= mag;

    const travelSpeed = hasManualMove ? 8.5 : 4.2 * clamp(world.timeRate, 0.4, 2.5);
    world.streamFracX += dirX * travelSpeed * dt;
    world.streamFracZ += dirZ * travelSpeed * dt;

    ex.yaw = Math.atan2(dirX, dirZ);
    ex.stridePhase += dt * travelSpeed * 2.2;

    ex.x += (VOXEL_X * 0.5 - ex.x) * Math.min(1, dt * 3.0);
    ex.z += (VOXEL_Z * 0.5 - ex.z) * Math.min(1, dt * 3.0);

    const stepX = Math.trunc(world.streamFracX);
    const stepZ = Math.trunc(world.streamFracZ);
    if (stepX !== 0 || stepZ !== 0) {
      world.streamFracX -= stepX;
      world.streamFracZ -= stepZ;
      streamChunkBy(world, stepX, stepZ);
    }
  } else if (hasManualMove) {
    // Synced explorer walks freely across the massive 84x84 continent!
    const mag = Math.hypot(moveX, moveZ) || 1;
    const dx = moveX / mag;
    const dz = moveZ / mag;
    ex.yaw = Math.atan2(dx, dz);
    const speed = ex.inWater ? 3.2 : 5.2;
    const nextX = clamp(ex.x + dx * speed * dt, 2.5, VOXEL_X - 2.5);
    const nextZ = clamp(ex.z + dz * speed * dt, 2.5, VOXEL_Z - 2.5);
    const curG = getTopSolidY(world, clamp(Math.floor(ex.x), 0, VOXEL_X - 1), clamp(Math.floor(ex.z), 0, VOXEL_Z - 1)) + 1.0;
    const nxtG = getTopSolidY(world, clamp(Math.floor(nextX), 0, VOXEL_X - 1), clamp(Math.floor(nextZ), 0, VOXEL_Z - 1)) + 1.0;
    if (nxtG - curG <= 1.8) {
      ex.x = nextX;
      ex.z = nextZ;
      ex.stridePhase += dt * speed * 2.6;
      world.distanceTraveled += speed * dt;
    }
  } else {
    // Calm autonomous valley wandering when roaming is off
    const dx = ex.targetX - ex.x;
    const dz = ex.targetZ - ex.z;
    if (Math.hypot(dx, dz) < 1.8 || world.tick % 160 === 0) {
      const angle = world.tick * 0.37 + 1.1;
      const rad = 10 + ((world.tick * 13) % 16);
      ex.targetX = clamp(VOXEL_X * 0.5 + Math.cos(angle) * rad, 6.5, VOXEL_X - 6.5);
      ex.targetZ = clamp(VOXEL_Z * 0.5 + Math.sin(angle) * rad, 6.5, VOXEL_Z - 6.5);
    }
    const desiredYaw = Math.atan2(ex.targetX - ex.x, ex.targetZ - ex.z);
    let diff = desiredYaw - ex.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    ex.yaw += diff * Math.min(1, dt * 4.0);

    const speed = ex.inWater ? 2.1 : 3.1;
    const nextX = clamp(ex.x + Math.sin(ex.yaw) * speed * dt, 3.5, VOXEL_X - 3.5);
    const nextZ = clamp(ex.z + Math.cos(ex.yaw) * speed * dt, 3.5, VOXEL_Z - 3.5);
    const curGround = getTopSolidY(world, clamp(Math.floor(ex.x), 0, VOXEL_X - 1), clamp(Math.floor(ex.z), 0, VOXEL_Z - 1)) + 1.0;
    const nextGround = getTopSolidY(world, clamp(Math.floor(nextX), 0, VOXEL_X - 1), clamp(Math.floor(nextZ), 0, VOXEL_Z - 1)) + 1.0;
    if (nextGround - curGround <= 1.5) {
      ex.x = nextX;
      ex.z = nextZ;
      ex.stridePhase += dt * speed * 3.0;
    } else {
      ex.yaw += 1.2;
    }
  }

  const finalVx = clamp(Math.floor(ex.x), 0, VOXEL_X - 1);
  const finalVz = clamp(Math.floor(ex.z), 0, VOXEL_Z - 1);
  const finalGround = getTopSolidY(world, finalVx, finalVz) + 1.0;
  const explorerHeight = 2.4;
  const localWaterSurf = VOXEL_WATER_SURFACE_Y + world.waterCurr[colIndex(finalVx, finalVz)] * 0.28;
  const waterColDepth = Math.max(0, localWaterSurf - finalGround);

  // Real submergibility & Archimedes buoyancy: if deep water exceeds 74% of height, explorer floats/swims!
  const targetY =
    waterColDepth > explorerHeight * 0.74
      ? localWaterSurf - explorerHeight * 0.78
      : finalGround;
  ex.y += (targetY - ex.y) * Math.min(1, dt * 10.0);
  if (ex.y < finalGround - 0.15) ex.y = finalGround;

  const subDepth = clamp(localWaterSurf - ex.y, 0, explorerHeight);
  ex.submersionRatio = clamp(subDepth / explorerHeight, 0, 1);
  ex.dragFactor = clamp(1.0 - 0.60 * Math.pow(ex.submersionRatio, 1.15), 0.38, 1.0);
  ex.buoyancyForceN = 998.0 * 9.81 * 0.072 * ex.submersionRatio;
  ex.inWater = ex.submersionRatio > 0.05;

  if (ex.inWater) {
    // Hydrodynamic walking entropy: drag work dissipated into turbulent water wake (ΔS = P_drag * dt / T)
    const walkSpeedMs = (hasManualMove ? 4.4 : 2.6) * ex.dragFactor;
    const powerW = 0.5 * 998.0 * 1.05 * (0.52 * ex.submersionRatio) * Math.pow(walkSpeedMs, 3);
    ex.walkingEntropyJK += (powerW / 293.15) * dt;
    if (world.tick % 4 === 0) {
      injectVoxelWaterSplash(world, ex.x, ex.z, clamp(0.24 + ex.submersionRatio * 0.42, 0.24, 0.68));
    }
  }

  // Update explorer's portable Time-Sync Bubble periodically as they walk
  if (world.tick % 6 === 0) {
    recomputeSpacetimeFields(world);
  }
}

export function stepSpacetimeVoxelWorld(
  world: SpacetimeVoxelWorld,
  dt = 1 / 30,
  moveX = 0,
  moveZ = 0
): void {
  world.tick += 1;
  world.explorerSeconds += dt;
  world.timeRate = world.yearsPerSecond / 10;

  // 1. Synced Explorer & Single-Chunk Giant World Streaming
  stepExplorerAndStream(world, dt, moveX, moveZ);

  // 2. Real-World Environmental Years Passing (erosion, deposition, snow, moss, forest growth!)
  if (world.evolving) {
    const dYears = dt * clamp(world.yearsPerSecond, 0.5, 60);
    world.worldYears += dYears;
    world.epoch += dt * clamp(world.timeRate, 0.2, 4.0) * 0.45;
    stepRealWorldEnvironment(world, dYears);
  }

  // 3. Coupled 84x84 Shallow-Water & Tectonic Wave PDEs
  const N = VOXEL_WATER_GRID;
  const {
    waterCurr,
    waterPrev,
    waterVelX,
    waterVelZ,
    waterFoam,
    waterObstacle,
    dilationField,
    tectonicCurr,
    tectonicPrev,
  } = world;

  const nextWater = new Float32Array(N * N);
  const nextTec = new Float32Array(N * N);
  const wPhase = world.tick * 0.08;
  const dampW = 0.989;
  const dampT = 0.968;

  for (let gz = 1; gz < N - 1; gz++) {
    const row = gz * N;
    for (let gx = 1; gx < N - 1; gx++) {
      const i = row + gx;
      const dil = dilationField[i];

      const tLap =
        tectonicCurr[i - 1] +
        tectonicCurr[i + 1] +
        tectonicCurr[i - N] +
        tectonicCurr[i + N] -
        4 * tectonicCurr[i];
      const cT = 0.34 * (0.55 + 0.45 * dil);
      nextTec[i] = clamp((2 * tectonicCurr[i] - tectonicPrev[i] + cT * cT * tLap) * dampT, -1.2, 1.2);

      if (waterObstacle[i] === 1) {
        nextWater[i] = 0;
        waterVelX[i] = 0;
        waterVelZ[i] = 0;
        waterFoam[i] *= 0.85;
        continue;
      }

      const hL = waterObstacle[i - 1] === 1 ? waterCurr[i] : waterCurr[i - 1];
      const hR = waterObstacle[i + 1] === 1 ? waterCurr[i] : waterCurr[i + 1];
      const hU = waterObstacle[i - N] === 1 ? waterCurr[i] : waterCurr[i - N];
      const hD = waterObstacle[i + N] === 1 ? waterCurr[i] : waterCurr[i + N];

      const lap = hL + hR + hU + hD - 4 * waterCurr[i];
      const cW = 0.42 * (0.45 + 0.55 * dil);
      let hNext = (2 * waterCurr[i] - waterPrev[i] + cW * cW * lap) * dampW;

      // River runoff gently feeds lively wave energy into estuaries & coastal currents
      const swell =
        Math.sin(gx * 0.19 + gz * 0.14 - wPhase) * 0.0085 +
        Math.cos(gx * 0.25 - gz * 0.17 + wPhase * 0.82) * 0.0065;
      hNext += swell + (nextTec[i] - tectonicCurr[i]) * 0.22;
      nextWater[i] = clamp(hNext, -1.2, 1.2);

      waterVelX[i] = (hL - hR) * 0.5;
      waterVelZ[i] = (hU - hD) * 0.5;

      const nearShore =
        waterObstacle[i - 1] + waterObstacle[i + 1] + waterObstacle[i - N] + waterObstacle[i + N];
      const speed = Math.hypot(waterVelX[i], waterVelZ[i]);
      const foamAdd = (nearShore > 0 ? 0.048 : 0) + (speed > 0.12 ? speed * 0.22 : 0);
      waterFoam[i] = clamp(waterFoam[i] * 0.94 + foamAdd, 0, 1);
    }
  }

  waterPrev.set(waterCurr);
  waterCurr.set(nextWater);
  tectonicPrev.set(tectonicCurr);
  tectonicCurr.set(nextTec);

  // 4. Normal-Physics Ballistic & Buoyant Debris (ρ < 1.0 floats & drifts; ρ > 1.0 sinks!)
  for (let i = world.debris.length - 1; i >= 0; i--) {
    const d = world.debris[i];
    d.life += dt;
    if (d.life >= d.maxLife) {
      world.debris.splice(i, 1);
      continue;
    }
    const density = getBlockDensityGcm3(d.blockId);
    const gx = clamp(Math.floor(d.x), 0, VOXEL_X - 1);
    const gz = clamp(Math.floor(d.z), 0, VOXEL_Z - 1);
    const wi = colIndex(gx, gz);
    const waterY = VOXEL_WATER_SURFACE_Y + world.waterCurr[wi] * 0.25;

    if (d.y < waterY && world.waterObstacle[wi] === 0) {
      // Archimedes buoyancy in water: wood/leaves/snow float upward, stone/iron sink with fluid drag
      const subFrac = clamp((waterY - d.y) / 0.35, 0, 1);
      const netAccelY = 9.81 * ((1.0 / Math.max(0.25, density)) * subFrac - 1.0);
      const drag = Math.exp(-3.5 * dt);
      if (d.vy < -1.0) {
        injectVoxelWaterSplash(world, d.x, d.z, 0.22);
      }
      d.vy = (d.vy + netAccelY * dt) * drag;
      d.vx = (d.vx + world.waterVelX[wi] * 2.2 * dt) * drag;
      d.vz = (d.vz + world.waterVelZ[wi] * 2.2 * dt) * drag;
    } else {
      d.vy -= 9.81 * dt;
    }

    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
  }

  packFieldRgba(world);
}

export function packFieldRgba(world: SpacetimeVoxelWorld): void {
  const N = VOXEL_WATER_GRID;
  const rgba = world.fieldRgba;
  for (let i = 0; i < N * N; i++) {
    const o = i * 4;
    rgba[o] = clamp(Math.round((world.waterCurr[i] * 0.5 + 0.5) * 255), 0, 255);
    rgba[o + 1] = clamp(Math.round(world.waterFoam[i] * 255), 0, 255);
    rgba[o + 2] = clamp(Math.round((world.tectonicCurr[i] * 0.5 + 0.5) * 255), 0, 255);
    rgba[o + 3] = clamp(Math.round(world.dilationField[i] * 255), 0, 255);
  }
}

interface FaceDef {
  dir: [number, number, number];
  faceType: number;
  corners: Array<{
    pos: [number, number, number];
    uv: [number, number];
    s1: [number, number, number];
    s2: [number, number, number];
  }>;
}

const VOXEL_FACES: ReadonlyArray<FaceDef> = [
  {
    dir: [0, 1, 0],
    faceType: 0,
    corners: [
      { pos: [0, 1, 1], uv: [0, 1], s1: [-1, 0, 0], s2: [0, 0, 1] },
      { pos: [1, 1, 1], uv: [1, 1], s1: [1, 0, 0], s2: [0, 0, 1] },
      { pos: [1, 1, 0], uv: [1, 0], s1: [1, 0, 0], s2: [0, 0, -1] },
      { pos: [0, 1, 0], uv: [0, 0], s1: [-1, 0, 0], s2: [0, 0, -1] },
    ],
  },
  {
    dir: [0, -1, 0],
    faceType: 1,
    corners: [
      { pos: [0, 0, 0], uv: [0, 0], s1: [-1, 0, 0], s2: [0, 0, -1] },
      { pos: [1, 0, 0], uv: [1, 0], s1: [1, 0, 0], s2: [0, 0, -1] },
      { pos: [1, 0, 1], uv: [1, 1], s1: [1, 0, 0], s2: [0, 0, 1] },
      { pos: [0, 0, 1], uv: [0, 1], s1: [-1, 0, 0], s2: [0, 0, 1] },
    ],
  },
  {
    dir: [1, 0, 0],
    faceType: 2,
    corners: [
      { pos: [1, 0, 1], uv: [0, 0], s1: [0, -1, 0], s2: [0, 0, 1] },
      { pos: [1, 0, 0], uv: [1, 0], s1: [0, -1, 0], s2: [0, 0, -1] },
      { pos: [1, 1, 0], uv: [1, 1], s1: [0, 1, 0], s2: [0, 0, -1] },
      { pos: [1, 1, 1], uv: [0, 1], s1: [0, 1, 0], s2: [0, 0, 1] },
    ],
  },
  {
    dir: [-1, 0, 0],
    faceType: 2,
    corners: [
      { pos: [0, 0, 0], uv: [0, 0], s1: [0, -1, 0], s2: [0, 0, -1] },
      { pos: [0, 0, 1], uv: [1, 0], s1: [0, -1, 0], s2: [0, 0, 1] },
      { pos: [0, 1, 1], uv: [1, 1], s1: [0, 1, 0], s2: [0, 0, 1] },
      { pos: [0, 1, 0], uv: [0, 1], s1: [0, 1, 0], s2: [0, 0, -1] },
    ],
  },
  {
    dir: [0, 0, 1],
    faceType: 2,
    corners: [
      { pos: [0, 0, 1], uv: [0, 0], s1: [-1, 0, 0], s2: [0, -1, 0] },
      { pos: [1, 0, 1], uv: [1, 0], s1: [1, 0, 0], s2: [0, -1, 0] },
      { pos: [1, 1, 1], uv: [1, 1], s1: [1, 0, 0], s2: [0, 1, 0] },
      { pos: [0, 1, 1], uv: [0, 1], s1: [-1, 0, 0], s2: [0, 1, 0] },
    ],
  },
  {
    dir: [0, 0, -1],
    faceType: 2,
    corners: [
      { pos: [1, 0, 0], uv: [0, 0], s1: [1, 0, 0], s2: [0, -1, 0] },
      { pos: [0, 0, 0], uv: [1, 0], s1: [-1, 0, 0], s2: [0, -1, 0] },
      { pos: [0, 1, 0], uv: [1, 1], s1: [-1, 0, 0], s2: [0, 1, 0] },
      { pos: [1, 1, 0], uv: [0, 1], s1: [1, 0, 0], s2: [0, 1, 0] },
    ],
  },
];

function computeVertexAo(s1: boolean, s2: boolean, corner: boolean): number {
  if (s1 && s2) return 0.42;
  const occ = (s1 ? 1 : 0) + (s2 ? 1 : 0) + (corner ? 1 : 0);
  if (occ === 0) return 1.0;
  if (occ === 1) return 0.78;
  return 0.58;
}

// Pre-allocated typed scratch buffers for ultra-fast 84x18x84 chunk meshing (zero JS array push GC!)
let scratchCapFaces = 65536;
let sPos = new Float32Array(scratchCapFaces * 12);
let sNorm = new Float32Array(scratchCapFaces * 12);
let sUv = new Float32Array(scratchCapFaces * 8);
let sAo = new Float32Array(scratchCapFaces * 4);
let sId = new Float32Array(scratchCapFaces * 4);
let sDir = new Float32Array(scratchCapFaces * 4);
let sMoist = new Float32Array(scratchCapFaces * 4);
let sIdx = new Uint32Array(scratchCapFaces * 6);

function ensureScratchCap(neededFaces: number): void {
  if (neededFaces <= scratchCapFaces) return;
  const nextCap = Math.max(neededFaces, scratchCapFaces * 2);
  const growF = (old: Float32Array, mul: number) => {
    const n = new Float32Array(nextCap * mul);
    n.set(old);
    return n;
  };
  sPos = growF(sPos, 12);
  sNorm = growF(sNorm, 12);
  sUv = growF(sUv, 8);
  sAo = growF(sAo, 4);
  sId = growF(sId, 4);
  sDir = growF(sDir, 4);
  sMoist = growF(sMoist, 4);
  const nIdx = new Uint32Array(nextCap * 6);
  nIdx.set(sIdx);
  sIdx = nIdx;
  scratchCapFaces = nextCap;
}

export function buildVoxelChunkMesh(world: SpacetimeVoxelWorld): VoxelMeshData {
  const { voxels, moisture } = world;
  let solidCount = 0;
  let faceCount = 0;
  let vBase = 0;
  let pOff = 0;
  let uOff = 0;
  let aOff = 0;
  let iOff = 0;

  for (let y = 0; y < VOXEL_Y; y++) {
    const yOff = y * VOXEL_Z;
    for (let z = 0; z < VOXEL_Z; z++) {
      const colRow = z * VOXEL_X;
      const vRow = (yOff + z) * VOXEL_X;
      for (let x = 0; x < VOXEL_X; x++) {
        const id = voxels[vRow + x];
        if (id === BLOCK_AIR) continue;
        solidCount++;
        const moist = moisture[colRow + x];

        for (let f = 0; f < 6; f++) {
          const face = VOXEL_FACES[f];
          const dx = face.dir[0];
          const dy = face.dir[1];
          const dz = face.dir[2];
          const nx = x + dx;
          const ny = y + dy;
          const nz = z + dz;

          if (
            nx >= 0 &&
            nx < VOXEL_X &&
            ny >= 0 &&
            ny < VOXEL_Y &&
            nz >= 0 &&
            nz < VOXEL_Z &&
            voxels[(ny * VOXEL_Z + nz) * VOXEL_X + nx] !== BLOCK_AIR
          ) {
            continue;
          }
          if (y === 0 && dy === -1) continue;

          if (faceCount + 1 >= scratchCapFaces) {
            ensureScratchCap(faceCount + 4096);
          }

          let ao0 = 1;
          let ao1 = 1;
          let ao2 = 1;
          let ao3 = 1;

          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            sPos[pOff] = x + corner.pos[0];
            sPos[pOff + 1] = y + corner.pos[1];
            sPos[pOff + 2] = z + corner.pos[2];
            sNorm[pOff] = dx;
            sNorm[pOff + 1] = dy;
            sNorm[pOff + 2] = dz;
            pOff += 3;

            sUv[uOff] = corner.uv[0];
            sUv[uOff + 1] = corner.uv[1];
            uOff += 2;

            const s1x = nx + corner.s1[0];
            const s1y = ny + corner.s1[1];
            const s1z = nz + corner.s1[2];
            const s2x = nx + corner.s2[0];
            const s2y = ny + corner.s2[1];
            const s2z = nz + corner.s2[2];
            const cx = nx + corner.s1[0] + corner.s2[0];
            const cy = ny + corner.s1[1] + corner.s2[1];
            const cz = nz + corner.s1[2] + corner.s2[2];

            const o1 =
              s1x >= 0 && s1x < VOXEL_X && s1y >= 0 && s1y < VOXEL_Y && s1z >= 0 && s1z < VOXEL_Z
                ? voxels[(s1y * VOXEL_Z + s1z) * VOXEL_X + s1x] !== BLOCK_AIR
                : false;
            const o2 =
              s2x >= 0 && s2x < VOXEL_X && s2y >= 0 && s2y < VOXEL_Y && s2z >= 0 && s2z < VOXEL_Z
                ? voxels[(s2y * VOXEL_Z + s2z) * VOXEL_X + s2x] !== BLOCK_AIR
                : false;
            const oc =
              cx >= 0 && cx < VOXEL_X && cy >= 0 && cy < VOXEL_Y && cz >= 0 && cz < VOXEL_Z
                ? voxels[(cy * VOXEL_Z + cz) * VOXEL_X + cx] !== BLOCK_AIR
                : false;

            const aoVal = computeVertexAo(o1, o2, oc);
            if (c === 0) ao0 = aoVal;
            else if (c === 1) ao1 = aoVal;
            else if (c === 2) ao2 = aoVal;
            else ao3 = aoVal;

            sAo[aOff] = aoVal;
            sId[aOff] = id;
            sDir[aOff] = face.faceType;
            sMoist[aOff] = moist;
            aOff++;
          }

          if (ao0 + ao2 > ao1 + ao3) {
            sIdx[iOff] = vBase;
            sIdx[iOff + 1] = vBase + 1;
            sIdx[iOff + 2] = vBase + 2;
            sIdx[iOff + 3] = vBase;
            sIdx[iOff + 4] = vBase + 2;
            sIdx[iOff + 5] = vBase + 3;
          } else {
            sIdx[iOff] = vBase + 1;
            sIdx[iOff + 1] = vBase + 2;
            sIdx[iOff + 2] = vBase + 3;
            sIdx[iOff + 3] = vBase + 1;
            sIdx[iOff + 4] = vBase + 3;
            sIdx[iOff + 5] = vBase;
          }
          iOff += 6;
          vBase += 4;
          faceCount++;
        }
      }
    }
  }

  return {
    positions: sPos.slice(0, pOff),
    normals: sNorm.slice(0, pOff),
    uvs: sUv.slice(0, uOff),
    ao: sAo.slice(0, aOff),
    blockIds: sId.slice(0, aOff),
    faceDirs: sDir.slice(0, aOff),
    moistureAttr: sMoist.slice(0, aOff),
    indices: sIdx.slice(0, iOff),
    faceCount,
    solidCount,
  };
}

export function computeVoxelMetrics(
  world: SpacetimeVoxelWorld,
  meshFaceCount?: number
): SpacetimeVoxelMetrics {
  let solidBlocks = 0;
  for (let i = 0; i < world.voxels.length; i++) {
    if (world.voxels[i] !== BLOCK_AIR) solidBlocks++;
  }

  const N = VOXEL_WATER_GRID;
  const totalCols = N * N;
  let dilSum = 0;
  let waterCells = 0;
  let tecEnergy = 0;
  let moistSum = 0;
  let greenCols = 0;
  let snowCols = 0;

  for (let z = 0; z < VOXEL_Z; z++) {
    for (let x = 0; x < VOXEL_X; x++) {
      const i = z * N + x;
      dilSum += world.dilationField[i];
      if (world.waterObstacle[i] === 0) waterCells++;
      tecEnergy += Math.abs(world.tectonicCurr[i]);
      moistSum += world.moisture[i];
      const topY = getTopTerrainY(world, x, z);
      const topB = world.voxels[voxelIndex(x, topY, z)];
      if (topB === BLOCK_GRASS || topB === BLOCK_MOSS_STONE || topB === BLOCK_MINERAL_SPRING) {
        greenCols++;
      } else if (topB === BLOCK_SNOW) {
        snowCols++;
      }
    }
  }

  const totalFacesPossible = Math.max(1, solidBlocks * 6);
  const exposedFaces = meshFaceCount ?? Math.round(solidBlocks * 0.45);
  const culledPct = clamp((1 - exposedFaces / totalFacesPossible) * 100, 0, 99.9);

  const centerWX = world.originX + Math.floor(VOXEL_X * 0.5);
  const centerWZ = world.originZ + Math.floor(VOXEL_Z * 0.5);
  let macroBiome: MacroBiomeName = sampleMacroBiome(centerWX, centerWZ).name;
  if (world.law === 'earth-sim') {
    macroBiome = 'Alpine Watershed';
  } else if (world.law === 'world-awakening') {
    macroBiome = greenCols / totalCols > 0.25 ? 'Emerald Riverlands' : 'Primordial Barren';
  }

  const { season, phase } = getSeasonFromYears(world.worldYears);

  return {
    tick: world.tick,
    epoch: world.epoch,
    worldYears: world.worldYears,
    explorerSeconds: world.explorerSeconds,
    season,
    seasonPhase: phase,
    solidBlocks,
    exposedFaces,
    culledPct,
    chronoCores: world.chronoCount,
    avgDilation: dilSum / totalCols,
    waterCoveragePct: (waterCells / totalCols) * 100,
    greenCoveragePct: (greenCols / totalCols) * 100,
    snowCoveragePct: (snowCols / totalCols) * 100,
    avgMoisturePct: (moistSum / totalCols) * 100,
    treeCount: world.treeCount,
    totalEroded: Math.round(world.totalEroded),
    totalDeposited: Math.round(world.totalDeposited),
    activeTectonicEnergy: tecEnergy / totalCols,
    blocksReshaped: world.blocksReshaped,
    worldX: centerWX,
    worldZ: centerWZ,
    distanceTraveled: Math.round(world.distanceTraveled),
    macroBiome,
    causalEditCount: world.causalEdits.size,
    discoveredCount: world.discoveredCompounds.size,
    totalCompounds: ELEMENT_REACTIONS.length,
    discoveredCompounds: Array.from(world.discoveredCompounds),
    reactionCount: world.reactionCount,
    lastReactionLabel: world.lastReactionLabel,
    explorerSubmersionPct: Math.round(world.explorer.submersionRatio * 100),
    walkingEntropyJK: world.explorer.walkingEntropyJK,
  };
}

export function exportVoxelBitfield(world: SpacetimeVoxelWorld): Uint8Array {
  const out = new Uint8Array(TOTAL_BITS);
  const N = VOXEL_WATER_GRID;
  for (let py = 0; py < GRID_SIZE; py++) {
    const vz = Math.min(VOXEL_Z - 1, Math.floor((py / GRID_SIZE) * VOXEL_Z));
    for (let px = 0; px < GRID_SIZE; px++) {
      const vx = Math.min(VOXEL_X - 1, Math.floor((px / GRID_SIZE) * VOXEL_X));
      const topY = getTopSolidY(world, vx, vz);
      const gi = vz * N + vx;
      let bit = 0;
      if (topY < VOXEL_WATER_LEVEL) {
        const w = world.waterCurr[gi];
        bit = Math.abs(w) > 0.08 || (px + py) % 7 === 0 ? 1 : 0;
      } else {
        const topId = getVoxel(world, vx, topY, vz);
        if (topId === BLOCK_CHRONO || topId === BLOCK_SNOW) {
          bit = 1;
        } else {
          bit = topY % 2 === 0 || px % 3 === 0 ? 1 : 0;
        }
      }
      out[py * GRID_SIZE + px] = bit;
    }
  }
  return out;
}
