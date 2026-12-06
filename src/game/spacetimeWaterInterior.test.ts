import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_FLOOR_Y,
  WATER_POOL_SIZE,
  createSpacetimeWater,
  setWaterLevel,
  spawnFallingRock,
  stepSpacetimeWater,
} from './spacetimeWater';
import {
  RIBBON_COUNT,
  RIBBON_POINTS,
  TRACER_COUNT,
  createSpacetimeWaterInterior,
  resetInteriorForPattern,
  sampleOceanCurrentField3D,
  stepSpacetimeWaterInterior,
} from './spacetimeWaterInterior';

test('ocean water currents are never static even at zero flowDrive and exhibit Ekman depth shear', () => {
  const water = createSpacetimeWater({ pattern: 'minkowski-ripples', flowDrive: 0, waterLevel: 0.85 });
  const interior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 0.75 });

  for (let i = 0; i < 40; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(interior, water, 1 / 60);
  }

  assert.ok(
    interior.meanCurrentSpeedMs > 0.15,
    `Ocean currents must never be static even when flowDrive=0, got ${interior.meanCurrentSpeedMs}`
  );
  assert.ok(interior.properTime > 0.25, 'Interior proper time τ must advance monotonically');

  // Compare shallow surface current vs deep abyssal current at the same (x, z) column
  const shallow = sampleOceanCurrentField3D(
    water,
    1.8,
    water.waterLevel - 0.12,
    1.2,
    0.9,
    interior.phaseXW,
    interior.phaseZW,
    interior.phaseYW
  );
  const deep = sampleOceanCurrentField3D(
    water,
    1.8,
    WATER_FLOOR_Y + 0.18,
    1.2,
    0.9,
    interior.phaseXW,
    interior.phaseZW,
    interior.phaseYW
  );

  const shallowSpd = Math.hypot(shallow.vx, shallow.vz);
  const deepSpd = Math.hypot(deep.vx, deep.vz);
  assert.ok(shallowSpd > 0.1 && deepSpd > 0.05, 'Both shallow and deep ocean strata must be moving');

  // Ekman spiral + baroclinic shear should rotate/differentiate shallow vs deep current vectors
  const dotNorm =
    (shallow.vx * deep.vx + shallow.vz * deep.vz) / Math.max(1e-5, shallowSpd * deepSpd);
  assert.ok(
    dotNorm < 0.995 || Math.abs(shallowSpd - deepSpd) > 0.05,
    `Expected stratified Ekman shear between shallow and deep layers, dot=${dotNorm.toFixed(3)}`
  );
});

test('44 diffused 3D ocean current stream-ribbons stay submerged, bend continuously, and respond to depth & 4D coupling', () => {
  const water = createSpacetimeWater({ pattern: 'phase-vortex', waterLevel: 0.8, gravityLensing: 0.75 });
  const calmInterior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 0.05 });
  const warpedInterior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 1.25 });

  assert.equal(warpedInterior.ribbons.length, RIBBON_COUNT);
  assert.equal(warpedInterior.ribbonSegmentCount, RIBBON_COUNT * (RIBBON_POINTS - 1));

  spawnFallingRock(water, 0.5, 0.5, 0.25, 'stone');
  for (let i = 0; i < 45; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(calmInterior, water, 1 / 60);
    stepSpacetimeWaterInterior(warpedInterior, water, 1 / 60);
  }

  assert.ok(
    warpedInterior.meanProperTimeRate < calmInterior.meanProperTimeRate,
    'Higher 4D current coupling must deepen diffused proper-time dilation'
  );
  assert.ok(
    warpedInterior.ekmanTwistDeg > calmInterior.ekmanTwistDeg,
    'Higher 4D current coupling must amplify Ekman spiral twist angle'
  );

  // Every ribbon vertex must remain submerged inside the 3D water cuboid
  const half = WATER_POOL_SIZE * 0.5;
  let flowingRibbons = 0;
  for (let i = 0; i < RIBBON_COUNT; i++) {
    const r = warpedInterior.ribbons[i];
    const span = Math.hypot(
      r.pointsX[0] - r.pointsX[RIBBON_POINTS - 1],
      r.pointsY[0] - r.pointsY[RIBBON_POINTS - 1],
      r.pointsZ[0] - r.pointsZ[RIBBON_POINTS - 1]
    );
    if (span > 0.08) flowingRibbons++;
    for (let p = 0; p < RIBBON_POINTS; p++) {
      assert.ok(
        Math.abs(r.pointsX[p]) <= half && Math.abs(r.pointsZ[p]) <= half,
        `Ribbon ${i} point ${p} must remain inside X/Z walls`
      );
      assert.ok(
        r.pointsY[p] >= WATER_FLOOR_Y && r.pointsY[p] <= water.waterLevel + 0.35,
        `Ribbon ${i} point ${p} (y=${r.pointsY[p].toFixed(2)}) must remain submerged`
      );
    }
  }
  assert.ok(
    flowingRibbons > RIBBON_COUNT * 0.7,
    `Expected flowing stretched ocean current ribbons, got ${flowingRibbons}/${RIBBON_COUNT}`
  );

  // Raising water depth must allow currents to expand vertically upward
  setWaterLevel(water, 1.55);
  for (let i = 0; i < 12; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(warpedInterior, water, 1 / 60);
  }
  let maxRibbonY = -999;
  for (let i = 1; i < warpedInterior.ribbonPositions.length; i += 3) {
    if (warpedInterior.ribbonPositions[i] > maxRibbonY) {
      maxRibbonY = warpedInterior.ribbonPositions[i];
    }
  }
  assert.ok(maxRibbonY > 0.7, `Raised cuboid should allow currents higher in water column, got ${maxRibbonY}`);
});

test('240 suspended 3D drift motes advect in 3D and walker wake drifts downstream', () => {
  const water = createSpacetimeWater({ pattern: 'trabecular-channel', waterLevel: 0.7, flowDrive: 1.0 });
  const interior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 0.9 });
  assert.equal(interior.tracers.length, TRACER_COUNT);

  const startSnapshot = interior.tracers.map((t) => ({ x: t.x, y: t.y, z: t.z }));
  for (let i = 0; i < 60; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(interior, water, 1 / 60);
  }

  let movedHorizontal = 0;
  let movedVertical = 0;
  for (let i = 0; i < TRACER_COUNT; i++) {
    const tr = interior.tracers[i];
    const st = startSnapshot[i];
    if (Math.hypot(tr.x - st.x, tr.z - st.z) > 0.05) movedHorizontal++;
    if (Math.abs(tr.y - st.y) > 0.005) movedVertical++;
    assert.ok(
      tr.y >= WATER_FLOOR_Y && tr.y <= water.waterLevel + 0.35,
      `Mote ${i} must stay submerged inside cuboid, got y=${tr.y}`
    );
  }

  assert.ok(movedHorizontal > TRACER_COUNT * 0.8, `Expected majority of drift motes to move horizontally, got ${movedHorizontal}`);
  assert.ok(movedVertical > TRACER_COUNT * 0.4, `Expected continuous 3D upwelling/downwelling motion, got ${movedVertical}`);
  assert.ok(interior.worldlineCount >= 10, `Expected underwater walker wake samples, got ${interior.worldlineCount}`);

  water.pattern = 'ricci-harmonics';
  resetInteriorForPattern(interior, water);
  assert.equal(interior.worldlineCount, 0);
});
