import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_BITS, generateBitfield } from './bitfield';
import {
  compressBitfieldGeometric,
  computeBinaryEntropy,
  decodeGeometricBitstream,
  generateDynamicFormsField,
  generateStructuredGeometricField,
} from './compression';
import { GEOMETRIC_FORMS } from './shapes';

test('all 4 geometric compression methods (including Dynamic Forms) are 100% bit-exact lossless on 256x256 random noise', () => {
  const randomGrid = generateBitfield(202604);
  const entropy = computeBinaryEntropy(randomGrid);
  assert.ok(entropy > 0.995, `Expected ~1.0 entropy on fair noise, got ${entropy}`);

  for (const method of ['dynamic', 'dictionary', 'quadtree', 'hybrid'] as const) {
    const result = compressBitfieldGeometric(randomGrid, method, GEOMETRIC_FORMS);
    assert.equal(
      result.stats.losslessVerified,
      true,
      `Expected lossless verification for ${method}`
    );
    assert.equal(result.stats.bitErrors, 0);
    assert.deepEqual(result.reconstructed, randomGrid);

    const decoded = decodeGeometricBitstream(result.bytes, GEOMETRIC_FORMS);
    assert.deepEqual(decoded, randomGrid);

    // By Shannon's source coding theorem, uniform 50/50 noise naturally expands (>100%)
    assert.ok(
      result.stats.compressedBits >= TOTAL_BITS,
      `Expected uniform noise to not beat Shannon bound (${method}: ${result.stats.compressedBits})`
    );
  }
});

test('Dynamic Forms codec extracts Vortex, Movement, Incremental, Space-Jump, and Self-Similarity forms losslessly', () => {
  const dynamicGrid = generateDynamicFormsField(7777);
  const res = compressBitfieldGeometric(dynamicGrid, 'dynamic', GEOMETRIC_FORMS);

  assert.equal(res.stats.losslessVerified, true);
  assert.equal(res.stats.bitErrors, 0);
  assert.deepEqual(res.reconstructed, dynamicGrid);

  assert.ok(
    res.dynamicForms.vortexForms.length >= 3,
    `Expected >= 3 Vortex Spiral forms, got ${res.dynamicForms.vortexForms.length}`
  );
  assert.ok(
    res.dynamicForms.spaceJumpForms.length >= 4,
    `Expected >= 4 Space-Jump forms, got ${res.dynamicForms.spaceJumpForms.length}`
  );
  assert.ok(
    res.dynamicForms.incrementalForms.length >= 3,
    `Expected >= 3 Incremental forms, got ${res.dynamicForms.incrementalForms.length}`
  );
  assert.ok(
    res.dynamicForms.movementForms.length >= 5,
    `Expected >= 5 Movement forms, got ${res.dynamicForms.movementForms.length}`
  );
  assert.ok(
    res.dynamicForms.selfSimJumps.length >= 2,
    `Expected >= 2 Self-Similarity block jumps, got ${res.dynamicForms.selfSimJumps.length}`
  );
  assert.equal(res.stats.residualEncoding, 'hilbert-rle');
  assert.ok(
    res.stats.percentOfOriginal < 25,
    `Expected dynamic codec < 25% of raw on dynamic field, got ${res.stats.percentOfOriginal.toFixed(1)}%`
  );
});

test('geometric compression achieves strong lossless reduction on structured static geometric bitfields', () => {
  const structuredGrid = generateStructuredGeometricField(9001, GEOMETRIC_FORMS, 85, 0);
  const entropy = computeBinaryEntropy(structuredGrid);
  assert.ok(entropy < 0.25, `Expected low entropy on structured geometric field, got ${entropy}`);

  for (const method of ['dynamic', 'dictionary', 'quadtree', 'hybrid'] as const) {
    const result = compressBitfieldGeometric(structuredGrid, method, GEOMETRIC_FORMS);
    assert.equal(result.stats.losslessVerified, true);
    assert.equal(result.stats.bitErrors, 0);
    assert.deepEqual(result.reconstructed, structuredGrid);

    assert.ok(
      result.stats.percentOfOriginal < 40,
      `Expected strong compression (<40% of raw) for ${method}, got ${result.stats.percentOfOriginal.toFixed(1)}%`
    );
  }

  const hybrid = compressBitfieldGeometric(structuredGrid, 'hybrid', GEOMETRIC_FORMS);
  assert.ok(
    hybrid.stats.primitiveCount >= 70,
    `Expected hybrid to extract >= 70 geometric primitives, got ${hybrid.stats.primitiveCount}`
  );
  assert.ok(
    hybrid.stats.percentOfOriginal < 15,
    `Expected hybrid < 15% of raw on pure geometric field, got ${hybrid.stats.percentOfOriginal.toFixed(1)}%`
  );
});

test('all 4 codecs handle degenerate all-0 and all-1 bitfields losslessly', () => {
  const zeros = new Uint8Array(TOTAL_BITS);
  const ones = new Uint8Array(TOTAL_BITS).fill(1);

  for (const grid of [zeros, ones]) {
    for (const method of ['dynamic', 'dictionary', 'quadtree', 'hybrid'] as const) {
      const res = compressBitfieldGeometric(grid, method, GEOMETRIC_FORMS);
      assert.equal(res.stats.losslessVerified, true);
      assert.equal(res.stats.bitErrors, 0);
      assert.deepEqual(res.reconstructed, grid);
    }
  }
});
