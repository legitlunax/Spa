import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_BITS } from './bitfield';
import {
  WATER_CELLS,
  WATER_FLOOR_Y,
  computeWaterMetrics,
  createSpacetimeWater,
  exportWaterBitfield,
  injectWaterImpulse,
  spawnFallingRock,
  stampWaterWake,
  stepSpacetimeWater,
  updateWaterGravityLensing,
  type WaterPatternKind,
} from './spacetimeWater';

test('all 4 spacetime water patterns evolve stably with live waves, flow velocity, and caustics', () => {
  const patterns: WaterPatternKind[] = [
    'minkowski-ripples',
    'phase-vortex',
    'trabecular-channel',
    'ricci-harmonics',
  ];

  for (const pattern of patterns) {
    const state = createSpacetimeWater({ pattern, waveSpeedC: 1.0, gravityLensing: 0.7 });
    for (let i = 0; i < 60; i++) {
      stepSpacetimeWater(state);
    }

    const metrics = computeWaterMetrics(state);
    assert.equal(metrics.tick, 60);
    assert.ok(Number.isFinite(metrics.avgWaveAmp), `${pattern}: avgWaveAmp must be finite`);
    assert.ok(metrics.peakWaveAmp > 0.04 && metrics.peakWaveAmp <= 1.4, `${pattern}: peakWaveAmp=${metrics.peakWaveAmp}`);
    assert.ok(metrics.avgFlowSpeed > 0.005, `${pattern}: expected non-zero spacetime flow velocity`);
    assert.ok(metrics.causticEnergy > 0.5, `${pattern}: expected active caustic convergence`);
    assert.ok(metrics.avgDilation < 0.995, `${pattern}: expected gravitational lensing dilation < 1`);
  }
});

test('stampWaterWake draws a continuous directed wake with momentum and foam across the 3D water surface', () => {
  const state = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0 });
  state.walker.enabled = false;
  // Settle completely flat first
  state.height.fill(0);
  state.heightPrev.fill(0);
  state.foam.fill(0);
  state.velX.fill(0);
  state.velZ.fill(0);

  const affected = stampWaterWake(state, 0.25, 0.5, 0.75, 0.5, 0.85);
  assert.ok(affected > 40, `Expected wake stroke to affect > 40 cells, got ${affected}`);

  for (let i = 0; i < 12; i++) {
    stepSpacetimeWater(state);
  }
  const metrics = computeWaterMetrics(state);
  assert.ok(metrics.peakWaveAmp > 0.05, 'Wake stroke must propagate live waves');
  assert.ok(metrics.avgFlowSpeed > 0.002, 'Wake stroke must impart directed horizontal velocity');
  assert.ok(metrics.foamCoveragePct > 0.1, 'Wake stroke must generate surface foam');
});

test('gravity lensing modulates local spacetime dilation and 1-bit bitfield projection stays strictly binary', () => {
  const state = createSpacetimeWater({ pattern: 'ricci-harmonics', gravityLensing: 0.0 });
  const m0 = computeWaterMetrics(state);
  assert.ok(Math.abs(m0.avgDilation - 1.0) < 0.01, 'Zero gravity lensing should yield uniform clock rate 1.0');

  updateWaterGravityLensing(state, 0.9);
  const m1 = computeWaterMetrics(state);
  assert.ok(m1.avgDilation < 0.92, `High gravity lensing should slow local wave clock rate, got ${m1.avgDilation}`);

  injectWaterImpulse(state, 0.5, 0.35, 0.05, 0.9);
  for (let i = 0; i < 20; i++) stepSpacetimeWater(state);

  assert.equal(state.rgbaBuffer.length, WATER_CELLS * 4);

  const bits = exportWaterBitfield(state);
  assert.equal(bits.length, TOTAL_BITS);
  let ones = 0;
  for (let i = 0; i < bits.length; i++) {
    assert.ok(bits[i] === 0 || bits[i] === 1, 'Projected bitfield must be strictly binary 0/1');
    ones += bits[i];
  }
  assert.ok(ones > 1000 && ones < TOTAL_BITS - 1000, `Expected rich wave pattern bitfield, got ${ones} ones`);
});

test('wading walker moves through water, avoids solid pillars, and leaves real Kelvin wake & footstep ripples', () => {
  const state = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0 });
  state.height.fill(0);
  state.heightPrev.fill(0);
  state.foam.fill(0);
  state.velX.fill(0);
  state.velZ.fill(0);

  const startU = state.walker.u;
  const startV = state.walker.v;
  for (let i = 0; i < 60; i++) {
    stepSpacetimeWater(state, 1 / 60);
  }

  const distMoved = Math.hypot(state.walker.u - startU, state.walker.v - startV);
  assert.ok(distMoved > 0.05, `Walker should advance smoothly through water, moved ${distMoved}`);

  const cellIdx =
    Math.round(state.walker.v * (state.size - 1)) * state.size +
    Math.round(state.walker.u * (state.size - 1));
  assert.equal(state.obstacleMask[cellIdx], 0, 'Walker must avoid emergent solid stone monoliths');

  const metrics = computeWaterMetrics(state);
  assert.ok(metrics.peakWaveAmp > 0.05, 'Wading walker must generate live wakes and footstep ripples');
  assert.ok(metrics.avgFlowSpeed > 0.001, 'Wading walker must impart trailing momentum to the fluid');
});

test('falling rock accelerates under gravity, triggers crown splash & droplets on impact, and settles on pool floor', () => {
  const state = createSpacetimeWater({ pattern: 'phase-vortex', flowDrive: 0 });
  state.walker.enabled = false;
  state.height.fill(0);
  state.heightPrev.fill(0);
  state.foam.fill(0);

  const rock = spawnFallingRock(state, 0.5, 0.5, 0.26, 'stone');
  assert.equal(rock.phase, 'falling');
  assert.ok(rock.y > state.waterLevel + 1.5, 'Rock must start well above the water cuboid surface');

  let sawSplashImpact = false;
  let maxActiveDroplets = 0;
  for (let i = 0; i < 240; i++) {
    stepSpacetimeWater(state, 1 / 60);
    const currentPhase = state.rocks[0].phase;
    if (currentPhase === 'sinking') sawSplashImpact = true;
    const activeDrops = state.droplets.filter((d) => d.active).length;
    if (activeDrops > maxActiveDroplets) maxActiveDroplets = activeDrops;
  }

  assert.ok(sawSplashImpact, 'Falling rock must impact water and transition through sinking phase');
  assert.ok(maxActiveDroplets >= 10, `Rock splash must launch crown droplets, saw max ${maxActiveDroplets}`);
  assert.equal(state.rocks[0].phase, 'settled', 'Rock must settle smoothly onto the submerged stone floor');
  assert.ok(
    rock.y > WATER_FLOOR_Y && rock.y < WATER_FLOOR_Y + 0.8,
    `Settled rock must rest flush on seabed floor, got y=${rock.y}`
  );

  const metrics = computeWaterMetrics(state);
  assert.equal(metrics.rockCount, 1);
  assert.ok(metrics.peakWaveAmp > 0.04, 'Rock splash waves must radiate across the water');
  assert.ok(metrics.avgTurbidityPct > 0.01, 'Sinking stone hitting floor must stir seabed silt turbidity');
});

test('Archimedes buoyancy: wood block (ρ=0.62) floats near water surface while stone (ρ=2.65) sinks', () => {
  const state = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0.2, waterLevel: 0.65 });
  state.walker.enabled = false;

  const wood = spawnFallingRock(state, 0.5, 0.5, 0.24, 'wood');
  const stone = spawnFallingRock(state, 0.35, 0.65, 0.24, 'stone');

  for (let i = 0; i < 260; i++) {
    stepSpacetimeWater(state, 1 / 60);
  }

  assert.equal(wood.phase, 'floating', 'Wood block must remain in buoyant floating phase');
  assert.equal(stone.phase, 'settled', 'Dense stone must sink and settle on seabed');
  assert.ok(
    wood.y > stone.y + 1.0,
    `Floating wood (y=${wood.y.toFixed(2)}) must float well above settled stone (y=${stone.y.toFixed(2)})`
  );
  assert.ok(
    wood.submersionRatio > 0.35 && wood.submersionRatio < 0.88,
    `Floating wood should settle partially submerged (~62%), got ${wood.submersionRatio.toFixed(2)}`
  );
});

test('real submergibility, hydrodynamic drag, diving bubbles, turbidity plumes, and walking entropy', () => {
  const shallow = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0, waterLevel: -0.95 });
  const deep = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0, waterLevel: 1.05 });

  for (let i = 0; i < 60; i++) {
    stepSpacetimeWater(shallow, 1 / 60);
    stepSpacetimeWater(deep, 1 / 60);
  }

  assert.ok(
    deep.walker.submersionRatio > shallow.walker.submersionRatio + 0.2,
    `Deeper water must submerge walker more: deep=${deep.walker.submersionRatio} vs shallow=${shallow.walker.submersionRatio}`
  );
  assert.ok(
    deep.walker.dragFactor < shallow.walker.dragFactor,
    `Deeper water must apply stronger quadratic drag: deep=${deep.walker.dragFactor} vs shallow=${shallow.walker.dragFactor}`
  );
  assert.ok(
    deep.walker.buoyancyForceN > shallow.walker.buoyancyForceN,
    'Deeper submersion must increase Archimedes buoyancy force'
  );

  // Trigger diving to fully submerge walker & verify rising air bubbles + walking entropy accumulation
  deep.walker.diving = true;
  let sawBubbles = false;
  for (let i = 0; i < 90; i++) {
    stepSpacetimeWater(deep, 1 / 60);
    if (deep.droplets.some((d) => d.active && d.kind === 'bubble')) sawBubbles = true;
  }

  const m = computeWaterMetrics(deep);
  assert.equal(deep.walker.posture, 'submerged', 'Diving walker in deep water must enter submerged posture');
  assert.ok(m.walkerSubmersionPct >= 90, `Expected near-full submersion when diving, got ${m.walkerSubmersionPct}%`);
  assert.ok(sawBubbles, 'Submerged diver must emit rising underwater air bubbles');
  assert.ok(m.walkingEntropyJK > 0.05, `Expected positive cumulative walking entropy ΔS, got ${m.walkingEntropyJK}`);
  assert.ok(m.avgTurbulence > 0.0005, 'Walker wake must populate turbulent entropy field');
});

