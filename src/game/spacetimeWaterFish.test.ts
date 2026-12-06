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
import { createSpacetimeWaterInterior, stepSpacetimeWaterInterior } from './spacetimeWaterInterior';
import {
  FISH_COUNT,
  createSpacetimeWaterFish,
  stepSpacetimeWaterFish,
} from './spacetimeWaterFish';

test('38 schooling fish spawn across 3 species, swim continuously, and stay strictly submerged inside the 3D water cuboid', () => {
  const water = createSpacetimeWater({ pattern: 'minkowski-ripples', waterLevel: 0.75 });
  const interior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 0.85 });
  const fishState = createSpacetimeWaterFish(water, true);

  assert.equal(fishState.fishes.length, FISH_COUNT);
  const speciesSet = new Set(fishState.fishes.map((f) => f.species));
  assert.equal(speciesSet.size, 3, 'Expected 3 distinct schooling fish species');

  const startPositions = fishState.fishes.map((f) => ({ x: f.x, y: f.y, z: f.z }));

  for (let i = 0; i < 90; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(interior, water, 1 / 60);
    stepSpacetimeWaterFish(fishState, water, interior, 1 / 60);
  }

  const half = WATER_POOL_SIZE * 0.5;
  let movedCount = 0;
  for (let i = 0; i < FISH_COUNT; i++) {
    const f = fishState.fishes[i];
    const st = startPositions[i];
    if (Math.hypot(f.x - st.x, f.y - st.y, f.z - st.z) > 0.25) movedCount++;
    assert.ok(Math.abs(f.x) < half && Math.abs(f.z) < half, `Fish ${i} must stay inside X/Z walls`);
    assert.ok(
      f.y >= WATER_FLOOR_Y && f.y <= water.waterLevel + 0.3,
      `Fish ${i} (y=${f.y.toFixed(2)}) must stay submerged inside cuboid`
    );
    assert.ok(f.swimPhase > 1.0, `Fish ${i} tail swimPhase must advance continuously`);
  }

  assert.ok(movedCount > FISH_COUNT * 0.85, `Expected schooling fish to swim actively, got ${movedCount}/${FISH_COUNT}`);
  assert.ok(fishState.avgSpeedMs > 0.35, `Expected realistic cruising speed, got ${fishState.avgSpeedMs}`);
});

test('fish adapt vertically to water depth changes and startle/dart away from splashing stones', () => {
  const water = createSpacetimeWater({ pattern: 'phase-vortex', waterLevel: 0.85 });
  const interior = createSpacetimeWaterInterior(water, { mode: 'full', dimWarp: 0.9 });
  const fishState = createSpacetimeWaterFish(water, true);

  // Drop a stone directly above the first fish's school so splash triggers startle scatter
  const targetFish = fishState.fishes[0];
  const rockU = Math.min(0.85, Math.max(0.15, targetFish.x / WATER_POOL_SIZE + 0.5));
  const rockV = Math.min(0.85, Math.max(0.15, targetFish.z / WATER_POOL_SIZE + 0.5));
  spawnFallingRock(water, rockU, rockV, 0.26, 'stone');

  let maxStartled = 0;
  for (let i = 0; i < 80; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(interior, water, 1 / 60);
    stepSpacetimeWaterFish(fishState, water, interior, 1 / 60);
    if (fishState.startledCount > maxStartled) maxStartled = fishState.startledCount;
  }

  assert.ok(maxStartled >= 1, `Expected splashing stone to startle nearby fish, got maxStartled=${maxStartled}`);

  // Raise water level and verify fish swim up into the expanded upper pelagic zone
  setWaterLevel(water, 1.55);
  for (let i = 0; i < 75; i++) {
    stepSpacetimeWater(water, 1 / 60);
    stepSpacetimeWaterInterior(interior, water, 1 / 60);
    stepSpacetimeWaterFish(fishState, water, interior, 1 / 60);
  }
  const highestFishY = Math.max(...fishState.fishes.map((f) => f.y));
  assert.ok(highestFishY > 0.75, `Fish should rise into raised cuboid depth, got highestY=${highestFishY.toFixed(2)}`);
});
