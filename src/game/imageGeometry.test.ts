import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_BITS } from './bitfield';
import { buildCustomPolygonFromBits } from './customForms';
import {
  ALL_BONE_GEOMETRIES,
  SUPERFORMULA_PRESETS,
  analyzeImageGeometry,
  computeOtsuThreshold,
  evaluateSuperformula,
  floydSteinbergHalftone,
  generateTestScene256,
  synthesizeBoneCrisscross,
} from './imageGeometry';

test('analyzeImageGeometry extracts contours, curvature DNA, junctions, skeleton, and symmetry across all study scenes', () => {
  const arch = analyzeImageGeometry(generateTestScene256('architecture'), 0.65);
  assert.equal(arch.edgeMask.length, TOTAL_BITS);
  assert.equal(arch.halftoneMask.length, TOTAL_BITS);
  assert.equal(arch.skeletonMask.length, TOTAL_BITS);
  assert.ok(arch.contours.length >= 8, `Expected >= 8 contours in architecture, got ${arch.contours.length}`);
  assert.ok(arch.junctions.length >= 4, `Expected >= 4 junctions in architecture, got ${arch.junctions.length}`);
  assert.ok(arch.skeleton.length >= 30, `Expected >= 30 medial axis points, got ${arch.skeleton.length}`);
  assert.ok(
    arch.symmetry.mirrorX > 0.78,
    `Expected strong bilateral symmetry in architecture, got ${arch.symmetry.mirrorX.toFixed(3)}`
  );
  assert.ok(
    arch.geometryCompressionMultiple > 20,
    `Expected >20x structural reduction vs raw RGB, got ${arch.geometryCompressionMultiple.toFixed(1)}x`
  );

  const organic = analyzeImageGeometry(generateTestScene256('organic'), 0.65);
  assert.ok(organic.contours.length >= 4);
  assert.ok(organic.skeleton.length >= 40);
  assert.ok(
    organic.symmetry.mirrorX < 0.78,
    `Expected asymmetric organic composition, got mirrorX=${organic.symmetry.mirrorX.toFixed(3)}`
  );

  const solids = analyzeImageGeometry(generateTestScene256('polyhedra'), 0.65);
  assert.ok(solids.contours.length >= 6);
  assert.ok(
    solids.junctionCounts.T + solids.junctionCounts.Y + solids.junctionCounts.L >= 3,
    `Expected T/Y/L junctions in overlapping 3D solids, got ${JSON.stringify(solids.junctionCounts)}`
  );
});

test('floydSteinbergHalftone and Otsu threshold produce valid binary 0/1 fields', () => {
  const gray = generateTestScene256('polyhedra');
  const t = computeOtsuThreshold(gray);
  assert.ok(t > 40 && t < 220, `Expected reasonable Otsu threshold, got ${t}`);

  const halftone = floydSteinbergHalftone(gray);
  assert.equal(halftone.length, TOTAL_BITS);
  let ones = 0;
  for (let i = 0; i < halftone.length; i++) {
    assert.ok(halftone[i] === 0 || halftone[i] === 1);
    ones += halftone[i];
  }
  assert.ok(ones > 2000 && ones < TOTAL_BITS - 2000);
});

test('Gielis Superformula satisfies the Isoperimetric Inequality and produces valid forgeable Bitform masks', () => {
  const circle = evaluateSuperformula(SUPERFORMULA_PRESETS[0].params);
  assert.ok(
    circle.isoperimetricQuotient > 0.985,
    `Expected circle isoperimetric Q ~ 1.0, got ${circle.isoperimetricQuotient}`
  );
  assert.equal(circle.cornerCount, 0);

  const square = evaluateSuperformula(
    SUPERFORMULA_PRESETS.find((p) => p.id === 'square')!.params
  );
  assert.ok(
    square.isoperimetricQuotient > 0.72 && square.isoperimetricQuotient < 0.85,
    `Expected square isoperimetric Q ~ pi/4 (0.785), got ${square.isoperimetricQuotient}`
  );
  assert.equal(square.cornerCount, 4);

  const star = evaluateSuperformula(SUPERFORMULA_PRESETS.find((p) => p.id === 'star5')!.params);
  assert.ok(
    star.isoperimetricQuotient < 0.55,
    `Expected star isoperimetric Q < 0.55, got ${star.isoperimetricQuotient}`
  );
  assert.ok(star.cornerCount >= 5, `Expected >= 5 star corners, got ${star.cornerCount}`);

  for (const preset of SUPERFORMULA_PRESETS) {
    const res = evaluateSuperformula(preset.params);
    assert.equal(res.bitfield256.length, TOTAL_BITS);
    assert.ok(res.forgeMaskOffsets.length >= 6);
    const built = buildCustomPolygonFromBits(res.forgeMaskOffsets);
    assert.equal(
      built.validation.isValid,
      true,
      `Expected valid forgeable custom polygon for preset ${preset.id}: ${built.validation.reason}`
    );
  }
});

test('synthesizeBoneCrisscross braces the femur silhouette across all 5 geometry families and supports selective toggling', () => {
  const femur = analyzeImageGeometry(generateTestScene256('femur'), 0.65);
  const full = synthesizeBoneCrisscross(femur, ALL_BONE_GEOMETRIES);

  assert.equal(full.trussMask.length, TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    assert.ok(full.trussMask[i] === 0 || full.trussMask[i] === 1);
  }
  for (const fam of ALL_BONE_GEOMETRIES) {
    assert.ok(
      full.countsByFamily[fam] >= 1,
      `Expected >= 1 struts for family ${fam} on femur, got ${full.countsByFamily[fam]}`
    );
  }
  assert.ok(
    full.crossingPoints.length >= 10,
    `Expected >= 10 crisscross intersections on femur, got ${full.crossingPoints.length}`
  );
  assert.ok(
    full.porosityPct > 25 && full.porosityPct < 95,
    `Expected realistic trabecular porosity (25-95%), got ${full.porosityPct.toFixed(1)}%`
  );
  assert.ok(
    full.rigidityIndex >= 50,
    `Expected rigidity index >= 50 with all 5 families active, got ${full.rigidityIndex}`
  );

  // Selective single-family toggle cleanly isolates only the selected family
  const triOnly = synthesizeBoneCrisscross(femur, ['tri-truss']);
  assert.ok(triOnly.countsByFamily['tri-truss'] >= 1);
  assert.equal(triOnly.countsByFamily['arch-vault'], 0);
  assert.equal(triOnly.countsByFamily['voronoi-foam'], 0);
  assert.equal(triOnly.countsByFamily['helical-rib'], 0);
  assert.equal(triOnly.countsByFamily['space-jump'], 0);
  assert.ok(triOnly.trussBitCount < full.trussBitCount);

  // Works cleanly on non-bone silhouettes too (Arch & Organic)
  const archBone = synthesizeBoneCrisscross(
    analyzeImageGeometry(generateTestScene256('architecture'), 0.65),
    ALL_BONE_GEOMETRIES
  );
  assert.ok(archBone.struts.length >= 10);
  assert.ok(archBone.crossingPoints.length >= 5);
});
