// PGOM WebGPU batching: each task must fit the raw per-trace storage budget.
// Run with: node --test "tests/halo/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../ice_halo.html', import.meta.url), 'utf8');
const core = html.match(/<script id="pgomCore">([\s\S]*?)<\/script>/)[1];
const sandbox = { console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(core, sandbox);
const { planGpuTraceBatches } = sandbox.PGOM;
const BUDGET = 16 * 1024 * 1024;

function assertPlan(totalOrient, spectralCount, pixels, workers = 12) {
  const plan = planGpuTraceBatches(totalOrient, spectralCount, pixels, workers, BUDGET);
  const traceBytes = pixels * 4;
  const seen = Array.from({ length: totalOrient }, () => new Uint8Array(spectralCount));
  for (const batch of plan.batches) {
    const [o0, o1] = batch.slice;
    const [s0, s1] = batch.spectrumSlice;
    assert.ok(Number.isInteger(o0) && Number.isInteger(o1) && o0 >= 0 && o0 < o1 && o1 <= totalOrient,
      'orientation slice is a non-empty in-range integer interval');
    assert.ok(Number.isInteger(s0) && Number.isInteger(s1) && s0 >= 0 && s0 < s1 && s1 <= spectralCount,
      'spectrum slice is a non-empty in-range integer interval');
    assert.equal(batch.traceCount, (o1 - o0) * (s1 - s0));
    assert.ok(batch.traceCount * traceBytes <= BUDGET,
      `batch of ${batch.traceCount} traces at ${pixels}px must stay within the raw storage budget`);
    for (let oi = o0; oi < o1; oi++) {
      for (let si = s0; si < s1; si++) {
        assert.equal(seen[oi][si], 0, 'orientation/wavelength pair must not be computed twice');
        seen[oi][si] = 1;
      }
    }
  }
  for (let oi = 0; oi < totalOrient; oi++) {
    for (let si = 0; si < spectralCount; si++) {
      assert.equal(seen[oi][si], 1, 'every orientation/wavelength pair must be covered');
    }
  }
  assert.equal(plan.batches.reduce((sum, batch) => sum + batch.traceCount, 0),
    totalOrient * spectralCount, 'all traces are covered exactly once');
  return plan;
}

test('PGOM WebGPU batches split high spectral counts at 960px and 901px', () => {
  for (const [pixels, expectedMaxTraces] of [[960 * 960, 4], [901 * 901, 5]]) {
    for (const orientations of [1, 2, 3, 4, 5]) {
      const plan = assertPlan(orientations, 129, pixels);
      assert.equal(plan.maxTraces, expectedMaxTraces);
      assert.equal(plan.spectralChunk, expectedMaxTraces);
      assert.equal(plan.orientChunk, 1);
      assert.ok(plan.batches.length > orientations, '129 wavelengths require multiple GPU tasks');
    }
  }
});

test('PGOM WebGPU batching covers every selectable spectrum and camera resolution', () => {
  for (const width of [120, 240, 360, 480, 720, 901, 960]) {
    for (const spectral of [3, 9, 17, 33, 65, 129]) {
      assertPlan(5, spectral, width * width);
    }
  }
});

test('PGOM WebGPU batching still packs multiple orientations at low resolution', () => {
  const plan = assertPlan(100, 9, 240 * 240);
  assert.equal(plan.maxTraces, 72);
  assert.equal(plan.spectralChunk, 9);
  assert.equal(plan.orientChunk, 8);
  assert.ok(plan.batches.length < 100, 'low-resolution batches should not degenerate to one orientation each');
  assert.ok(plan.batches[0].traceCount === 72);
});

test('PGOM GPU orchestration passes the batch spectrum slice and uses the planner', () => {
  assert.ok(html.includes('P.planGpuTraceBatches(totalOrient,spec.length,pixels,workerLimit()).batches'),
    'the WebGPU run uses the core batch planner');
  assert.ok(html.includes('spectrum:spec.slice(task.spectrumSlice[0],task.spectrumSlice[1])'),
    'each WebGPU trace task receives only its normalized spectrum slice');
  assert.ok(html.includes('components:m.planComponents,spectrum:m.spectrum'),
    'the worker uses the supplied normalized spectrum rather than renormalizing the slice');
  assert.ok(!html.includes('maxBatchOrient'), 'the old orientation-only batch cap is gone');
  assert.ok(html.includes('traceOrientationForGPU,cameraViewDirections,planGpuTraceBatches,'),
    'the planner is exported for regression tests');
});
