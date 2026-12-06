import test from 'node:test';
import assert from 'node:assert/strict';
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
  EL_CA,
  EL_FE,
  EL_H,
  EL_N,
  EL_O,
  EL_S,
  EL_SI,
  PERIODIC_ELEMENTS,
  getBlockDensityGcm3,
  parseDnaSequence,
  writeBaselineColumnDna,
} from './elementDna';
import {
  VOXEL_WATER_LEVEL,
  VOXEL_X,
  VOXEL_Z,
  colIndex,
  createSpacetimeVoxelWorld,
  getTopTerrainY,
  getVoxel,
  inspectBlockDnaAt,
  seedDnaSequenceAt,
  seedElementAt,
  stepSpacetimeVoxelWorld,
  teleportSpacetimeChunk,
} from './spacetimeVoxel';

test('Periodic table uses 8 real known elements and 10 real stoichiometric reactions', () => {
  assert.equal(PERIODIC_ELEMENTS.length, ELEMENT_COUNT);
  assert.deepEqual(
    PERIODIC_ELEMENTS.map((e) => e.symbol),
    ['H', 'O', 'C', 'N', 'Si', 'Fe', 'Ca', 'S']
  );
  assert.deepEqual(
    PERIODIC_ELEMENTS.map((e) => e.atomicNumber),
    [1, 8, 6, 7, 14, 26, 20, 16]
  );
  assert.equal(ELEMENT_REACTIONS.length, 10);
});

test('parseDnaSequence parses both prefix sequences (2o1h, 2H1O) and standard formulas (Fe2O3, CaCO3)', () => {
  const water = parseDnaSequence('2H 1O');
  assert.equal(water.get(EL_H), 2);
  assert.equal(water.get(EL_O), 1);

  const userExample = parseDnaSequence('2o1h');
  assert.equal(userExample.get(EL_O), 2);
  assert.equal(userExample.get(EL_H), 1);

  const rust = parseDnaSequence('Fe2O3');
  assert.equal(rust.get(EL_FE), 2);
  assert.equal(rust.get(EL_O), 3);

  const marble = parseDnaSequence('1Ca·1C·3O');
  assert.equal(marble.get(EL_CA), 1);
  assert.equal(marble.get(EL_C), 1);
  assert.equal(marble.get(EL_O), 3);
});

test('Real physical densities distinguish floating organics from sinking minerals under normal physics', () => {
  assert.ok(getBlockDensityGcm3(6) < 1.0, 'Wood must be less dense than water (floats)');
  assert.ok(getBlockDensityGcm3(BLOCK_OLD_GROWTH_LEAVES) < 1.0, 'Cellulose canopy must float');
  assert.ok(getBlockDensityGcm3(BLOCK_QUARTZ) > 2.5, 'Quartz SiO2 must sink');
  assert.ok(getBlockDensityGcm3(BLOCK_PYRITE) > 4.5, 'Pyrite FeS2 must be heavy & sink');
  assert.ok(getBlockDensityGcm3(BLOCK_IRON_OXIDE) > 5.0, 'Hematite Fe2O3 must be heavy & sink');
});

test('Baseline Earth crust column DNA stays realistic and grounded before seeding', () => {
  const dna = new Float32Array(ELEMENT_COUNT);
  writeBaselineColumnDna(dna, 0, {
    elevation: 8,
    waterLevel: 5,
    moisture: 0.45,
    biomeName: 'Emerald Riverlands',
    isBarren: false,
  });
  assert.ok(dna[EL_SI] > 0.15 && dna[EL_SI] < 0.45);
  assert.ok(dna[EL_O] > 0.15 && dna[EL_O] < 0.45);
  assert.ok(dna[EL_N] > 0.05 && dna[EL_N] < 0.35);
});

test('Seeding stoichiometric sequences synthesizes Hematite (2Fe·3O), Pyrite (1Fe·2S), Marble (1Ca·1C·3O), Gypsum (1Ca·1S·4O) & Quartz (1Si·2O)', () => {
  const world = createSpacetimeVoxelWorld({ law: 'giant-atlas', roaming: false });

  // Hematite Fe2O3
  const rustRes = seedDnaSequenceAt(world, 28, 30, '2Fe·3O', 4);
  assert.equal(rustRes.reaction?.id, 'iron-oxide');
  assert.equal(getVoxel(world, 28, getTopTerrainY(world, 28, 30), 30), BLOCK_IRON_OXIDE);
  assert.equal(rustRes.reading.dnaSequence, '2Fe·3O');
  assert.equal(rustRes.reading.floatsInWater, false);

  // Pyrite FeS2 (Fool's Gold)
  const pyrRes = seedDnaSequenceAt(world, 42, 30, '1Fe·2S', 4);
  assert.equal(pyrRes.reaction?.id, 'pyrite-ore');
  assert.equal(getVoxel(world, 42, getTopTerrainY(world, 42, 30), 30), BLOCK_PYRITE);

  // Marble CaCO3
  const marbleRes = seedDnaSequenceAt(world, 56, 30, '1Ca·1C·3O', 4);
  assert.equal(marbleRes.reaction?.id, 'marble-stone');
  assert.equal(getVoxel(world, 56, getTopTerrainY(world, 56, 30), 30), BLOCK_MARBLE);

  // Gypsum CaSO4
  const gypRes = seedDnaSequenceAt(world, 28, 54, '1Ca·1S·4O', 4);
  assert.equal(gypRes.reaction?.id, 'gypsum-crystal');
  assert.equal(getVoxel(world, 28, getTopTerrainY(world, 28, 54), 54), BLOCK_GYPSUM);

  // Quartz SiO2
  const qRes = seedDnaSequenceAt(world, 44, 54, '1Si·2O', 4);
  assert.equal(qRes.reaction?.id, 'quartz-crystal');
  assert.equal(getVoxel(world, 44, getTopTerrainY(world, 44, 54), 54), BLOCK_QUARTZ);

  // Volcanic Brimstone 2S·1Si
  const sulfRes = seedDnaSequenceAt(world, 58, 54, '2S·1Si', 4);
  assert.equal(sulfRes.reaction?.id, 'sulfur-brimstone');
  assert.equal(getVoxel(world, 58, getTopTerrainY(world, 58, 54), 54), BLOCK_SULFUR_ASH);
});

test('Seeding 2H·1O·1Ca·1S synthesizes Mineral Aquifer Spring that hydrates barren terrain over years', () => {
  const world = createSpacetimeVoxelWorld({
    law: 'world-awakening',
    yearsPerSecond: 30,
    roaming: false,
  });

  const cx = 42;
  const cz = 42;
  const beforeMoist = world.moisture[colIndex(cx + 2, cz)];
  const springRes = seedDnaSequenceAt(world, cx, cz, '2H·1O·1Ca·1S', 5);
  assert.equal(springRes.reaction?.id, 'mineral-aquifer');
  assert.equal(getVoxel(world, cx, getTopTerrainY(world, cx, cz), cz), BLOCK_MINERAL_SPRING);

  for (let i = 0; i < 40; i++) {
    stepSpacetimeVoxelWorld(world, 1 / 30);
  }
  const afterMoist = world.moisture[colIndex(cx + 2, cz)];
  assert.ok(afterMoist > beforeMoist, `Expected Mineral Aquifer to hydrate neighbor: ${beforeMoist} -> ${afterMoist}`);
});

test('Seeding 1C·2H·1O·1N catalyzes Old-Growth Cellulose Forest canopies on dry land', () => {
  const world = createSpacetimeVoxelWorld({ law: 'earth-sim', roaming: false });

  let tx = 42;
  let tz = 42;
  outer: for (let z = 18; z < VOXEL_Z - 18; z++) {
    for (let x = 18; x < VOXEL_X - 18; x++) {
      const y = getTopTerrainY(world, x, z);
      if (y >= VOXEL_WATER_LEVEL + 1 && y <= 10) {
        tx = x;
        tz = z;
        break outer;
      }
    }
  }

  world.moisture[colIndex(tx, tz)] = 0.72;
  const treeRes = seedDnaSequenceAt(world, tx, tz, '1C·2H·1O·1N', 4);
  assert.equal(treeRes.reaction?.id, 'old-growth-forest');

  let hasOldGrowth = false;
  for (let i = 0; i < world.voxels.length; i++) {
    if (world.voxels[i] === BLOCK_OLD_GROWTH_LEAVES) {
      hasOldGrowth = true;
      break;
    }
  }
  assert.ok(hasOldGrowth, 'Expected 1C·2H·1O·1N synthesis to grow Old-Growth Cellulose canopies');
});

test('Giant ∞ persistent DNA memory restores seeded Pyrite (FeS₂) after teleporting away and returning', () => {
  const world = createSpacetimeVoxelWorld({ law: 'giant-atlas', roaming: false });
  const x = 42;
  const z = 42;

  seedElementAt(world, x, z, EL_FE, 0.7, 5);
  seedElementAt(world, x, z, EL_S, 0.7, 5);
  assert.equal(getVoxel(world, x, getTopTerrainY(world, x, z), z), BLOCK_PYRITE);

  teleportSpacetimeChunk(world, 320, -240);
  const farReading = inspectBlockDnaAt(world, x, z);
  assert.notEqual(farReading.dominantCompound?.id, 'pyrite-ore');

  teleportSpacetimeChunk(world, 0, 0);
  const backReading = inspectBlockDnaAt(world, x, z);
  assert.equal(backReading.dominantCompound?.id, 'pyrite-ore');
  assert.equal(getVoxel(world, x, getTopTerrainY(world, x, z), z), BLOCK_PYRITE);
});
