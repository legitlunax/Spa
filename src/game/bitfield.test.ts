import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRID_SIZE,
  TOTAL_BITS,
  calculateScore,
  evaluateSectorProgress,
  findNearMatchesForShape,
  flipBit,
  generateBitfield,
  getBit,
  plantFormBits,
  scanActiveShapes,
  scanBitfieldForShape,
} from './bitfield';
import {
  buildCustomPolygonFromBits,
  createCustomFormDef,
  fibonacciSequence,
  generateFibonacciAugmentedTriangles,
} from './customForms';
import { DIMENSIONS, FORM_BY_ID, FORMS_BY_DIMENSION, GEOMETRIC_FORMS, SECTORS } from './shapes';

test('generateBitfield creates exactly 256x256 binary 0/1 bits with balanced randomness', () => {
  const grid = generateBitfield(424242);
  assert.equal(grid.length, TOTAL_BITS);
  assert.equal(TOTAL_BITS, 256 * 256);

  let ones = 0;
  for (let i = 0; i < grid.length; i++) {
    assert.ok(grid[i] === 0 || grid[i] === 1, `Expected binary value, got ${grid[i]}`);
    ones += grid[i];
  }
  const ratio = ones / TOTAL_BITS;
  assert.ok(ratio > 0.48 && ratio < 0.52, `Expected ~0.5 density, got ${ratio}`);

  const gridAgain = generateBitfield(424242);
  assert.deepEqual(grid, gridAgain);
});

test('all dimensions 2D through 7D, Mythic, and Custom are populated and every planted form matches 100%', () => {
  assert.deepEqual([...DIMENSIONS], ['2D', '3D', '4D', '5D', '6D', '7D', 'Mythic', 'Custom']);
  for (const dim of DIMENSIONS) {
    assert.ok(
      FORMS_BY_DIMENSION[dim].length >= 2,
      `Expected >= 2 forms in ${dim}, got ${FORMS_BY_DIMENSION[dim].length}`
    );
  }

  for (const form of GEOMETRIC_FORMS) {
    const blank = new Uint8Array(TOTAL_BITS);
    plantFormBits(blank, form.id, 40, 60, 1);

    const exactMatches = scanBitfieldForShape(blank, form.id, { threshold: 1.0, polarity: 1 });
    assert.equal(
      exactMatches.length,
      1,
      `Expected 1 exact ${form.dimension} ${form.id}, found ${exactMatches.length}`
    );
    assert.equal(exactMatches[0].x, 40);
    assert.equal(exactMatches[0].y, 60);
    assert.equal(exactMatches[0].matchedBits, form.offsets.length);
    assert.equal(exactMatches[0].ratio, 1);
  }
});

test('organic 256x256 random bitfield naturally contains exact matches from 2D up to 7D and all 6 Mythic forms', () => {
  const grid = generateBitfield(202604);
  const sampleForms = [
    'triangle', // 2D
    'cube', // 3D
    'tesseract', // 4D
    'penteract', // 5D
    'hexeract', // 6D
    'hepteract', // 7D
    'penrose-tribar', // Mythic
    'klein-portal', // Mythic
    'hyperbolic-eye', // Mythic
    'chrono-spiral', // Mythic
    'phase-rift', // Mythic
    'aether-sigil', // Mythic
  ] as const;

  for (const shapeId of sampleForms) {
    const found = scanBitfieldForShape(grid, shapeId, { threshold: 1.0 });
    assert.ok(
      found.length >= 2,
      `Expected >= 2 organic 100% matches for ${shapeId}, got ${found.length}`
    );
  }
});

test('flipping 1 missing bit turns a near-match 4D Tesseract into a 100% exact Tesseract', () => {
  const blank = new Uint8Array(TOTAL_BITS);
  plantFormBits(blank, 'tesseract', 100, 100, 1);
  const firstOff = FORM_BY_ID.tesseract.offsets[0];
  const missX = 100 + firstOff.dx;
  const missY = 100 + firstOff.dy;
  flipBit(blank, missX, missY);
  assert.equal(getBit(blank, missX, missY), 0);

  assert.equal(scanBitfieldForShape(blank, 'tesseract', { threshold: 1.0 }).length, 0);
  const relaxed = scanBitfieldForShape(blank, 'tesseract', { threshold: 0.9 });
  assert.equal(relaxed.length, 1);
  assert.equal(relaxed[0].matchedBits, FORM_BY_ID.tesseract.offsets.length - 1);

  const hints = findNearMatchesForShape(blank, 'tesseract', 1, 8);
  assert.ok(
    hints.some((h) => h.missingBitX === missX && h.missingBitY === missY),
    'Expected near-match hint to identify the exact missing bit'
  );

  flipBit(blank, missX, missY);
  const afterFlip = scanBitfieldForShape(blank, 'tesseract', { threshold: 1.0 });
  assert.equal(afterFlip.length, 1);
  assert.equal(afterFlip[0].x, 100);
  assert.equal(afterFlip[0].y, 100);
});

test('bit polarity 0 matches higher-dimensional forms built from 0-bits', () => {
  const onesGrid = new Uint8Array(TOTAL_BITS).fill(1);
  plantFormBits(onesGrid, 'hepteract', 20, 24, 0);

  const zeroMatches = scanBitfieldForShape(onesGrid, 'hepteract', { threshold: 1.0, polarity: 0 });
  assert.equal(zeroMatches.length, 1);
  assert.equal(zeroMatches[0].x, 20);
  assert.equal(zeroMatches[0].y, 24);
});

test('scoring and multi-dimensional sector progression work across 2D-7D sectors', () => {
  const grid = generateBitfield(202604);
  const { matches, countsByShape } = scanActiveShapes(
    grid,
    ['triangle', 'cube', 'tesseract', 'hepteract'],
    { threshold: 1.0 }
  );

  const score = calculateScore(matches, 2);
  assert.ok(score > 1000, `Expected high score across 2D-7D forms, got ${score}`);

  const sector1 = SECTORS[0];
  const completeCounts = {
    ...countsByShape,
    triangle: 90,
    cube: 10,
    hexagon: 20,
  };
  const completeProgress = evaluateSectorProgress(sector1, completeCounts);
  assert.equal(completeProgress.requiredSatisfied, true);
  assert.equal(completeProgress.isComplete, true);
  assert.equal(completeProgress.progressFraction, 1);

  assert.equal(getBit(grid, -1, 0), 0);
  assert.equal(getBit(grid, GRID_SIZE, GRID_SIZE), 0);
});

test('Fibonacci triangle augmentation obeys Euler closure, triangle inequality, and matches organically in 256x256 noise', () => {
  assert.deepEqual(fibonacciSequence(5), [1, 1, 2, 3, 5]);

  const modes = ['equilateral', 'golden', 'right'] as const;
  const chiralities = ['cw', 'ccw'] as const;

  for (const angleMode of modes) {
    for (const chirality of chiralities) {
      for (let steps = 1; steps <= 5; steps++) {
        const res = generateFibonacciAugmentedTriangles({ steps, angleMode, chirality });
        assert.equal(res.geometry.triangles.length, steps);
        assert.equal(
          res.validation.eulerCharacteristic,
          1,
          `Expected Euler chi=1 for steps=${steps} ${angleMode} ${chirality}`
        );
        assert.equal(res.validation.triangleInequalityValid, true);
        assert.equal(res.validation.isClosed, true);
        assert.equal(res.validation.isValid, true);
        assert.ok(
          res.offsets.length >= 5 && res.offsets.length <= 14,
          `Expected 5..14 structural bits, got ${res.offsets.length}`
        );
      }
    }
  }

  // Built-in Fibonacci presets naturally appear in random 256x256 binary fields
  const grid = generateBitfield(202604);
  for (const fibId of ['fib-tri-3', 'fib-tri-4', 'fib-tri-5'] as const) {
    const found = scanBitfieldForShape(grid, fibId, { threshold: 1.0 });
    assert.ok(
      found.length >= 2,
      `Expected >= 2 organic 100% matches for ${fibId}, got ${found.length}`
    );
  }
});

test('custom bit-mask polygon builder validates geometric rules and scans custom forged forms', () => {
  // Too few bits fails cleanly
  const tooFew = buildCustomPolygonFromBits([
    { dx: 1, dy: 1 },
    { dx: 3, dy: 1 },
    { dx: 2, dy: 3 },
  ]);
  assert.equal(tooFew.validation.isValid, false);

  // Collinear 5 bits fails triangle inequality / area check
  const collinear = buildCustomPolygonFromBits([
    { dx: 1, dy: 2 },
    { dx: 2, dy: 2 },
    { dx: 3, dy: 2 },
    { dx: 4, dy: 2 },
    { dx: 5, dy: 2 },
  ]);
  assert.equal(collinear.validation.triangleInequalityValid, false);
  assert.equal(collinear.validation.isValid, false);

  // Asymmetric 7-bit scalene kite obeys all geometric rules and matches when planted
  const asymmetric = buildCustomPolygonFromBits([
    { dx: 4, dy: 1 },
    { dx: 6, dy: 2 },
    { dx: 7, dy: 4 },
    { dx: 5, dy: 6 },
    { dx: 2, dy: 6 },
    { dx: 1, dy: 3 },
    { dx: 4, dy: 4 },
  ]);
  assert.equal(asymmetric.validation.isValid, true);
  assert.equal(asymmetric.validation.eulerCharacteristic, 1);
  assert.equal(asymmetric.validation.triangleInequalityValid, true);
  assert.equal(asymmetric.validation.symmetry, 'Asymmetric (Chiral)');

  const forged = createCustomFormDef({
    id: 'custom-kite-test',
    name: 'Kite',
    mathLabel: 'χ=1',
    hotkey: '4',
    color: '#295CE0',
    generated: asymmetric,
  });

  const blank = new Uint8Array(TOTAL_BITS);
  const customMap = { [forged.id]: forged };
  plantFormBits(blank, forged.id, 50, 70, 1, customMap);
  const matches = scanBitfieldForShape(blank, forged.id, {
    threshold: 1.0,
    customForms: customMap,
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].x, 50);
  assert.equal(matches[0].y, 70);
});
