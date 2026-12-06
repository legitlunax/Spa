import {
  WATER_FLOOR_Y,
  WATER_GRID,
  WATER_POOL_SIZE,
  injectWaterImpulse,
  seabedWorldY,
  type SpacetimeWaterState,
} from './spacetimeWater';
import {
  sampleOceanCurrentField3D,
  type SpacetimeWaterInteriorState,
} from './spacetimeWaterInterior';

export type FishSpecies = 'cobalt-chromis' | 'coral-anthias' | 'silver-jack';

export interface FishAgent {
  id: number;
  species: FishSpecies;
  speciesIndex: number; // 0 = cobalt, 1 = coral-gold, 2 = silver-aqua
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  preferredDepthFrac: number; // 0.18..0.82 natural pelagic stratum
  swimPhase: number;
  swimFreq: number;
  startleTimer: number;
  properTimeRate: number;
}

export interface SpacetimeWaterFishState {
  enabled: boolean;
  fishes: FishAgent[];
  avgSpeedMs: number;
  startledCount: number;
}

export const FISH_COUNT = 38;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function isObstacleAtWorld(water: SpacetimeWaterState, x: number, z: number): boolean {
  const n = WATER_GRID;
  const half = WATER_POOL_SIZE * 0.5;
  const u = clamp((x + half) / WATER_POOL_SIZE, 0.01, 0.99);
  const v = clamp((z + half) / WATER_POOL_SIZE, 0.01, 0.99);
  const gx = clamp(Math.round(u * (n - 1)), 1, n - 2);
  const gz = clamp(Math.round(v * (n - 1)), 1, n - 2);
  return water.obstacleMask[gz * n + gx] === 1;
}

export function createSpacetimeWaterFish(
  water: SpacetimeWaterState,
  enabled = true
): SpacetimeWaterFishState {
  const fishes: FishAgent[] = [];
  const half = WATER_POOL_SIZE * 0.38;
  const minY = WATER_FLOOR_Y + 0.22;
  const spanY = Math.max(0.45, water.waterLevel - minY - 0.18);

  // 3 natural schooling species with distinct strata & scales:
  // 0: 15 Cobalt Chromis (upper-mid reef school), 1: 12 Coral-Gold Anthias (mid warm accents), 2: 11 Silver Jacks (sleek larger swimmers)
  const speciesList: FishSpecies[] = ['cobalt-chromis', 'coral-anthias', 'silver-jack'];
  const schoolCenters: Array<[number, number, number]> = [
    [-1.6, 0.68, -1.2],
    [1.8, 0.50, 1.3],
    [0.2, 0.34, -2.0],
  ];

  for (let i = 0; i < FISH_COUNT; i++) {
    const speciesIndex = i < 15 ? 0 : i < 27 ? 1 : 2;
    const species = speciesList[speciesIndex];
    const [cx, depthBias, cz] = schoolCenters[speciesIndex];

    const h1 = ((i * 0.6180339887) % 1) * 2 - 1;
    const h2 = ((i * 0.3819660113 + 0.23) % 1) * 2 - 1;
    const h3 = ((i * 0.2718281828 + 0.11) % 1) * 2 - 1;

    let x = clamp(cx + h1 * 1.65, -half, half);
    let z = clamp(cz + h2 * 1.65, -half, half);
    if (isObstacleAtWorld(water, x, z)) {
      x = clamp(x + (x >= 0 ? 1.15 : -1.15), -half, half);
      z = clamp(z + (z >= 0 ? 1.15 : -1.15), -half, half);
    }

    const prefDepth = clamp(depthBias + h3 * 0.14, 0.18, 0.84);
    const y = minY + prefDepth * spanY;
    const heading = (speciesIndex * 2.1 + h1 * 0.45) % (Math.PI * 2);
    const baseSpd = speciesIndex === 2 ? 1.38 : speciesIndex === 0 ? 1.18 : 1.08;
    const scale =
      speciesIndex === 2
        ? 0.31 + ((i * 17) % 7) * 0.016
        : speciesIndex === 1
          ? 0.27 + ((i * 13) % 7) * 0.014
          : 0.24 + ((i * 11) % 7) * 0.013;

    fishes.push({
      id: i,
      species,
      speciesIndex,
      x,
      y,
      z,
      vx: Math.cos(heading) * baseSpd,
      vy: 0,
      vz: Math.sin(heading) * baseSpd,
      yaw: heading,
      pitch: 0,
      roll: 0,
      scale,
      preferredDepthFrac: prefDepth,
      swimPhase: (i * 1.31) % (Math.PI * 2),
      swimFreq: 7.5 + (i % 5) * 0.65,
      startleTimer: 0,
      properTimeRate: 0.88,
    });
  }

  return {
    enabled,
    fishes,
    avgSpeedMs: 1.15,
    startledCount: 0,
  };
}

/**
 * Advances all 38 3D marine fish using Reynolds 3D boid schooling coupled to the live
 * diffused 3D ocean currents, proper-time dilation τ, obstacle deflection, and startle scattering.
 */
export function stepSpacetimeWaterFish(
  fishState: SpacetimeWaterFishState,
  water: SpacetimeWaterState,
  interior: SpacetimeWaterInteriorState,
  dt = 1 / 60
): void {
  if (!fishState.enabled) return;

  const fishes = fishState.fishes;
  const count = fishes.length;
  const halfWall = WATER_POOL_SIZE * 0.5 - 0.55;
  const warp = interior.dimWarp;

  const walkerX = (water.walker.u - 0.5) * WATER_POOL_SIZE;
  const walkerZ = (water.walker.v - 0.5) * WATER_POOL_SIZE;
  const walkerY = water.walker.footY + 0.72;
  const walkerActive = water.walker.enabled && water.walker.submersionRatio > 0.12;

  let speedSum = 0;
  let startled = 0;

  for (let i = 0; i < count; i++) {
    const f = fishes[i];
    if (f.startleTimer > 0) {
      f.startleTimer = Math.max(0, f.startleTimer - dt);
    }

    // 1. Sample live diffused 3D ocean current & proper-time dilation at fish's 3D position
    const field = sampleOceanCurrentField3D(
      water,
      f.x,
      f.y,
      f.z,
      warp,
      interior.phaseXW,
      interior.phaseZW,
      interior.phaseYW
    );
    f.properTimeRate = field.dilation;
    const localDt = dt * (0.62 + 0.38 * field.dilation);

    // 2. 3D Boid Schooling Forces (Separation, Alignment, Cohesion)
    let sepX = 0;
    let sepY = 0;
    let sepZ = 0;
    let aliX = 0;
    let aliY = 0;
    let aliZ = 0;
    let cohX = 0;
    let cohY = 0;
    let cohZ = 0;
    let neighborCount = 0;

    for (let j = 0; j < count; j++) {
      if (i === j) continue;
      const o = fishes[j];
      const dx = o.x - f.x;
      const dy = o.y - f.y;
      const dz = o.z - f.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 3.6 || d2 < 1e-6) continue;

      const sameSpecies = o.speciesIndex === f.speciesIndex;
      const sepRad2 = sameSpecies ? 0.42 : 0.65;
      if (d2 < sepRad2) {
        const invD = 1 / Math.sqrt(d2);
        const push = (1 - Math.sqrt(d2 / sepRad2)) * 2.4;
        sepX -= dx * invD * push;
        sepY -= dy * invD * push;
        sepZ -= dz * invD * push;
      }

      if (sameSpecies) {
        aliX += o.vx;
        aliY += o.vy;
        aliZ += o.vz;
        cohX += o.x;
        cohY += o.y;
        cohZ += o.z;
        neighborCount++;
      }
    }

    let ax = sepX * 2.2;
    let ay = sepY * 2.0;
    let az = sepZ * 2.2;

    if (neighborCount > 0) {
      const invN = 1 / neighborCount;
      ax += (aliX * invN - f.vx) * 1.15 + (cohX * invN - f.x) * 0.72;
      ay += (aliY * invN - f.vy) * 1.05 + (cohY * invN - f.y) * 0.68;
      az += (aliZ * invN - f.vz) * 1.15 + (cohZ * invN - f.z) * 0.72;
    }

    // 3. Couple smoothly to the live 3D Ocean Current + gentle circular patrol orbit
    ax += field.vx * 0.78;
    ay += field.vy * 0.65;
    az += field.vz * 0.78;

    // Gentle pelagic schooling wander so fish gracefully tour the entire 3D water cuboid
    const wanderAng = water.simTime * (0.45 + f.speciesIndex * 0.14) + f.id * 0.37;
    ax += Math.cos(wanderAng) * 0.36;
    az += Math.sin(wanderAng) * 0.36;

    // 4. Preferred Depth Stratum & Strict Water Column Submersion Bounds
    const minY = Math.max(WATER_FLOOR_Y + 0.18, field.floorY + 0.16);
    const maxY = Math.max(minY + 0.18, field.waveSurfaceY - 0.16);
    const targetY = minY + f.preferredDepthFrac * (maxY - minY);
    ay += (targetY - f.y) * 1.35;

    // Soft glass cuboid wall avoidance (fish curve gracefully before reaching the walls)
    const wallMargin = halfWall - 0.55;
    if (f.x > wallMargin) ax -= (f.x - wallMargin) * 4.8;
    else if (f.x < -wallMargin) ax += (-wallMargin - f.x) * 4.8;
    if (f.z > wallMargin) az -= (f.z - wallMargin) * 4.8;
    else if (f.z < -wallMargin) az += (-wallMargin - f.z) * 4.8;

    // 5. Submerged Pillar Obstacle Avoidance (probe ahead along current velocity)
    const curSpd = Math.hypot(f.vx, f.vz) + 0.001;
    const probeX = f.x + (f.vx / curSpd) * 0.68;
    const probeZ = f.z + (f.vz / curSpd) * 0.68;
    if (isObstacleAtWorld(water, probeX, probeZ) || isObstacleAtWorld(water, f.x, f.z)) {
      // Bank tangentially away from obstacle center
      const turnDir = f.id % 2 === 0 ? 1 : -1;
      ax += (-f.vz / curSpd) * 5.2 * turnDir - (f.vx / curSpd) * 2.0;
      az += (f.vx / curSpd) * 5.2 * turnDir - (f.vz / curSpd) * 2.0;
    }

    // 6. Startle & Scatter Reaction to Diving Explorer & Splashing / Sinking Stones!
    if (walkerActive) {
      const dxW = f.x - walkerX;
      const dyW = f.y - walkerY;
      const dzW = f.z - walkerZ;
      const d2W = dxW * dxW + dyW * dyW + dzW * dzW;
      if (d2W < 2.25 && d2W > 1e-4) {
        const invD = 1 / Math.sqrt(d2W);
        const burst = (1.5 - Math.sqrt(d2W)) * 4.6;
        ax += dxW * invD * burst;
        ay += dyW * invD * burst * 0.55;
        az += dzW * invD * burst;
        if (d2W < 1.35) f.startleTimer = Math.max(f.startleTimer, 0.75);
      }
    }

    for (let rIdx = 0; rIdx < water.rocks.length; rIdx++) {
      const rock = water.rocks[rIdx];
      if (rock.phase === 'falling' || rock.phase === 'settled') continue;
      const dxR = f.x - rock.x;
      const dyR = f.y - rock.y;
      const dzR = f.z - rock.z;
      const d2R = dxR * dxR + dyR * dyR + dzR * dzR;
      const fearRad = rock.splashTimer > 0 ? 3.2 : 1.7;
      if (d2R < fearRad * fearRad && d2R > 1e-4) {
        const dist = Math.sqrt(d2R);
        const invD = 1 / dist;
        const burst = ((fearRad - dist) / fearRad) * (rock.splashTimer > 0 ? 9.5 : 4.2);
        ax += dxR * invD * burst;
        ay += dyR * invD * burst * 0.45;
        az += dzR * invD * burst;
        f.startleTimer = Math.max(f.startleTimer, rock.splashTimer > 0 ? 1.15 : 0.65);
      }
    }

    // 7. Integrate Velocity with Species Cruising Speed + Startle Sprint Envelope
    const prevYaw = f.yaw;
    f.vx += ax * localDt;
    f.vy += ay * localDt;
    f.vz += az * localDt;

    const isStartled = f.startleTimer > 0;
    if (isStartled) startled++;
    const baseMinSpd = f.speciesIndex === 2 ? 0.95 : 0.72;
    const baseMaxSpd = f.speciesIndex === 2 ? 1.85 : f.speciesIndex === 0 ? 1.55 : 1.42;
    const maxSpd = isStartled ? baseMaxSpd * 1.75 : baseMaxSpd;
    const minSpd = isStartled ? baseMinSpd * 1.5 : baseMinSpd;

    const spd = Math.hypot(f.vx, f.vy, f.vz);
    if (spd > maxSpd) {
      const s = maxSpd / spd;
      f.vx *= s;
      f.vy *= s;
      f.vz *= s;
    } else if (spd < minSpd && spd > 1e-4) {
      const s = minSpd / spd;
      f.vx *= s;
      f.vy *= s;
      f.vz *= s;
    }

    // Clamp vertical climb/dive slope so fish swim naturally level with gentle pitches
    f.vy = clamp(f.vy, -0.75, 0.75);

    const nextX = clamp(f.x + f.vx * localDt, -halfWall, halfWall);
    const nextZ = clamp(f.z + f.vz * localDt, -halfWall, halfWall);
    if (!isObstacleAtWorld(water, nextX, nextZ)) {
      f.x = nextX;
      f.z = nextZ;
    } else {
      f.vx = -f.vx * 0.6;
      f.vz = -f.vz * 0.6;
    }
    f.y = clamp(f.y + f.vy * localDt, minY, maxY);

    // 8. Smooth Kinematic Orientation (Yaw, Pitch, Turn Banking Roll) + Speed-Coupled Tail Beat
    const horizSpd = Math.hypot(f.vx, f.vz);
    const targetYaw = Math.atan2(f.vz, f.vx);
    let yawDelta = targetYaw - prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    f.yaw = prevYaw + clamp(yawDelta, -localDt * 6.5, localDt * 6.5);

    const targetPitch = clamp(Math.atan2(f.vy, Math.max(0.25, horizSpd)), -0.45, 0.45);
    f.pitch += (targetPitch - f.pitch) * Math.min(1, localDt * 7.0);

    const targetRoll = clamp(-yawDelta * 2.6, -0.52, 0.52);
    f.roll += (targetRoll - f.roll) * Math.min(1, localDt * 6.5);

    const finalSpd = Math.hypot(f.vx, f.vy, f.vz);
    f.swimFreq = (6.8 + finalSpd * 3.8) * (isStartled ? 1.45 : 1.0);
    f.swimPhase += localDt * f.swimFreq;
    speedSum += finalSpd;

    // Occasional gentle surface dimple ripple when a fast fish darts right below the surface
    if (f.y > field.waveSurfaceY - 0.26 && (water.tick + i) % 29 === 0) {
      const fu = clamp(f.x / WATER_POOL_SIZE + 0.5, 0.06, 0.94);
      const fv = clamp(f.z / WATER_POOL_SIZE + 0.5, 0.06, 0.94);
      injectWaterImpulse(water, fu, fv, 0.016, 0.055);
    }
  }

  fishState.avgSpeedMs = count > 0 ? (speedSum / count) * 0.65 : 0;
  fishState.startledCount = startled;
}
