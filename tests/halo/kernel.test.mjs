// Shared geometric-optics kernel: transpiler contracts and functional parity
// with the pristine divergent kernel.
// Run with: node --test "tests/halo/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const K = require('../../assets/halo/kernel.js');
const C = require('../../assets/halo/crystal.js');
const golden = JSON.parse(readFileSync(new URL('./kernel-golden.json', import.meta.url), 'utf8'));

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Host shims matching the pages' trace hosts.  The kernel source is evaluated
// exactly as the CPU worker does: MATH prelude + transpiled functions.
function runTrace(c, ray, opts = {}) {
  const d = C.buildCrystalData(c.crystal);
  const kex = c.K;
  const projection = new Float64Array(20);
  const exits = Array.from({ length: kex }, () => [0, 0, 0, 0]);
  const sandbox = {
    rnd: mulberry32(ray.seed),
    fr: Math.fround,
    planeX: i => d.planes[i * 4], planeY: i => d.planes[i * 4 + 1],
    planeZ: i => d.planes[i * 4 + 2], planeD: i => d.planes[i * 4 + 3],
    areaOf: i => d.areas[i],
    kindOf: i => d.kinds[i],
    polyOn: () => d.polyMode ? 1 : 0,
    polyCount: i => d.polyN[i],
    polyVX: (i, k) => d.polyV[(i * 20 + k) * 3],
    polyVY: (i, k) => d.polyV[(i * 20 + k) * 3 + 1],
    polyVZ: (i, k) => d.polyV[(i * 20 + k) * 3 + 2],
    polyCdfAt: (i, t) => d.polyCdf[i * 18 + t],
    projSet: (i, v) => { projection[i] = v; },
    projGet: i => projection[i],
    emit: (slot, x, y, z, w) => { if (slot >= 0 && slot < kex) exits[slot] = [x, y, z, w]; },
  };
  vm.createContext(sandbox);
  vm.runInContext('let trapX=0,trapY=0,trapZ=0;\n' + K.traceJs, sandbox);
  const o = c.orient, cap = c.cap;
  const args = [
    ray.dir[0], ray.dir[1], ray.dir[2], c.nrefr,
    d.S, d.A, d.h2, d.zTop, d.zBot, d.aTop, d.aBot, d.faceCount,
    opts.maxSteps === undefined ? c.hits : opts.maxSteps, kex, golden.wmin,
    o.zenMode, o.zenMean * C.DEG, o.zenStd * C.DEG,
    opts.laplaceScale === undefined ? golden.laplaceScale : opts.laplaceScale,
    o.rollMode, o.rollMean * C.DEG, o.rollStd * C.DEG,
    cap.scale, cap.t, cap.soft, cap.softPow, cap.softAmp,
  ];
  return { n: sandbox.kTraceCrystal(...args), exits };
}

function maxExitDiff(a, b) {
  let worst = a.n === b.n ? 0 : 1;
  for (let s = 0; s < a.exits.length; s++) {
    for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(a.exits[s][j] - b.exits[s][j]));
  }
  return worst;
}

test('kernel source and transpilers keep the restricted dialect', () => {
  assert.ok(!K.traceSrc.includes('`'), 'no template literal backticks in kernel source');
  assert.ok(!/\$\{/.test(K.traceSrc), 'no JS template interpolation in kernel source');
  assert.ok(!/@\w/.test(K.traceGlsl), 'GLSL output has no dialect annotations left');
  assert.ok(!/\bfunc\b|\bproc\b/.test(K.traceGlsl), 'GLSL output has no dialect keywords left');
  assert.match(K.traceGlsl, /float kTraceCrystal\(/, 'GLSL exports kTraceCrystal');
  assert.match(K.traceGlsl, /float kSampleRoll\(/);
  assert.match(K.traceGlsl, /float kSampleZenL\([^)]*float laplaceScale\)/);
  assert.doesNotThrow(() => new vm.Script(K.traceJs), 'transpiled JS parses');
  assert.match(K.traceJs, /atan2=Math\.atan2/);
  // Unified Laplace width is a caller-supplied parameter, not a baked-in 0.4636.
  assert.ok(!/0\.4636\s*\*\s*zenStd/.test(K.traceSrc), 'zenith Laplace width is not hard-coded');
  assert.match(K.traceSrc, /func kSampleZenL\(@f zenMean, @f zenStd, @f laplaceScale\)/);
  // Traversal is bounded by maxSteps and allows up to 16 internal iterations.
  assert.match(K.traceSrc, /for\(@iv b=0;b<16;b\+\+\)/);
  assert.match(K.traceSrc, /if\(b >= maxSteps \|\| slot >= K\) break;/);
  // Numerical-stability safeguards that the pages rely on.
  assert.match(K.traceSrc, /tt = \(den > 1e-9\) \? num\/den : 1e30/);
  assert.match(K.traceSrc, /tt > 1e-7 && tt < best\*\(1\.0 - 1e-6\)/);
  assert.match(K.traceSrc, /if\(ct2 > -1e-6\)/);
});

test('pristine kernel outputs are reproduced for every golden ray', () => {
  assert.equal(golden.laplaceScale, 0.4636, 'goldens were captured with the old calibration');
  let rays = 0;
  for (const c of golden.cases) {
    for (const ray of c.rays) {
      const got = runTrace(c, ray, { laplaceScale: 0.4636 });
      const label = c.id + ' seed ' + ray.seed;
      assert.equal(got.n, ray.n, label + ' exit count');
      for (let s = 0; s < ray.exits.length; s++) {
        for (let j = 0; j < 4; j++) {
          const diff = Math.abs(got.exits[s][j] - ray.exits[s][j]);
          assert.ok(diff <= 1e-9, label + ' slot ' + s + ' component ' + j + ' differs by ' + diff);
        }
      }
      rays++;
    }
  }
  assert.equal(rays, golden.cases.length * 2);
  // The fixture must actually exercise all interesting paths.
  assert.ok(golden.cases.some(c => c.crystal.faceD && c.orient.zenMode === 0), 'faceD polygon case present');
  assert.ok(golden.cases.some(c => c.cap.soft > 0), 'finite light-cone cap case present');
  assert.ok(golden.cases.some(c => c.K > 8), 'more than 8 exit slots exercised');
  assert.ok(golden.cases.some(c => c.nrefr > 1.8), 'high-index total internal reflection exercised');
});

test('the Laplace scale parameter changes only the Laplace branch', () => {
  const laplace = golden.cases.find(c => c.id === 'plate_laplace_roll_gaussian');
  const gaussian = golden.cases.find(c => c.id === 'column_gaussian');
  assert.ok(laplace && gaussian);
  for (const ray of laplace.rays) {
    const a = runTrace(laplace, ray, { laplaceScale: 0.4636 });
    const b = runTrace(laplace, ray, { laplaceScale: Math.SQRT1_2 });
    assert.ok(maxExitDiff(a, b) > 1e-6, 'Laplace sampling must respond to laplaceScale');
  }
  for (const ray of gaussian.rays) {
    const a = runTrace(gaussian, ray, { laplaceScale: 0.4636 });
    const b = runTrace(gaussian, ray, { laplaceScale: Math.SQRT1_2 });
    assert.equal(maxExitDiff(a, b), 0, 'Gaussian sampling must ignore laplaceScale');
  }
});

test('maxSteps truncates traversal independently of K', () => {
  const c = golden.cases.find(x => x.id === 'prism_fixed_zenith_many_steps');
  assert.ok(c);
  const ray = c.rays[0];
  const full = runTrace(c, ray, { maxSteps: c.hits });
  const short = runTrace(c, ray, { maxSteps: 3 });
  assert.ok(maxExitDiff(full, short) > 1e-6, 'maxSteps must affect the trace');
  assert.ok(short.n <= full.n, 'a smaller maxSteps cannot add exits');
});
