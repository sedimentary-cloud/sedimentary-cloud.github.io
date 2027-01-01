// Source contracts: both pages consume the shared crystal model and kernel, and
// expose the same crystal-settings export/import entry points.
// Run with: node --test "tests/halo/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ice = readFileSync(new URL('../../ice_halo.html', import.meta.url), 'utf8');
const divergent = readFileSync(new URL('../../divergent_halo.html', import.meta.url), 'utf8');
const pages = [['ice', ice], ['divergent', divergent]];

test('both pages load the shared crystal and kernel modules', () => {
  for (const [name, src] of pages) {
    assert.match(src, /<script src="assets\/halo\/crystal\.js"><\/script>/, name + ' loads crystal.js');
    assert.match(src, /<script src="assets\/halo\/kernel\.js"><\/script>/, name + ' loads kernel.js');
    assert.ok(src.indexOf('assets/halo/crystal.js') < src.indexOf('assets/halo/kernel.js'),
      name + ': crystal.js must load before kernel.js');
  }
  assert.ok(ice.indexOf('assets/halo/kernel.js') < ice.indexOf('id="cpuSrc"'));
  assert.ok(ice.indexOf('assets/halo/kernel.js') < ice.indexOf('id="pgomCore"'));
  assert.ok(divergent.indexOf('assets/halo/kernel.js') < divergent.indexOf('id="kernPlace"'));
});

test('page-local copies of geometry, presets, orientation metadata and the shared kernel are gone', () => {
  for (const [name, src] of pages) {
    assert.ok(!src.includes('id="kernShared"'), name + ' still has inline kernShared');
    assert.ok(!/\bfunc kTraceCrystal\(/.test(src), name + ' still defines the shared kernel inline');
    assert.ok(!/\bfunc kSampleRoll\(|\bfunc kSampleZenL\(/.test(src), name + ' still defines orientation samplers inline');
    assert.ok(!/function\s+kTraceCrystal\s*\(/.test(src), name + ' has a JS copy of kTraceCrystal');
    assert.ok(!/function\s+polyFromPlanes\s*\(/.test(src), name + ' re-implements polyFromPlanes');
    assert.ok(!/function\s+polyFaceArea\s*\(/.test(src), name + ' re-implements polyFaceArea');
    assert.ok(!/function\s+deriveFaceCaps\s*\(/.test(src), name + ' re-implements deriveFaceCaps');
    assert.ok(!src.includes('buildZenLut'), name + ' still has the old zenith LUT');
    assert.ok(!src.includes('uZenLut') && !src.includes('uZenTheta'), name + ' still uploads old LUT uniforms');
    assert.ok(!src.includes('0.4636*zenStd'), name + ' still hard-codes the old zenith Laplace scale');
    assert.ok(!/function\s+sampleTrap\s*\(|vec3 sampleTrap\s*\(/.test(src), name + ' still has the dead sampleTrap helper');
  }
  // The old orientation preset tables were page-local.
  assert.ok(!/const ORIENT_PRESETS = \{/.test(ice));
  assert.ok(!/const ORIENT_PRESETS = \{/.test(divergent));
  assert.ok(!/const ORIENT_PRESETS = \{[^}]*zenMode:/.test(ice));
});

test('both pages build geometry and presets through HaloCrystal', () => {
  assert.match(ice, /function buildShapeFor\(c\)\{ return HaloCrystal\.buildCrystalData\(c\); \}/);
  assert.match(divergent, /function buildCrystalData\(c\)\{ return HaloCrystal\.buildCrystalData\(c\); \}/);
  assert.match(ice, /const ORIENT_PRESETS = HaloCrystal\.presets\('ice'\);/);
  assert.match(divergent, /const ORIENT_PRESETS = HaloCrystal\.presets\('divergent'\);/);
  for (const [name, src] of pages) {
    const profile = name === 'ice' ? 'ice' : 'divergent';
    assert.ok(src.includes("HaloCrystal.zenOptions('" + profile + "')"), name + ' uses shared zenith options');
    assert.ok(src.includes("HaloCrystal.rollOptions('" + profile + "')"), name + ' uses shared roll options');
    assert.ok(src.includes('HaloCrystal.zenTagLabel(HaloCrystal.zenKindOf('), name + ' uses shared list tags');
    assert.ok(src.includes("HaloCrystal.presets('" + profile + "')"));
  }
  // Interface wrappers are the only page-local geometry functions with these names.
  assert.match(ice, /const \{ polyFromPlanes, polyFaceArea \} = HaloCrystal;/);
  assert.match(divergent, /const \{ polyFromPlanes, polyFaceArea \} = HaloCrystal;/);
});

test('both pages call the shared kernel from GPU and CPU workers', () => {
  assert.ok(ice.includes('HaloKernel.traceGlsl'), 'ice GPU shader embeds the shared GLSL');
  assert.ok(ice.includes('HaloKernel.traceJs'), 'ice CPU worker embeds the shared JS');
  assert.ok(ice.includes('HaloCrystal.ZEN_LAPLACE_SCALE'), 'ice passes the shared Laplace scale');
  assert.ok(divergent.includes('HaloKernel.traceSrc'));
  assert.ok(divergent.includes('const kernelToJS = HaloKernel.kernelToJS;'));
  assert.ok(divergent.includes('const kernelToGLSL = HaloKernel.kernelToGLSL;'));
  assert.match(divergent, /const ZEN_LAPLACE_SCALE = HaloCrystal\.ZEN_LAPLACE_SCALE;/);
  // ice uses 2=Laplace/3=Gaussian historically, so it must map to the kernel's
  // canonical numbering.  divergent's page numbering already is canonical.
  assert.ok(ice.includes('HaloCrystal.canonicalZenMode'), 'ice maps page zenith modes to canonical modes');
  for (const [name, src] of pages) {
    assert.ok(src.includes('HaloCrystal.ZEN_LAPLACE_SCALE'), name + ' uses the unified Laplace scale');
  }
});

test('shared height/sigma controls replace the divergent-only ranges', () => {
  for (const [name, src] of pages) {
    assert.ok(src.includes('HaloCrystal.heightToT'), name + ' uses the shared log height mapping');
    assert.ok(src.includes('HaloCrystal.tToHeight'), name + ' uses the shared inverse height mapping');
    assert.ok(src.includes('HaloCrystal.zenStdUiMax'), name + ' uses the shared sigma range');
    assert.ok(src.includes('HaloCrystal.LIMITS.heightMin'), name + ' uses the shared height minimum');
    assert.ok(src.includes('HaloCrystal.LIMITS.heightMax'), name + ' uses the shared height maximum');
  }
  assert.ok(!/slider\(cShape,'高\/宽比'/.test(divergent), 'divergent old linear height slider is gone');
  assert.ok(!divergent.includes('高/宽比 L/D'), 'divergent face-distance hint uses the unified L/D label');
  // The PGOM panel keeps its own documented range; unifying the geometry slider
  // must not silently change it.
  assert.ok(ice.includes('id="pgAspect" min="0" max="1" step="0.000001"'), 'PGOM aspect slider unchanged');
  assert.ok(ice.includes('title="范围为 0.02–20，对数刻度，显示到 4 位小数"'), 'PGOM aspect range still 0.02–20');
});

test('both pages expose the same export/import controls and shared codec calls', () => {
  for (const [name, src] of pages) {
    assert.ok(src.includes('id="btnCryExport"'), name + ' export button');
    assert.ok(src.includes('id="btnCryImport"'), name + ' import button');
    assert.ok(src.includes('id="fileCryImport"'), name + ' hidden file input');
    assert.ok(src.includes('accept=".json,application/json"'), name + ' file input accepts JSON');
    assert.ok(src.includes('id="cryIOStatus" role="status" aria-live="polite"'), name + ' accessible status line');
    assert.ok(src.includes("HaloCrystal.exportCrystalSettings(state.crystals, 'ice')") ||
              src.includes("HaloCrystal.exportCrystalSettings(state.crystals, 'divergent')"), name + ' exports via shared codec');
    assert.ok(src.includes("HaloCrystal.importCrystalSettings(data, 'ice')") ||
              src.includes("HaloCrystal.importCrystalSettings(data, 'divergent')"), name + ' imports via shared codec');
    assert.ok(src.includes("a.download='halo_crystals.json'"), name + ' download filename');
    assert.ok(src.includes('if(f.size > 8*1024*1024)'), name + ' file size limit');
    assert.ok(src.includes('fileInput.value=\'\''), name + ' file input reset allows re-import');
  }
  assert.ok(divergent.includes("if(typeof OMSTOOL!=='undefined' && OMSTOOL) return;"), 'OMSTOOL guard');
  assert.ok(divergent.includes('跳过 '), 'divergent reports skipped gray crystals');
  assert.ok(divergent.includes('diameterUm 仅冰晕页使用，已忽略'), 'divergent reports ignored PGOM diameter');
  assert.ok(ice.includes('state.crystals=res.crystals;'), 'ice import replaces the crystal list');
  assert.ok(divergent.includes('state.crystals=res.crystals;'), 'divergent import replaces the crystal list');
  assert.ok(divergent.includes("endEdit('导入冰晶设置')"), 'divergent import participates in undo');
});
