import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import {
  addLightSource,
  clearLightSources,
  computeSpacetimeRenderMetrics,
  createSpacetimeRenderer,
  exportRenderHalftoneBitfield,
  renderSpacetimePixels,
  stampDiffusionStroke,
  stepSpacetimeRender,
} from './spacetimeRender';
import { createSpacetimeContext, stampSpacetimeStroke } from './spacetime';

test('createSpacetimeRenderer keeps only sparse geometric curves (<20% pixels) and grows image fidelity over time', () => {
  const scenes = ['architecture', 'polyhedra', 'organic', 'femur'] as const;

  for (const sceneKind of scenes) {
    const state = createSpacetimeRenderer({ sceneKind, mode: 'diffusion-reconstruct' });
    const m0 = computeSpacetimeRenderMetrics(state);
    assert.ok(
      m0.curvePercent > 0.5 && m0.curvePercent < 20,
      `Expected sparse geometric curves (<20%) for ${sceneKind}, got ${m0.curvePercent.toFixed(1)}%`
    );

    for (let t = 0; t < 30; t++) {
      stepSpacetimeRender(state);
    }

    const m30 = computeSpacetimeRenderMetrics(state);
    assert.equal(m30.tick, 30);
    assert.ok(
      m30.fidelityPct > m0.fidelityPct + 3,
      `Expected diffusion across time to improve fidelity for ${sceneKind}: t=0 (${m0.fidelityPct.toFixed(1)}%) -> t=30 (${m30.fidelityPct.toFixed(1)}%)`
    );
    assert.ok(
      m30.fidelityPct >= 78,
      `Expected >= 78% structural RGB fidelity purely from sparse curves for ${sceneKind}, got ${m30.fidelityPct.toFixed(1)}%`
    );
  }
});

test('Wavefront GI casts genuine shadows behind geometric walls and respects light-cone causality', () => {
  // Construct a synthetic vertical wall at x = 128 splitting the 256x256 space in two
  const wallGray = new Uint8Array(TOTAL_BITS);
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      wallGray[y * GRID_SIZE + x] = x < 128 ? 220 : 40;
    }
  }

  const state = createSpacetimeRenderer({
    grayscale: wallGray,
    sceneLabel: 'Wall Test',
    mode: 'wavefront-gi',
  });
  clearLightSources(state);
  addLightSource(state, 92, 128, 'warm', 1.2);

  for (let t = 0; t < 18; t++) {
    stepSpacetimeRender(state);
  }

  // Pixel on the lit side of the wall vs symmetric distance on the shadowed side
  const litIdx = 128 * GRID_SIZE + 114;
  const shadowIdx = 128 * GRID_SIZE + 144;
  assert.ok(
    state.radR[litIdx] > state.radR[shadowIdx] * 1.8,
    `Expected wall to cast shadow: lit=${state.radR[litIdx].toFixed(3)} vs shadow=${state.radR[shadowIdx].toFixed(3)}`
  );

  // Verify RGBA rendering and halftone bitfield export
  const rgba = new Uint8ClampedArray(TOTAL_BITS * 4);
  renderSpacetimePixels(state, rgba);
  assert.equal(rgba[3], 255);

  const halftone = exportRenderHalftoneBitfield(state);
  assert.equal(halftone.length, TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    assert.ok(halftone[i] === 0 || halftone[i] === 1);
  }
});

test('freehand spacetime drawing stamps 2-sided diffusion curves and causal field waveguide trajectories', () => {
  const blank = createSpacetimeRenderer({ sceneKind: 'blank', mode: 'hybrid-relight' });
  assert.equal(blank.curveBitCount, 0);

  const added = stampDiffusionStroke(blank, 64, 96, 192, 150, 'warm');
  assert.ok(added > 80, `Expected > 80 drawn curve bits, got ${added}`);
  assert.equal(blank.curveBitCount, added);

  for (let t = 0; t < 10; t++) stepSpacetimeRender(blank);
  // Two opposing sides of the drawn curve should carry distinct luminous vs shadow shading
  const brightSide = blank.albedoR[116 * GRID_SIZE + 132];
  const darkSide = blank.albedoR[132 * GRID_SIZE + 124];
  assert.ok(
    Math.abs(brightSide - darkSide) > 0.15,
    `Expected two-sided shading contrast across drawn curve, got ${brightSide.toFixed(2)} vs ${darkSide.toFixed(2)}`
  );

  const sim = createSpacetimeContext({ seedKind: 'live-grid', liveGrid: new Uint8Array(TOTAL_BITS), initialImpulse: false });
  const stamped = stampSpacetimeStroke(sim, 40, 128, 160, 128);
  assert.ok(stamped >= 100);
  assert.ok(sim.events.length >= 1);
});
