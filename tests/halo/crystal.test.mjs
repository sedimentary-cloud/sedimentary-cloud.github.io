// Shared crystal model: geometry golden hashes, orientation encodings, and the
// page-independent JSON interchange format.
// Run with: node --test "tests/halo/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../../assets/halo/crystal.js');

const geometryGolden = JSON.parse(readFileSync(new URL('./geometry-golden.json', import.meta.url), 'utf8'));

// Same inputs the pre-refactor golden snapshot was captured with.
const GEOMETRY_SPECS = [
  { id: 'prism_column', crystal: { type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28 } },
  { id: 'prism_plate', crystal: { type: 0, height: 0.2, upper: 0.3, lower: 0.3, wedge: 28 } },
  { id: 'prism_long', crystal: { type: 0, height: 5, upper: 0.3, lower: 0.3, wedge: 28 } },
  { id: 'prism_thin', crystal: { type: 0, height: 0.01, upper: 0.3, lower: 0.3, wedge: 28 } },
  { id: 'pyramid_default', crystal: { type: 1, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28 } },
  { id: 'pyramid_skew', crystal: { type: 1, height: 1.8, upper: 0.2, lower: 0.55, wedge: 37 } },
  { id: 'pyramid_zero_cones', crystal: { type: 1, height: 1.2, upper: 0, lower: 0, wedge: 28 } },
  { id: 'prism_faceD', crystal: { type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28 }, faceEdits: [[0, 0.45], [2, 0.42]], capSentinel: true },
  { id: 'prism_faceD_cone_ready', crystal: { type: 0, height: 0.2, upper: 0.3, lower: 0.3, wedge: 28 }, faceEdits: [[0, 0.47], [5, 0.41]], capSentinel: true },
  { id: 'pyramid_faceD', crystal: { type: 1, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28 }, faceEdits: [[0, 0.45], [6, 0.70], [12, 0.68]], capSentinel: true },
  { id: 'pyramid_faceD_skew', crystal: { type: 1, height: 1.8, upper: 0.2, lower: 0.55, wedge: 37 }, faceEdits: [[1, 0.40], [13, 0.80]], capSentinel: true },
  { id: 'prism_invalid_faceD', crystal: { type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28 }, faceEdits: [[0, -0.5]], capSentinel: true },
];
const GEOMETRY_FIELDS = [
  'planes', 'areas', 'faceCount', 'A', 'h2', 'zTop', 'zBot', 'aTop', 'aBot', 'S',
  'isPyr', 'faceDApplied', 'kinds', 'polyMode', 'polyN', 'polyV', 'polyCdf',
];

function buildFromSpec(spec) {
  const c = Object.assign({}, spec.crystal);
  if (spec.faceEdits) {
    const base = C.buildCrystalData(Object.assign({}, c, { faceD: null }));
    const faceD = Array.from({ length: base.faceCount }, (_, i) => base.planes[i * 4 + 3]);
    for (const [i, v] of spec.faceEdits) faceD[i] = v;
    if (spec.capSentinel) {
      const top = base.isPyr ? 18 : 6, bot = base.isPyr ? 19 : 7;
      faceD[top] = 99; faceD[bot] = 77;
    }
    c.faceD = faceD;
  }
  return C.buildCrystalData(c);
}
function canonicalGeometry(d) {
  const o = {};
  for (const f of GEOMETRY_FIELDS) {
    const v = d[f];
    o[f] = (Array.isArray(v) || ArrayBuffer.isView(v)) ? Array.from(v) : v;
  }
  return JSON.stringify(o);
}
function hashGeometry(d) {
  return createHash('sha256').update(canonicalGeometry(d)).digest('hex');
}

function presetFields(profile, key) {
  return Object.assign({}, C.presets(profile)[key]);
}
function addFaceD(base, sideScale, coneScale) {
  const d = C.buildCrystalData(base);
  const n = d.isPyr ? 18 : 6;
  const full = new Array(d.faceCount).fill(1);
  for (let i = 0; i < n; i++) full[i] = d.planes[i * 4 + 3] * (i < 6 ? sideScale : coneScale);
  const c = Object.assign({}, base, { faceD: full });
  assert.equal(C.buildCrystalData(c).faceDApplied, true);
  return c;
}
function buildFixture() {
  const c0 = addFaceD(Object.assign(presetFields('ice', 'column'), {
    name: '自定义棱柱', weight: 1.5, preset: 'custom', D: 42,
    height: 0.25, zenMode: 2, zenMean: 85, zenStd: 70,
    azMode: 1, azMean: 137, azStd: 0, rollMode: 1, rollMean: 10, rollStd: 20,
  }), 1.1, 1);
  const c1 = addFaceD(Object.assign(presetFields('ice', 'column'), {
    name: '高锥', weight: 0.75, preset: 'custom', D: 150,
    type: 1, height: 20, upper: 0.3, lower: 0.25, wedge: 30,
    zenMode: 3, zenMean: 45, zenStd: 90,
    azMode: 3, azMean: 315, azStd: 12, rollMode: 2, rollMean: 123, rollStd: 30,
  }), 1.05, 1.02);
  const c2 = Object.assign(presetFields('ice', 'random'), { name: '随机', weight: 0.25, preset: 'random', D: 1 });
  const c3 = { name: '灰体', weight: 2, type: 2, grayG: 0.42, preset: 'random' };
  return C.exportCrystalSettings([c0, c1, c2, c3], 'ice');
}
const fixture = buildFixture();
function cloneFixture() { return JSON.parse(JSON.stringify(fixture)); }

test('public API and page-specific orientation encodings', () => {
  assert.equal(C.ZEN_LAPLACE_SCALE, Math.SQRT1_2, 'Laplace width is b = sigma / sqrt(2)');
  assert.equal(C.zenModeOf('laplace', 'ice'), 2);
  assert.equal(C.zenModeOf('gaussian', 'ice'), 3);
  assert.equal(C.zenModeOf('laplace', 'divergent'), 3);
  assert.equal(C.zenModeOf('gaussian', 'divergent'), 2);
  assert.equal(C.zenKindOf(2, 'ice'), 'laplace');
  assert.equal(C.zenKindOf(3, 'divergent'), 'laplace');
  assert.equal(C.canonicalZenMode(2, 'ice'), 3);
  assert.equal(C.canonicalZenMode(3, 'ice'), 2);
  assert.equal(C.canonicalZenMode(3, 'divergent'), 3);
  for (const profile of ['ice', 'divergent']) {
    assert.equal(C.azModeOf('laplace', profile), 3);
    assert.equal(C.azModeOf('gaussian', profile), 2);
    assert.equal(C.azKindOf(3, profile), 'laplace');
    assert.equal(C.canonicalAzMode(2, profile), 2);
    assert.deepEqual(C.azOptions(profile).map(o => o.kind), ['uniform', 'fixed', 'gaussian', 'laplace']);
    assert.deepEqual(C.azOptions(profile).map(o => o.label),
      ['均匀方位', '固定方位', '高斯方位', '拉普拉斯方位']);
  }
  assert.equal(C.rollModeOf('gaussian', 'ice'), 1);
  assert.equal(C.rollModeOf('gaussian', 'divergent'), 1);
  assert.equal(C.rollModeOf('laplace', 'divergent'), 2);
  for (const profile of ['ice', 'divergent']) {
    assert.equal(C.rollModeOf('fixed', profile), 3);
    assert.equal(C.rollKindOf(3, profile), 'fixed');
    assert.equal(C.canonicalRollMode(1, profile), 1, 'existing Gaussian mode numbering is unchanged');
    assert.equal(C.canonicalRollMode(2, profile), 2, 'existing Laplace mode numbering is unchanged');
    assert.equal(C.canonicalRollMode(3, profile), 3);
    assert.deepEqual(C.rollOptions(profile).map(o => o.kind), ['uniform', 'fixed', 'gaussian', 'laplace']);
    assert.deepEqual(C.rollOptions(profile).map(o => o.label),
      ['均匀 roll', '固定 roll', '高斯 roll', '拉普拉斯 roll']);
  }
  assert.deepEqual(C.zenOptions('ice').map(o => o.kind), ['uniform', 'fixed', 'laplace', 'gaussian']);
  assert.deepEqual(C.zenOptions('divergent').map(o => o.kind), ['uniform', 'fixed', 'gaussian', 'laplace']);
  assert.throws(() => C.zenModeOf('unknown', 'ice'));
  assert.throws(() => C.azModeOf('unknown', 'ice'));
  assert.throws(() => C.presets('unknown'));
});

test('oriented presets default to Laplace on both pages', () => {
  for (const profile of ['ice', 'divergent']) {
    const ps = C.presets(profile);
    for (const key of ['column', 'plate', 'parry', 'lowitz']) {
      assert.equal(C.zenKindOf(ps[key].zenMode, profile), 'laplace', profile + ' ' + key + ' zenith');
      assert.equal(ps[key].faceD, null);
    }
    assert.equal(C.zenKindOf(ps.random.zenMode, profile), 'uniform');
    assert.ok(C.PRESET_KEYS.every(key => ps[key].azMode === 0), profile + ' presets keep uniform azimuth');
    assert.ok(C.PRESET_KEYS.every(key => ps[key].azMean === 0 && ps[key].azStd === 0),
      profile + ' presets keep zero azimuth mean/spread');
    assert.equal(ps.column.rollMode, 0);
    assert.equal(ps.plate.rollMode, 0);
    assert.equal(ps.parry.rollMode, 1);
    assert.equal(ps.lowitz.rollMode, 1);
    assert.equal(ps.column.zenMean, 90);
    assert.equal(ps.plate.zenMean, 0);
    assert.equal(ps.lowitz.zenStd, 40);
    assert.equal(ps.random.zenStd, 0);
  }
  // Same settings semantically on both pages.
  const a = C.presets('ice'), b = C.presets('divergent');
  for (const key of C.PRESET_KEYS) {
    assert.equal(C.zenKindOf(a[key].zenMode, 'ice'), C.zenKindOf(b[key].zenMode, 'divergent'));
    for (const f of ['type', 'height', 'upper', 'lower', 'wedge', 'zenMean', 'zenStd',
      'azMode', 'azMean', 'azStd', 'rollMode', 'rollMean', 'rollStd']) {
      assert.equal(a[key][f], b[key][f], key + '.' + f);
    }
  }
});

test('shared geometry matches the pristine divergent golden snapshot', () => {
  assert.equal(geometryGolden.profile, 'pristine-divergent');
  for (const spec of GEOMETRY_SPECS) {
    const expected = geometryGolden.shapes[spec.id];
    assert.ok(expected, 'missing hash for ' + spec.id);
    const actual = hashGeometry(buildFromSpec(spec));
    assert.equal(actual, expected, spec.id + ' geometry changed');
  }
  // The zero-cone pyramid really degenerates to the prism table.
  assert.equal(geometryGolden.shapes.pyramid_zero_cones, geometryGolden.shapes.prism_column);
  // Invalid manual faceD falls back to the regular shape.
  assert.equal(geometryGolden.shapes.prism_invalid_faceD, geometryGolden.shapes.prism_column);
});

test('manual faceD ignores cap entries and only needs lateral distances', () => {
  for (const spec of GEOMETRY_SPECS.filter(s => s.faceEdits)) {
    const d = buildFromSpec(spec);
    if (spec.id === 'prism_invalid_faceD') { assert.equal(d.faceDApplied, false); continue; }
    assert.equal(d.faceDApplied, true, spec.id);
    // Cap sentinels 99/77 must have been replaced by derived caps.
    const top = d.isPyr ? 18 : 6, bot = d.isPyr ? 19 : 7;
    assert.notEqual(d.planes[top * 4 + 3], 99);
    assert.notEqual(d.planes[bot * 4 + 3], 77);
  }
  const gray = C.buildCrystalData({ type: 2, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28, grayG: 0.6 });
  assert.equal(gray.faceCount, 0);
  assert.equal(gray.faceDApplied, false);
  assert.equal(gray.planes.length, 0);
  assert.equal(gray.areas.length, 0);
  assert.equal(gray.A, C.A_REF);
});

test('height and sigma slider mappings are shared and cover imported values', () => {
  assert.equal(C.tToHeight(0), 0.001);
  assert.equal(C.tToHeight(1), 20);
  assert.equal(C.heightToT(0.001), 0);
  assert.equal(C.heightToT(20), 1);
  for (const h of [0.001, 0.01, 0.1, 0.2, 0.5, 1, 1.2, 2.5, 20]) {
    assert.equal(C.tToHeight(C.heightToT(h)), h, 'round-trip height ' + h);
  }
  assert.equal(C.tToHeight(-5), 0.001);
  assert.equal(C.tToHeight(5), 20);
  assert.equal(C.heightToT(0), 0);
  assert.equal(C.heightToT(0.0009), 0);
  assert.equal(C.heightToT(1e9), 1);
  assert.equal(C.zenStdUiMax('column', 10), 90);
  assert.equal(C.zenStdUiMax('lowitz', 10), 90);
  assert.equal(C.zenStdUiMax('column', 70), 90);
  assert.equal(C.zenStdUiMax('column', 120), 90);
  assert.equal(C.zenStdUiMax('custom', 90), 90);
  for (const profile of ['ice', 'divergent']) {
    for (const key of C.PRESET_KEYS) {
      assert.equal(C.zenStdUiMax(key, 0), 90,
        profile + ' ' + key + ' exposes the full zenith sigma range');
    }
  }
});

test('L/D 0.001 round-trips and builds finite thin prism and pyramid geometry', () => {
  assert.equal(C.LIMITS.heightMin, 0.001);
  const extreme = Object.assign(presetFields('ice', 'plate'), {
    name: '千分之一', preset: 'custom', D: 24, height: 0.001,
  });
  const file = C.exportCrystalSettings([extreme], 'ice');
  assert.equal(file.crystals[0].height, 0.001);
  for (const profile of ['ice', 'divergent']) {
    const back = C.importCrystalSettings(file, profile).crystals[0];
    assert.equal(back.height, 0.001);
    assert.equal(C.exportCrystalSettings([back], profile).crystals[0].height, 0.001);
  }
  for (const type of [0, 1]) {
    const d = C.buildCrystalData({ type, height: 0.001, upper: 0.3, lower: 0.3, wedge: 28 });
    assert.equal(d.faceCount, type === 1 ? 20 : 8);
    assert.equal(d.h2, 0.001);
    assert.ok(d.S > 0 && Number.isFinite(d.S), 'surface area stays positive and finite');
    for (let i = 0; i < d.faceCount; i++) {
      assert.ok(d.areas[i] > 0 && Number.isFinite(d.areas[i]), 'face area ' + i);
    }
    for (let i = 0; i < d.faceCount * 4; i++) {
      assert.ok(Number.isFinite(d.planes[i]), 'plane component ' + i);
    }
  }
});

test('PGOM diameter accepts 1 µm and keeps the 200 µm upper bound', () => {
  assert.equal(C.LIMITS.diameterMin, 1);
  assert.equal(C.LIMITS.diameterMax, 200);
  assert.equal(C.LIMITS.diameterDefault, 24);
  const base = Object.assign(presetFields('ice', 'plate'), {
    name: '一微米', preset: 'custom', D: 1,
  });
  const file = C.exportCrystalSettings([base], 'ice');
  assert.equal(file.crystals[0].diameterUm, 1);
  const back = C.importCrystalSettings(file, 'ice').crystals[0];
  assert.equal(back.D, 1);
  assert.deepEqual(C.exportCrystalSettings([back], 'ice'), file);

  const max = Object.assign({}, base, { name: '两百微米', D: 200 });
  const maxFile = C.exportCrystalSettings([max], 'ice');
  assert.equal(maxFile.crystals[0].diameterUm, 200);
  assert.equal(C.importCrystalSettings(maxFile, 'ice').crystals[0].D, 200);
  const tooLowFile = cloneFixture();
  tooLowFile.crystals[0].diameterUm = 0.99;
  assert.throws(() => C.importCrystalSettings(tooLowFile, 'ice'), /diameterUm.*范围/);
  const tooHighFile = cloneFixture();
  tooHighFile.crystals[0].diameterUm = 201;
  assert.throws(() => C.importCrystalSettings(tooHighFile, 'ice'), /diameterUm.*范围/);

  const invalidLive = Object.assign({}, base, { name: '旧下限之外', D: 0.5 });
  assert.equal(C.exportCrystalSettings([invalidLive], 'ice').crystals[0].diameterUm, 24,
    'an invalid live diameter still exports as the default instead of writing a broken file');
});

test('ice export is semantic and round-trips exactly through the file format', () => {
  assert.equal(fixture.format, 'halo-crystals');
  assert.equal(fixture.version, 1);
  assert.equal(fixture.source, 'ice_halo.html');
  assert.equal(fixture.crystals.length, 4);
  assert.deepEqual(fixture.crystals.map(c => c.name), ['自定义棱柱', '高锥', '随机', '灰体']);
  assert.deepEqual(fixture.crystals.map(c => c.type), ['prism', 'pyramid', 'prism', 'gray']);
  assert.equal(fixture.crystals[0].lateralFaceDistances.length, 6);
  assert.equal(fixture.crystals[1].lateralFaceDistances.length, 18);
  assert.equal(fixture.crystals[0].zenDist, 'laplace');
  assert.equal(fixture.crystals[1].zenDist, 'gaussian');
  assert.equal(fixture.crystals[1].zenStd, 90);
  assert.deepEqual(fixture.crystals.map(c => c.azDist), ['fixed', 'laplace', 'uniform', undefined]);
  assert.equal(fixture.crystals[0].azMean, 137);
  assert.equal(fixture.crystals[0].azStd, 0);
  assert.equal(fixture.crystals[1].azMean, 315);
  assert.equal(fixture.crystals[1].azStd, 12);
  assert.equal(fixture.crystals[1].height, 20);
  assert.equal(fixture.crystals[0].diameterUm, 42);
  assert.equal(fixture.crystals[1].diameterUm, 150);
  assert.equal(fixture.crystals[3].type, 'gray');
  assert.deepEqual(Object.keys(fixture.crystals[3]).sort(), ['grayG', 'name', 'type', 'weight']);
  assert.ok(!('zenMode' in fixture.crystals[0]) && !('azMode' in fixture.crystals[0]) && !('rollMode' in fixture.crystals[0]),
    'no page numeric modes in the file');
  assert.equal(fixture.crystals[0].preset, 'custom');
  assert.equal(fixture.crystals[2].preset, 'random');

  const back = C.importCrystalSettings(fixture, 'ice');
  assert.equal(back.skippedGray, 0);
  assert.equal(back.crystals.length, 4);
  assert.deepEqual(back.crystals.map(c => c.zenMode), [2, 3, 0, 0]);
  assert.deepEqual(back.crystals.map(c => c.azMode), [1, 3, 0, 0]);
  assert.deepEqual(back.crystals.map(c => c.rollMode), [1, 2, 0, 0]);
  assert.deepEqual(back.crystals.map(c => c.azMean), [137, 315, 0, 0]);
  assert.deepEqual(back.crystals.map(c => c.azStd), [0, 12, 0, 0]);
  assert.deepEqual(back.crystals.map(c => c.D), [42, 150, 1, 24]);
  assert.equal(back.crystals[3].grayG, 0.42);
  assert.equal(back.crystals[3].name, '灰体');
  assert.ok(C.buildCrystalData(back.crystals[0]).faceDApplied);
  assert.ok(C.buildCrystalData(back.crystals[1]).faceDApplied);
  assert.deepEqual(C.exportCrystalSettings(back.crystals, 'ice'), fixture, 'export/import/export is stable');
});

test('cross-page import remaps modes, skips gray, and is lossless for representable settings', () => {
  const toDiv = C.importCrystalSettings(fixture, 'divergent');
  assert.equal(toDiv.skippedGray, 1);
  assert.equal(toDiv.crystals.length, 3);
  assert.deepEqual(toDiv.crystals.map(c => c.zenMode), [3, 2, 0]);
  assert.deepEqual(toDiv.crystals.map(c => c.azMode), [1, 3, 0]);
  assert.deepEqual(toDiv.crystals.map(c => c.rollMode), [1, 2, 0]);
  assert.deepEqual(toDiv.crystals.map(c => c.name), ['自定义棱柱', '高锥', '随机']);
  assert.ok(toDiv.crystals.every(c => !('D' in c)), 'divergent crystals have no PGOM diameter');
  assert.ok(C.buildCrystalData(toDiv.crystals[0]).faceDApplied);
  assert.ok(C.buildCrystalData(toDiv.crystals[1]).faceDApplied);

  const divExport = C.exportCrystalSettings(toDiv.crystals, 'divergent');
  assert.equal(divExport.source, 'divergent_halo.html');
  assert.ok(divExport.crystals.every(c => !('diameterUm' in c)));
  assert.deepEqual(divExport.crystals.map(c => c.zenDist), ['laplace', 'gaussian', 'uniform']);
  assert.deepEqual(divExport.crystals.map(c => c.azDist), ['fixed', 'laplace', 'uniform']);
  assert.equal(divExport.crystals[0].azMean, 137);
  assert.equal(divExport.crystals[1].azStd, 12);
  assert.deepEqual(divExport.crystals[0].lateralFaceDistances, fixture.crystals[0].lateralFaceDistances);
  assert.deepEqual(divExport.crystals[1].lateralFaceDistances, fixture.crystals[1].lateralFaceDistances);

  const backIce = C.importCrystalSettings(divExport, 'ice');
  assert.equal(backIce.skippedGray, 0);
  assert.equal(backIce.crystals.length, 3);
  assert.ok(backIce.crystals.every(c => c.D === 24), 'missing D defaults to 24 on ice');
  assert.deepEqual(backIce.crystals.map(c => C.zenKindOf(c.zenMode, 'ice')), ['laplace', 'gaussian', 'uniform']);
  assert.deepEqual(backIce.crystals.map(c => C.azKindOf(c.azMode, 'ice')), ['fixed', 'laplace', 'uniform']);
  assert.equal(backIce.crystals[0].faceD.length, 8);
  assert.equal(backIce.crystals[1].faceD.length, 20);
  assert.equal(backIce.crystals[0].preset, 'custom');
  assert.equal(backIce.crystals[2].preset, 'random');
});

test('older files and live states without azimuth default to uniform azimuth', () => {
  const oldFile = cloneFixture();
  for (const c of oldFile.crystals) {
    if (c.type === 'gray') continue;
    delete c.azDist; delete c.azMean; delete c.azStd;
  }
  const imported = C.importCrystalSettings(oldFile, 'ice');
  assert.equal(imported.skippedGray, 0);
  assert.deepEqual(imported.crystals.slice(0, 3).map(c => [c.azMode, c.azMean, c.azStd]),
    [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  assert.equal(imported.crystals[3].azMode, 0);
  assert.deepEqual(C.exportCrystalSettings(imported.crystals, 'ice').crystals
    .slice(0, 3).map(c => [c.azDist, c.azMean, c.azStd]),
  [['uniform', 0, 0], ['uniform', 0, 0], ['uniform', 0, 0]]);

  const partial = cloneFixture();
  delete partial.crystals[0].azMean;
  delete partial.crystals[0].azStd;
  const partialImport = C.importCrystalSettings(partial, 'ice');
  assert.deepEqual([partialImport.crystals[0].azMode, partialImport.crystals[0].azMean,
    partialImport.crystals[0].azStd], [1, 0, 0]);

  const live = Object.assign(presetFields('ice', 'plate'), { name: '旧状态', preset: 'custom', D: 24 });
  delete live.azMode; delete live.azMean; delete live.azStd;
  const out = C.exportCrystalSettings([live], 'ice').crystals[0];
  assert.deepEqual([out.azDist, out.azMean, out.azStd], ['uniform', 0, 0]);
});

test('fixed roll round-trips across pages and keeps hidden spread values', () => {
  const fixed = Object.assign(presetFields('ice', 'column'), {
    name: '固定滚转', preset: 'custom', D: 24, rollMode: 3, rollMean: 30, rollStd: 7,
  });
  const file = C.exportCrystalSettings([fixed], 'ice');
  assert.equal(file.crystals[0].rollDist, 'fixed');
  assert.equal(file.crystals[0].rollMean, 30);
  assert.equal(file.crystals[0].rollStd, 7);
  assert.ok(!('rollMode' in file.crystals[0]), 'fixed roll is exported as a semantic kind');
  for (const profile of ['ice', 'divergent']) {
    const back = C.importCrystalSettings(file, profile).crystals[0];
    assert.deepEqual([back.rollMode, back.rollMean, back.rollStd], [3, 30, 7]);
    const again = C.exportCrystalSettings([back], profile).crystals[0];
    assert.deepEqual([again.rollDist, again.rollMean, again.rollStd], ['fixed', 30, 7]);
  }
});

test('stale or invalid live faceD is exported as automatic face distances', () => {
  const stale = Object.assign(presetFields('ice', 'plate'), {
    name: '坏面距', preset: 'custom', D: 24, faceD: new Array(6).fill(0.5),
  });
  const ex = C.exportCrystalSettings([stale], 'ice');
  assert.equal(ex.crystals[0].lateralFaceDistances, null);
  const importBack = C.importCrystalSettings(ex, 'ice').crystals[0];
  assert.equal(importBack.faceD, null);
  assert.equal(C.buildCrystalData(importBack).faceDApplied, false);
});

test('export rejects an invalid live state instead of writing a broken file', () => {
  const badHeight = Object.assign(presetFields('ice', 'column'), { name: '坏高度', preset: 'custom', D: 24, height: 0.0009 });
  assert.throws(() => C.exportCrystalSettings([badHeight], 'ice'), /height 超出允许范围/);
  const badWeight = Object.assign(presetFields('ice', 'column'), { name: '坏权重', preset: 'custom', D: 24, weight: -1 });
  assert.throws(() => C.exportCrystalSettings([badWeight], 'ice'), /权重/);
  const badAz = Object.assign(presetFields('ice', 'column'), { name: '坏方位', preset: 'custom', D: 24, azMode: 9 });
  assert.throws(() => C.exportCrystalSettings([badAz], 'ice'), /方位分布模式/);
  const badRoll = Object.assign(presetFields('ice', 'column'), { name: '坏滚转', preset: 'custom', D: 24, rollMode: 9 });
  assert.throws(() => C.exportCrystalSettings([badRoll], 'ice'), /滚转分布模式/);
  assert.throws(() => C.exportCrystalSettings([], 'ice'), /没有可导出/);
  assert.throws(() => C.exportCrystalSettings([], 'unknown'), /没有可导出/);
});

test('import rejects malformed files with a crystal-indexed reason', () => {
  const cases = [
    [d => { d.format = 'other'; }, /format/, 'ice'],
    [d => { d.version = 2; }, /版本/, 'ice'],
    [d => { d.version = '1'; }, /版本/, 'ice'],
    [d => { d.crystals = []; }, /没有冰晶/, 'ice'],
    [d => { d.crystals = {}; }, /crystals 数组/, 'ice'],
    [d => { d.crystals[0].type = 'triangle'; }, /未知类型/, 'ice'],
    [d => { d.crystals[0].height = 100; }, /height.*范围/, 'ice'],
    [d => { d.crystals[0].height = 0.0009; }, /height.*范围/, 'ice'],
    [d => { d.crystals[0].zenStd = 91; }, /zenStd.*范围/, 'ice'],
    [d => { d.crystals[0].zenMean = 181; }, /zenMean.*范围/, 'ice'],
    [d => { d.crystals[0].azStd = 91; }, /azStd.*范围/, 'ice'],
    [d => { d.crystals[0].azMean = 361; }, /azMean.*范围/, 'ice'],
    [d => { d.crystals[0].azMean = -1; }, /azMean.*范围/, 'ice'],
    [d => { d.crystals[0].rollMean = 361; }, /rollMean.*范围/, 'ice'],
    [d => { d.crystals[0].rollStd = 91; }, /rollStd.*范围/, 'ice'],
    [d => { d.crystals[0].wedge = 90; }, /wedge.*范围/, 'ice'],
    [d => { d.crystals[0].zenDist = 'weird'; }, /zenDist/, 'ice'],
    [d => { d.crystals[0].azDist = 'weird'; }, /azDist/, 'ice'],
    [d => { d.crystals[0].rollDist = 'weird'; }, /rollDist/, 'ice'],
    [d => { d.crystals[0].lateralFaceDistances = d.crystals[0].lateralFaceDistances.slice(0, 5); }, /6 个侧面距离/, 'ice'],
    [d => { d.crystals[0].lateralFaceDistances[0] = -1; }, /大于 0\.001/, 'ice'],
    [d => { d.crystals[0].lateralFaceDistances[0] = 1e6; }, /无法构成立体形状|过大/, 'ice'],
    [d => { d.crystals[0].name = 42; }, /name 必须是字符串/, 'ice'],
    [d => { d.crystals[0].weight = -1; }, /weight 必须是非负有限数字/, 'ice'],
    [d => { d.crystals = [{ name: 'g', weight: 1, type: 'gray', grayG: 0.2 }]; }, /没有可导入.*灰体/, 'divergent'],
  ];
  for (const [mutate, re, profile] of cases) {
    const data = cloneFixture();
    mutate(data);
    assert.throws(() => C.importCrystalSettings(data, profile), re, 'expected rejection: ' + re);
  }
});

test('import never mutates the parsed input', () => {
  const frozen = cloneFixture();
  (function freeze(o) {
    if (o && typeof o === 'object') {
      Object.freeze(o);
      for (const k of Object.keys(o)) freeze(o[k]);
    }
  })(frozen);
  assert.doesNotThrow(() => C.importCrystalSettings(frozen, 'ice'));
  const before = JSON.stringify(frozen);
  assert.throws(() => C.importCrystalSettings(Object.assign({}, frozen, { format: 'bad' }), 'ice'), /format/);
  assert.equal(JSON.stringify(frozen), before);
});

test('a gray-only file imports on ice but is fully skipped on divergent', () => {
  const file = {
    format: 'halo-crystals', version: 1,
    crystals: [{ name: '灰', weight: 2, type: 'gray', grayG: 0.3 }],
  };
  const ice = C.importCrystalSettings(file, 'ice');
  assert.equal(ice.skippedGray, 0);
  assert.equal(ice.crystals.length, 1);
  assert.equal(ice.crystals[0].type, 2);
  assert.equal(ice.crystals[0].grayG, 0.3);
  assert.equal(ice.crystals[0].D, 24);
  assert.equal(C.buildCrystalData(ice.crystals[0]).faceCount, 0);
  assert.throws(() => C.importCrystalSettings(file, 'divergent'), /灰体/);
});
