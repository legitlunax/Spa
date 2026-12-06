import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_BITS } from './bitfield';
import {
  BLOCK_AIR,
  BLOCK_CHRONO,
  BLOCK_GRASS,
  BLOCK_LEAVES,
  BLOCK_STONE,
  BLOCK_WOOD,
  VOXEL_X,
  VOXEL_Y,
  VOXEL_Z,
  buildVoxelChunkMesh,
  colIndex,
  computeVoxelMetrics,
  createSpacetimeVoxelWorld,
  exportVoxelBitfield,
  getTopTerrainY,
  getVoxel,
  mineVoxelAt,
  placeVoxelAt,
  sampleMacroBiome,
  stepSpacetimeVoxelWorld,
  streamChunkBy,
  teleportSpacetimeChunk,
  triggerMonsoonRain,
  triggerTectonicPulse,
  type SpacetimeWorldLaw,
} from './spacetimeVoxel';

test('9x larger 84x18x84 Earth Sim builds culled AO mesh with moisture attributes and real watershed erosion', () => {
  assert.equal(VOXEL_X * VOXEL_Z, 84 * 84, 'footprint is exact 9x of 28x28');
  const world = createSpacetimeVoxelWorld({ law: 'earth-sim', yearsPerSecond: 24, evolving: true });
  const mesh = buildVoxelChunkMesh(world);

  assert.ok(mesh.solidCount > 20000, `expected >20k solid blocks in 84x84 world, got ${mesh.solidCount}`);
  assert.ok(mesh.faceCount > 8000, `expected rich exposed terrain faces, got ${mesh.faceCount}`);
  assert.equal(mesh.moistureAttr.length, mesh.ao.length, 'moisture attribute matches vertex count');

  const startMetrics = computeVoxelMetrics(world, mesh.faceCount);
  assert.ok(startMetrics.culledPct > 70, `expected heavy internal face culling, got ${startMetrics.culledPct}`);
  assert.ok(startMetrics.waterCoveragePct > 5, 'should have river bay / lagoon water');

  // Step 40 frames (~32 simulated years while explorer only experiences ~1.3s)
  for (let i = 0; i < 40; i++) {
    stepSpacetimeVoxelWorld(world, 1 / 30);
  }
  const after = computeVoxelMetrics(world);
  assert.ok(after.worldYears > 25, `expected >25 environmental years elapsed, got ${after.worldYears}`);
  assert.ok(after.explorerSeconds < 2.0, 'explorer proper time remains in seconds');
  assert.ok(after.totalEroded > 0, 'hydraulic erosion & thermal weathering actively transport material');
  assert.ok(after.totalDeposited > 0, 'sediment deposits into valleys/deltas');
});

test('Barren-to-Life world awakening greens barren rock and sprouts living forests over decades', () => {
  const world = createSpacetimeVoxelWorld({ law: 'world-awakening', yearsPerSecond: 40, evolving: true });
  const initial = computeVoxelMetrics(world);
  assert.equal(initial.treeCount, 0, 'primordial barren world starts with 0 trees');
  assert.ok(initial.greenCoveragePct < 5, `expected barren start, got ${initial.greenCoveragePct}% green`);

  // Trigger two monsoon rainstorms and advance ~120 environmental years
  triggerMonsoonRain(world, 34, 42, 1.4);
  triggerMonsoonRain(world, 52, 46, 1.4);
  for (let i = 0; i < 96; i++) {
    stepSpacetimeVoxelWorld(world, 1 / 30);
  }

  const awakened = computeVoxelMetrics(world);
  assert.ok(awakened.worldYears > 100, `expected >100 years elapsed, got ${awakened.worldYears}`);
  assert.ok(
    awakened.greenCoveragePct > initial.greenCoveragePct + 15,
    `expected barren terrain to awaken with grass/moss (was ${initial.greenCoveragePct}%, now ${awakened.greenCoveragePct}%)`
  );
  assert.ok(awakened.treeCount > 0, `expected natural saplings/trees to sprout, got ${awakened.treeCount}`);
});

test('Chrono-Core and explorer presence bubble slow local environmental aging compared to distant terrain', () => {
  const world = createSpacetimeVoxelWorld({
    law: 'earth-sim',
    yearsPerSecond: 20,
    gravityWarp: 0.9,
    evolving: true,
  });

  const cx = 24;
  const cz = 24;
  const topY = getTopTerrainY(world, cx, cz);
  const placed = placeVoxelAt(world, cx, topY + 1, cz, BLOCK_CHRONO);
  assert.equal(placed, true);

  for (let i = 0; i < 30; i++) {
    stepSpacetimeVoxelWorld(world, 1 / 30);
  }

  const nearCoreYears = world.properTime[colIndex(cx, cz)];
  const farCornerYears = world.properTime[colIndex(VOXEL_X - 4, 4)];
  assert.ok(
    nearCoreYears < farCornerYears * 0.72,
    `expected Chrono Core column (${nearCoreYears.toFixed(1)}y) to age much slower than distant terrain (${farCornerYears.toFixed(1)}y)`
  );
  assert.equal(getVoxel(world, cx, topY + 1, cz), BLOCK_CHRONO);
});

test('single 84x84 chunk streams Giant World across macro-biomes and retains O(edits) causal persistence', () => {
  const world = createSpacetimeVoxelWorld({ law: 'giant-atlas', evolving: true, roaming: true });
  const initialBufferRef = world.voxels;

  const px = 42;
  const pz = 42;
  const py = getTopTerrainY(world, px, pz) + 1;
  assert.equal(placeVoxelAt(world, px, py, pz, BLOCK_CHRONO), true);
  assert.equal(world.causalEdits.size, 1);

  const visited = new Set<string>();
  visited.add(sampleMacroBiome(42, 42).name);
  for (let i = 1; i <= 10; i++) {
    teleportSpacetimeChunk(world, i * 95, -i * 75);
    visited.add(sampleMacroBiome(world.originX + 42, world.originZ + 42).name);
  }
  assert.ok(visited.size >= 3, `expected >= 3 distinct macro-biomes across Giant World, got ${visited.size}`);
  assert.equal(world.voxels, initialBufferRef, 'exact same single-chunk buffer reused in O(1) memory');

  teleportSpacetimeChunk(world, 0, 0);
  assert.equal(getVoxel(world, px, py, pz), BLOCK_CHRONO, 'placed Chrono Core persists after returning Home');

  // Verify all 5 laws instantiate and step cleanly with zero orphaned leaves
  const laws: SpacetimeWorldLaw[] = ['earth-sim', 'world-awakening', 'giant-atlas', 'causal-tectonics', 'phase-vortex'];
  for (const law of laws) {
    const w = createSpacetimeVoxelWorld({ law, yearsPerSecond: 18, evolving: true });
    for (let i = 0; i < 8; i++) stepSpacetimeVoxelWorld(w, 1 / 30);
    // Verify no floating leaves
    for (let y = 1; y < VOXEL_Y; y++) {
      for (let z = 0; z < VOXEL_Z; z++) {
        for (let x = 0; x < VOXEL_X; x++) {
          if (getVoxel(w, x, y, z) !== BLOCK_LEAVES) continue;
          let foundTrunk = false;
          for (let dy = -2; dy <= 1 && !foundTrunk; dy++) {
            for (let dz = -2; dz <= 2 && !foundTrunk; dz++) {
              for (let dx = -2; dx <= 2; dx++) {
                if (Math.abs(dx) + Math.abs(dz) > 3) continue;
                if (getVoxel(w, x + dx, y + dy, z + dz) === BLOCK_WOOD) {
                  foundTrunk = true;
                  break;
                }
              }
            }
          }
          assert.equal(foundTrunk, true, `floating leaf detected in ${law} at (${x},${y},${z})`);
        }
      }
    }
  }
});

test('mining, chunk streaming, tectonic pulse, and 256x256 1-bit export work cleanly', () => {
  const world = createSpacetimeVoxelWorld({ law: 'earth-sim', evolving: false });
  const tx = 40;
  const tz = 40;
  const topY = getTopTerrainY(world, tx, tz);
  assert.equal(mineVoxelAt(world, tx, topY, tz), true);
  assert.equal(getVoxel(world, tx, topY, tz), BLOCK_AIR);
  assert.equal(placeVoxelAt(world, tx, topY, tz, BLOCK_STONE), true);
  assert.equal(getVoxel(world, tx, topY, tz), BLOCK_STONE);

  streamChunkBy(world, 3, -2);
  assert.equal(world.originX, 3);
  assert.equal(world.originZ, -2);

  triggerTectonicPulse(world, 42, 42, 1.0);
  stepSpacetimeVoxelWorld(world, 1 / 30);

  const bits = exportVoxelBitfield(world);
  assert.equal(bits.length, TOTAL_BITS);
  let ones = 0;
  for (let i = 0; i < bits.length; i++) {
    assert.ok(bits[i] === 0 || bits[i] === 1);
    ones += bits[i];
  }
  assert.ok(ones > 1000 && ones < TOTAL_BITS - 1000);
  assert.ok(BLOCK_GRASS === 1);
});
