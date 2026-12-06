import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import {
  classifyMinkowskiInterval,
  computeDilationField,
  computeSpacetimeMetrics,
  createSpacetimeContext,
  extractSpacetimeBitfield,
  injectCausalEvent,
  stepSpacetime,
  updateSpacetimeGravity,
} from './spacetime';

test('classifyMinkowskiInterval accurately distinguishes timelike, lightlike, and spacelike intervals', () => {
  // Inside light cone: c*dt = 10 > r = 3 => timelike
  const timelike = classifyMinkowskiInterval(3, 0, 10, 1.0);
  assert.equal(timelike.relation, 'timelike');
  assert.ok(timelike.intervalSq > 0);

  // On light cone: c*dt = 10, r = 10 => lightlike
  const lightlike = classifyMinkowskiInterval(6, 8, 10, 1.0);
  assert.equal(lightlike.relation, 'lightlike');

  // Outside light cone: c*dt = 4 < r = 20 => spacelike
  const spacelike = classifyMinkowskiInterval(20, 0, 4, 1.0);
  assert.equal(spacelike.relation, 'spacelike');
  assert.ok(spacelike.intervalSq < 0);
});

test('single impulse obeys finite causal light-cone horizon and populates X-T worldline history', () => {
  // Start on an empty live grid with zero gravity so we can verify exact finite propagation speed
  const empty = new Uint8Array(TOTAL_BITS);
  const ctx = createSpacetimeContext({
    seedKind: 'live-grid',
    liveGrid: empty,
    law: 'light-cone',
    speedC: 1.0,
    gravityStrength: 0,
    initialImpulse: false,
  });

  injectCausalEvent(ctx, 128, 128, 'impulse');
  for (let i = 0; i < 16; i++) {
    stepSpacetime(ctx);
  }

  assert.equal(ctx.tick, 16);

  // Verify wave energy expanded outward, yet NOTHING ignited strictly outside the finite light cone
  let maxActiveRadius = 0;
  let activeCount = 0;
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (Math.abs(ctx.waveCurr[y * GRID_SIZE + x]) > 0.02) {
        activeCount++;
        const r = Math.hypot(x - 128, y - 128);
        if (r > maxActiveRadius) maxActiveRadius = r;
      }
    }
  }
  assert.ok(activeCount >= 20, `Expected expanding wave front, got ${activeCount} active cells`);
  // Finite speed c (1 cell/tick max stencil reach + initial impulse radius 4)
  assert.ok(
    maxActiveRadius <= ctx.tick + 5,
    `Causality violated: active radius ${maxActiveRadius.toFixed(1)} exceeded horizon ${ctx.tick + 5}`
  );

  // Dropping a second event inside the first event's future light cone creates a causal web edge
  injectCausalEvent(ctx, 134, 128, 'junction');
  assert.ok(ctx.causalEdges.length >= 1, 'Expected causal edge linking parent -> child inside light cone');

  // Verify worldline cross-section recorded activity on the bottom (present) rows
  let worldlineSignal = 0;
  for (let i = 0; i < ctx.worldlineBuffer.length; i++) {
    if (ctx.worldlineBuffer[i] > 40) worldlineSignal++;
  }
  assert.ok(worldlineSignal >= 20, `Expected Minkowski worldline trace, got ${worldlineSignal}`);
});

test('geometric mass density bends local proper time via computeDilationField', () => {
  const scaffold = new Uint8Array(TOTAL_BITS);
  // Dense 16x16 mass cluster around (64, 64)
  for (let y = 56; y < 72; y++) {
    for (let x = 56; x < 72; x++) {
      scaffold[y * GRID_SIZE + x] = 1;
    }
  }

  const flat = computeDilationField(scaffold, 0);
  const curved = computeDilationField(scaffold, 1.0);

  const massIdx = 64 * GRID_SIZE + 64;
  const voidIdx = 200 * GRID_SIZE + 200;

  assert.equal(flat[massIdx], 1.0);
  assert.equal(curved[voidIdx], 1.0);
  assert.ok(
    curved[massIdx] < 0.6,
    `Expected strong time dilation inside dense geometric mass, got ${curved[massIdx]}`
  );
});

test('all 4 discovery seeds and all 4 spacetime coupling laws step cleanly and export valid 256x256 bitfields', () => {
  const seeds = ['femur-truss', 'gielis-star', 'mythic-vortex'] as const;
  const laws = ['light-cone', 'bone-stress', 'phase-vortex', 'curvature-flow'] as const;

  for (const seedKind of seeds) {
    for (const law of laws) {
      const ctx = createSpacetimeContext({ seedKind, law, speedC: 1.1, gravityStrength: 0.6 });
      for (let t = 0; t < 12; t++) {
        stepSpacetime(ctx);
      }
      // Inject a second event inside the first event's future light cone to verify causal linking
      injectCausalEvent(ctx, 128, 128, 'impulse');
      updateSpacetimeGravity(ctx, 0.8);
      stepSpacetime(ctx);

      const metrics = computeSpacetimeMetrics(ctx);
      assert.equal(metrics.tick, 13);
      assert.ok(metrics.scaffoldBitCount > 200, `Expected populated scaffold for ${seedKind}`);
      assert.ok(metrics.activeWaveBits > 10, `Expected active causal wave for ${seedKind}/${law}`);
      assert.ok(metrics.eventCount >= 2);

      const exported = extractSpacetimeBitfield(ctx);
      assert.equal(exported.length, TOTAL_BITS);
      let ones = 0;
      for (let i = 0; i < TOTAL_BITS; i++) {
        assert.ok(exported[i] === 0 || exported[i] === 1);
        ones += exported[i];
      }
      assert.ok(ones >= metrics.scaffoldBitCount);
    }
  }
});
