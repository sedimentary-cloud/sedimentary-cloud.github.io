// Source contracts: both pages consume the shared crystal model and kernel, and
// expose the same crystal-settings export/import entry points.
// Run with: node --test "tests/halo/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ice = readFileSync(new URL('../../ice_halo.html', import.meta.url), 'utf8');
const divergent = readFileSync(new URL('../../divergent_halo.html', import.meta.url), 'utf8');
const pages = [['ice', ice], ['divergent', divergent]];

function loadPgomCore() {
  const match = ice.match(/<script id="pgomCore">([\s\S]*?)<\/script>/);
  assert.ok(match, 'PGOM core is embedded in ice_halo');
  const sandbox = { window: {}, console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(match[1], sandbox);
  return sandbox.window.PGOM;
}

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
    assert.ok(src.includes("HaloCrystal.azOptions('" + profile + "')"), name + ' uses shared azimuth options');
    assert.ok(src.includes("HaloCrystal.rollOptions('" + profile + "')"), name + ' uses shared roll options');
    assert.ok(src.includes('HaloCrystal.zenTagLabel(HaloCrystal.zenKindOf('), name + ' uses shared list tags');
    assert.ok(src.includes('HaloCrystal.azTagLabel(HaloCrystal.azKindOf('), name + ' reports shared azimuth tags');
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
  assert.ok(ice.includes('HaloCrystal.canonicalAzMode'), 'ice also maps page azimuth modes for trace');
  for (const [name, src] of pages) {
    assert.ok(src.includes('HaloCrystal.ZEN_LAPLACE_SCALE'), name + ' uses the unified Laplace scale');
    assert.ok(src.includes('uAzMode, uAzMean, uAzStd'), name + ' passes azimuth modes through the GPU trace');
    assert.ok(src.includes('azMode, azMean, azStd'), name + ' passes azimuth parameters through the CPU trace');
  }
});

test('both pages expose an independent azimuth distribution with editor controls', () => {
  for (const [name, src] of pages) {
    assert.ok(src.includes("al.textContent='方位分布'"), name + ' has an azimuth distribution row');
    assert.ok(src.includes("'方位角均值'"), name + ' has an azimuth mean slider');
    assert.ok(src.includes("'方位角 σ（对数）'"), name + ' has an azimuth sigma slider');
    assert.ok(src.includes('c.azMode=Math.max(0,Math.min(3,Number(c.azMode)||0))'),
      name + ' clamps the azimuth mode before editing');
    assert.ok(src.includes('if(c.azMode>=2 && !(c.azStd>0)) c.azStd=1;'),
      name + ' initializes a positive spread for Gaussian/Laplace azimuth');
    for (const uniform of ['uAzMode', 'uAzMean', 'uAzStd']) {
      assert.ok(src.includes(uniform), name + ' declares/uploads ' + uniform);
    }
    assert.ok(src.includes('azMode:'), name + ' carries azimuth through its CPU crystal config');
    assert.ok(src.includes('azMean:'), name + ' carries the azimuth mean through its CPU crystal config');
    assert.ok(src.includes('azStd:'), name + ' carries the azimuth spread through its CPU crystal config');
  }
  const divPreview = divergent.slice(divergent.indexOf('function rebuildPreviewGeometry(){'),
    divergent.indexOf('// ================= §5 GUI'));
  assert.ok(divPreview.includes('const cp=Math.cos(phi), sp=Math.sin(phi);'),
    'divergent preview rotates with the selected azimuth');
  assert.ok(divPreview.includes('const {zen, az: phi, roll}=previewOrientation();'));
});

test('both pages offer fixed roll with mean-only editor semantics', () => {
  for (const [name, src] of pages) {
    const profile = name === 'ice' ? 'ice' : 'divergent';
    assert.ok(src.includes("const kind=HaloCrystal.rollKindOf(c.rollMode,'" + profile + "');"),
      name + ' classifies the selected roll mode semantically');
    assert.ok(src.includes("kind==='gaussian'||kind==='laplace'"),
      name + ' only initializes/shows roll sigma for spreading distributions');
  }
});

test('PGOM applies azimuth only when the selected distribution is non-uniform', () => {
  const P = loadPgomCore();
  const DEG = Math.PI / 180;
  const base = {
    name: 't', weight: 1, aspect: 1, D: 24, type: 0, upper: 0.3, lower: 0.3, wedge: 28,
    zenMode: 1, zenMean: 40, zenStd: 0, rollMode: 0, rollMean: 0, rollStd: 0,
  };
  const plan = (az, n = 128) => P.buildOrientationPlan({
    D: 24, orientationSamples: n, orientations: [Object.assign({}, base, az)],
  }).samples.map(s => s.phi);
  const stats = values => {
    const mean = values.reduce((a, v) => a + v, 0) / values.length;
    return { mean, std: Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length) };
  };
  const oldPlan = plan({});
  const uniform = plan({ azMode: 0, azMean: 0, azStd: 0 });
  assert.equal(JSON.stringify(oldPlan), JSON.stringify(uniform), 'missing azimuth keeps the old uniform plan');
  assert.ok(Math.max(...oldPlan) - Math.min(...oldPlan) > 3, 'uniform azimuth spans the full circle');

  const fixed = plan({ azMode: 1, azMean: 137, azStd: 0 });
  assert.ok(fixed.every(v => Math.abs(v - 137 * DEG) < 1e-12), 'fixed azimuth returns its mean');

  const gaussian = stats(plan({ azMode: 2, azMean: 180, azStd: 8 }, 1024));
  assert.ok(Math.abs(gaussian.mean / DEG - 180) < 0.1, 'Gaussian azimuth mean');
  assert.ok(Math.abs(gaussian.std / DEG - 8) < 0.4, 'Gaussian azimuth sigma');
  const laplace = stats(plan({ azMode: 3, azMean: 180, azStd: 12 }, 1024));
  assert.ok(Math.abs(laplace.mean / DEG - 180) < 0.1, 'Laplace azimuth mean');
  assert.ok(Math.abs(laplace.std / DEG - 12) < 0.5, 'Laplace azimuth sigma');

  const iso = orientations => P.orientationIsotropic({ orientations });
  const mirror = orientations => P.orientationMirrorSymmetric({ orientations });
  const at = extra => Object.assign({ weight: 1, zenMode: 0, rollMode: 0 }, extra);
  assert.equal(iso([at({})]), true, 'missing azimuth preserves legacy isotropy');
  assert.equal(iso([at({ azMode: 0 })]), true);
  assert.equal(iso([at({ azMode: 1 })]), false, 'non-uniform azimuth is not isotropic');
  assert.equal(mirror([at({})]), true, 'uniform azimuth keeps mirror symmetry available');
  assert.equal(mirror([at({ azMode: 2 })]), false, 'non-uniform azimuth disables mirror symmetry');
});

test('PGOM fixed roll is discrete and mirror-symmetric only about 30-degree centers', () => {
  const P = loadPgomCore();
  const DEG = Math.PI / 180;
  const base = {
    name: 't', weight: 1, aspect: 1, D: 24, type: 0, upper: 0.3, lower: 0.3, wedge: 28,
    zenMode: 1, zenMean: 40, zenStd: 0, azMode: 0, azMean: 0, azStd: 0,
  };
  const plan = roll => P.buildOrientationPlan({
    D: 24, orientationSamples: 32, orientations: [Object.assign({}, base, roll)],
  }).samples.map(s => s.roll);
  const fixed = plan({ rollMode: 3, rollMean: 30, rollStd: 7 });
  assert.ok(fixed.every(v => Math.abs(v - 30 * DEG) < 1e-12),
    'fixed roll ignores sigma/random draws and returns its mean');
  const sample = P.sampleRollRad(3, 390, 60, 0.13, 0.77);
  assert.ok(Math.abs(sample - 30 * DEG) < 1e-12, 'fixed roll folds through the 60-degree crystal symmetry');

  const mirror = roll => P.orientationMirrorSymmetric({ orientations: [Object.assign({ weight: 1 }, roll)] });
  assert.equal(mirror({ zenMode: 0, azMode: 0, rollMode: 3, rollMean: 30 }), true);
  assert.equal(mirror({ zenMode: 0, azMode: 0, rollMode: 3, rollMean: 90 }), true);
  assert.equal(mirror({ zenMode: 0, azMode: 0, rollMode: 3, rollMean: 10 }), false);
  assert.equal(P.orientationIsotropic({ orientations: [Object.assign({ weight: 1 }, base,
    { zenMode: 0, rollMode: 3, rollMean: 30 })] }), false,
  'fixed roll is not an isotropic orientation average');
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

test('both pages expose logarithmic 0–90 spread sliders and linear 0–360 angle means', () => {
  for (const [name, src] of pages) {
    assert.ok(src.includes("'天顶角 σ（对数）','zenStd',0.01,HaloCrystal.zenStdUiMax(c.preset,c.zenStd)"),
      name + ' zenith sigma uses the shared logarithmic 0–90 range');
    assert.ok(src.includes("'方位角 σ（对数）','azStd',0.01,90"),
      name + ' azimuth sigma is logarithmic through 90°');
    assert.ok(src.includes("'滚转 σ（对数）','rollStd',0.01,90"),
      name + ' roll sigma is logarithmic through 90°');
    assert.ok(src.includes("'方位角均值','azMean',0,360,1"),
      name + ' azimuth mean spans the full 0–360° linearly');
    assert.ok(src.includes("'滚转均值','rollMean',0,360,1"),
      name + ' roll mean spans the full 0–360° linearly');
    assert.ok(src.includes("'天顶角均值','zenMean',0,180,1"),
      name + ' zenith mean remains on its physical 0–180° range');
  }
});

test('PGOM diameter has a single population-bound editor', () => {
  assert.ok(!/\bpgD\b/.test(ice), 'the standalone PGOM D control and all its readers/writers are gone');
  assert.ok(!ice.includes('id="pgDRow"') && !ice.includes('id="pgDHint"'), 'no orphaned PGOM D row/hint');
  assert.ok(ice.includes("dInp.id='cryD';"), 'per-crystal D editor remains');
  assert.ok(ice.includes('外接圆直径 D（PGOM）'), 'per-crystal D label remains');
  assert.ok(ice.includes('D 仅用于 PGOM：固定取向取当前选中冰晶，列表平均逐颗取 D。'),
    'the per-crystal D note explains the single source and fixed-mode selection');
  assert.ok(ice.includes("const dInp=crySlider(cShape,'外接圆直径 D（PGOM）','D',dMin,dMax,1,c"),
    'the per-crystal D slider uses the shared bounds');
  assert.ok(ice.includes("const dMin=HaloCrystal.LIMITS.diameterMin, dMax=HaloCrystal.LIMITS.diameterMax;"),
    'the D editor takes its bounds from the shared model');
  assert.ok(ice.includes("dInp.title='PGOM 外接圆直径范围 '+dMin+'–'+dMax+' µm';"),
    'the D editor exposes the available range');
  assert.ok(ice.includes('Math.max(HaloCrystal.LIMITS.diameterMin, Math.min(HaloCrystal.LIMITS.diameterMax, d))') &&
            ice.includes('const D=Math.max(HaloCrystal.LIMITS.diameterMin,Math.min(HaloCrystal.LIMITS.diameterMax,listD));'),
  'fixed/list PGOM reads and auto sampling use the same 1–200 µm bounds');
  assert.ok(!ice.includes('Math.max(4, Math.min(200, d))') &&
            !ice.includes('const D=Math.max(4,Math.min(200,listD));'),
  'old 4 µm hard-coded clamps are gone');
  assert.ok(!divergent.includes('diameterMin'), 'divergent still ignores PGOM diameter bounds');
  assert.ok(!ice.includes('id="pgDNote"'), 'the PGOM panel does not repeat the D explanation');
  assert.ok(ice.includes('sig+=\'|D\'+fixedCrystalD();'), 'fixed host signature tracks the selected crystal D');
  assert.ok(ice.includes('D:list?listD:fixedCrystalD(),'), 'fixed readParams uses the selected crystal D');
  assert.ok(!ice.includes('dInp.hidden=!useList') && !ice.includes("E('cryD').hidden=!list"),
    'per-crystal D is visible in every PGOM sampling mode');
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

test('PGOM calculation progress text sits above its compute button', () => {
  const stats = ice.indexOf('id="pgomStats"');
  const button = ice.indexOf('id="pgomOpen"');
  assert.ok(stats > 0 && button > 0, 'progress text and compute button exist');
  assert.ok(stats < button, 'progress/status text must appear above the PGOM compute button');
});

test('PGOM results and percentage progress use the action bar', () => {
  assert.ok(!ice.includes('body.pgomMode #stat{display:none}'), 'action-bar status must be visible in PGOM mode');
  assert.match(ice, /function setStatus\(html, plain\)\{\s*const el=E\('stat'\);/);
  const progressFn = ice.slice(ice.indexOf('function setProgress(html){'), ice.indexOf('function showProgress(html){'));
  assert.ok(progressFn.includes("E('pgomStats')"), 'the panel progress line is still updated');
  assert.ok(progressFn.includes("E('stat')"), 'percentage progress is mirrored to the action bar');
  assert.ok(ice.includes('function showProgress(html){ setProgress(html); }'),
    'in-progress messages go through setProgress');
  assert.ok(ice.includes('setStatus(statusForResult(r)'), 'the result summary is written to the action bar');
  assert.ok(ice.includes("setProgress('')"), 'transient progress is cleared when a result or error lands');
  assert.ok(ice.includes('#pgomStats:empty{display:none}'), 'the panel progress line hides when idle');
  assert.match(ice, /if\(!window\.__pgomActive\) \$\('stat'\)\.innerHTML = `采样/,
    'geometry async status writes cannot overwrite the PGOM status');
});

test('ice_halo uses two columns when the square stage leaves room', () => {
  assert.ok(ice.includes('--ui-panel-w:clamp(380px, calc(100vw - 100vh), 860px)'),
    'the panel takes the width beyond a full-height square stage');
  assert.ok(ice.includes('<div class="sideCol sideInputs">'), 'inputs column exists');
  assert.ok(ice.includes('<div class="sideCol sideOptics">'), 'optics/output column exists');
  assert.ok(ice.includes('@container (min-width:460px)'), 'wide panels become two columns');
  assert.ok(ice.includes('@container (max-width:300px)'), 'narrow columns get compact adaptations');
  assert.ok(ice.includes('container-type:inline-size'));
});

test('verbose PGOM documentation is removed from the rendered UI', () => {
  for (const marker of [
    'class="pgScope"', 'class="pgLead"', 'class="pgShare"', 'id="pgDNote"',
    'id="pgOrientHint"', 'id="pgCameraOnlyNote"', 'id="pgomModel"',
  ]) {
    assert.ok(!ice.includes(marker), marker + ' should be gone');
  }
});

test('ice_halo groups share one box component regardless of collapsibility', () => {
  // Static groups use div.groupBox, folds use details.groupBox; neither should
  // fall back to the shared theme's .card or the older .sub component.
  assert.ok(ice.includes('<div class="groupBox">'), 'static groups use groupBox');
  assert.ok(ice.includes('<details class="groupBox"'), 'collapsible groups use groupBox');
  assert.ok(ice.includes('<details class="groupBox exportGroup"'), 'export groups reuse the same shell');
  assert.ok(!/class="(?:card|cardT|sub|exportCard)(?:\s|")/.test(ice),
    'legacy card/sub markup is gone');
  assert.ok(!ice.includes('details.sub') && !ice.includes('exportCard'),
    'legacy card/sub selectors are gone');
  assert.ok(ice.includes('function staticGroup(parent, title)'));
  assert.ok(ice.includes('function foldGroup(parent, title)'));
  assert.match(ice, /\.groupBox\{[^}]*border-radius:var\(--ui-radius-lg\)[^}]*background:rgba\(10,18,29,\.5\)/,
    'group surfaces share radius and fill');
  assert.match(ice, /\.groupBox>summary,\.groupTitle\{[^}]*font:500 10px\/1\.35 var\(--ui-font-mono\)/,
    'static and fold headings share typography');
  assert.ok(ice.includes('details.groupBox:not([open])>.groupBody{display:none}'));
});

test('PGOM orientation samples can be set down to one', () => {
  assert.ok(ice.includes('id="pgOrientSamples" min="1" max="65536" step="1"'),
    'the exact sample field accepts every integer from one up');
  assert.ok(ice.includes('id="pgOrientSlider" min="0" max="16"'),
    'the log slider starts at log2(1)');
  assert.ok(ice.includes('<span>1</span><span>256</span><span>4k</span><span>64k</span>'),
    'the scale starts at one');
  assert.ok(ice.includes('const ORIENT_MIN=1, ORIENT_MAX=65536;'),
    'the model clamp allows one orientation');
  assert.ok(ice.includes('orientationSamples:list?Math.max(ORIENT_MIN'),
    'PGOM parameters honor the one-sample minimum');
  assert.ok(ice.includes('const requested=Math.max(1,Math.min(65536,Math.floor(Number(params.orientationSamples)||16)));'),
    'the PGOM core accepts a single orientation');
});

test('ice_halo keeps the crystal preview in PGOM and keeps it live', () => {
  assert.ok(!ice.includes('body.pgomMode #crystalPrev'), 'the PGOM mode must not hide the preview');
  assert.ok(ice.includes('body.pgomMode #rowSunDia,body.pgomMode #sDia,body.pgomMode #srcSpecNote{display:none!important}'),
    'PGOM-only hidden controls remain hidden');
  assert.ok(ice.includes("? '物理光学列表选中冰晶的三维预览'"),
    'the PGOM preview stays tied to the shared list selection');
  assert.ok(!ice.includes('pgomFixedPreviewParams'),
    'PGOM fixed orientation params do not replace the shared-list preview');
  assert.ok(ice.split('refreshCrystalPreview();').length - 1 >= 2,
    'entering and leaving PGOM both refresh the preview');
});

test('ice camera altitude and FOV controls cover the poles and narrow fields', () => {
  assert.ok(ice.includes('id="sCamAlt" min="-90" max="90" step="0.1"'),
    'geometry camera altitude allows straight up and down');
  assert.ok(ice.includes('id="pgCamAlt" min="-90" max="90" step="0.1"'),
    'PGOM camera altitude matches the geometry range');
  assert.ok(ice.includes('id="sFov" min="3" max="180" step="1"'),
    'geometry FOV goes down to 3 degrees');
  assert.ok(ice.includes('id="pgFov" min="3" max="170" step="1"'),
    'PGOM camera FOV goes down to 3 degrees');
  assert.ok(ice.includes('const alt = Math.max(-90, Math.min(90, state.camAlt + dy*k));'),
    'canvas look-drag clamps at the same poles');
  assert.ok(ice.includes('const fov=Math.max(3,Math.min(170,Number.isFinite(params.fov)?Number(params.fov):120));'),
    'PGOM camera directions accept a 3 degree field');
  assert.equal((ice.match(/const fov=Math\.max\(3,Math\.min\(170,cameraSampled/g) || []).length, 2,
    'both PGOM sky render paths accept a 3 degree field');
  assert.ok(ice.includes('const urlRangeBounds={fov:[3,180],camAlt:[-90,90],alt:[-90,90]};'),
    'shared-view URL overrides clamp to the new ranges');
});

test('ice sun altitude spans the full sky', () => {
  assert.ok(ice.includes('id="sAlt" min="-90" max="90" step="0.5" value="20"'),
    'the sun altitude slider allows the nadir and zenith');
  assert.ok(ice.includes("bindRange('sAlt','alt', v=>v.toFixed(1)+'°', ()=>{ state.camAlt = state.alt;"),
    'moving the sun still shares its altitude with the geometry camera');
  assert.ok(ice.includes('sunAltDeg:hcam.sunAlt'), 'PGOM receives the shared sun altitude');
  assert.ok(ice.includes('alt:[-90,90]'), 'shared-view URL sun overrides clamp to ±90 degrees');
});

test('ice camera altitude/azimuth sliders and numeric fields stay in sync', () => {
  for (const [rangeId, numberId, min, max] of [
    ['sCamAlt', 'vCamAlt', -90, 90],
    ['sCamAz', 'vCamAz', -180, 180],
    ['pgCamAlt', 'pgVCamAlt', -90, 90],
    ['pgCamAz', 'pgVCamAz', -180, 180],
  ]) {
    assert.ok(ice.includes(`id="${numberId}" min="${min}" max="${max}" step="0.1"`),
      numberId + ' is a numeric camera angle field with the same bounds');
    assert.ok(ice.includes(`id="${rangeId}" min="${min}" max="${max}" step="0.1"`),
      rangeId + ' is a matching fine-step slider');
    assert.ok(ice.includes(`bindAngleNumber('${numberId}','${rangeId}',${min},${max})`),
      rangeId + ' and its numeric field are linked');
  }
  assert.ok(ice.includes("bindRange('sAlt','alt', v=>v.toFixed(1)+'°', ()=>{ state.camAlt = state.alt;"),
    'sun altitude still mirrors into the numeric camera altitude field');
});

test('ice offers FOV-adaptive celestial guides and FOV-scaled look drag', () => {
  assert.ok(ice.includes('<canvas id="skyGuide" aria-hidden="true"></canvas>'), 'guide overlay canvas exists');
  assert.ok(ice.includes('#skyGuide{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none}'),
    'the guide layer is a non-interactive overlay');
  assert.ok(ice.includes('id="skyGridChk"') && ice.includes('id="pgSkyGridChk"'),
    'geometry and PGOM sky views both expose the toggle');
  assert.ok(ice.includes('const SKY_GUIDE_STEPS=[0.5,1,2,5,10,15,20,30,45,60,90];'),
    'guide spacing has an adaptive step table');
  assert.ok(ice.includes('function skyGuideStep(fov){'), 'the grid spacing is chosen from FOV');
  assert.ok(ice.includes('Math.max(0.25,Math.min(2,step/2))') && ice.includes('Math.max(0.25,Math.min(2,fov/90))'),
    'the grid adapts sampling density to the step and FOV');
  assert.ok(ice.includes('function activeLookFov(){') && ice.includes('return activeLookFov()/side;'),
    'drag sensitivity uses the active FOV');
  assert.ok(ice.includes('const k=lookDragDegPerPx(cv);') && ice.includes('state.camAz + dx*k'),
    'both drag axes use the FOV-scaled step');
  assert.ok(!ice.includes('DRAG_DEG_PER_PX'), 'the old fixed drag rate is gone');
  assert.ok(ice.indexOf('<canvas id="skyGuide"') > ice.indexOf('<canvas id="pgomView"'),
    'the guide is separate from the simulation canvas');
  assert.ok(ice.includes("E('pgomView').toBlob(b=>"),
    'saved PGOM PNGs still come from the pure simulation canvas only');
  assert.ok(ice.includes('(cpuMode ? cpuCanvas : canvas).toBlob(b=>'),
    'geometry screenshots also use only the simulation canvas');
  assert.ok(ice.includes('window.__pgomStageMessage=true;') && ice.includes('window.__pgomStageMessage=false;'),
    'PGOM transient messages hide the guide even when an old result exists');
});

test('ice celestial guide spacing adapts to the selected FOV', () => {
  const start = ice.indexOf('const SKY_GUIDE_STEPS=');
  const end = ice.indexOf('function skyGuideDirection(');
  assert.ok(start > 0 && end > start, 'guide step source exists');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    ice.slice(start, end) + '\nglobalThis.__steps=[3,6,12,20,30,60,90,120,170,180].map(f=>[f,skyGuideStep(f)]);',
    sandbox,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.__steps)), [
    [3, 0.5], [6, 1], [12, 2], [20, 2], [30, 5],
    [60, 10], [90, 15], [120, 20], [170, 30], [180, 30],
  ]);
});

test('ice wheel-FOV step narrows on wheel-up, widens on wheel-down, and clamps', () => {
  const start = ice.indexOf('const FOV_WHEEL_ZOOM_RATE=');
  const end = ice.indexOf('function lookDragDegPerPx(', start);
  assert.ok(start > 0 && end > start, 'wheel FOV helper source exists');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    ice.slice(start, end) + `\nglobalThis.__fov=[
      nextFovForWheel(120,-100,0,3,180),
      nextFovForWheel(120,100,0,3,180),
      nextFovForWheel(3,-100,0,3,180),
      nextFovForWheel(3,100,0,3,180),
      nextFovForWheel(4,-100,0,3,180),
      nextFovForWheel(180,100,0,3,180),
      nextFovForWheel(170,100,0,3,170),
      nextFovForWheel(120,-1,1,3,180)
    ];`,
    sandbox,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.__fov)), [
    108, 133, 3, 4, 3, 180, 170, 116,
  ]);
});

test('ice wires wheel FOV to geometry and PGOM while divergent has no FOV wheel design', () => {
  const start = ice.indexOf('let pgomFovWheelTimer=0;');
  const end = ice.indexOf('// ================= §8b', start);
  assert.ok(start > 0 && end > start, 'wheel FOV bindings exist');
  const wheel = ice.slice(start, end);
  assert.ok(wheel.includes("const el=$('sFov')"), 'geometry uses the shared geometry FOV slider');
  assert.ok(wheel.includes("el.dispatchEvent(new Event('input',{bubbles:true}));"),
    'geometry wheel edits follow the slider input path that invalidates and restarts');
  assert.ok(wheel.includes("const el=$('pgFov')"), 'PGOM uses its own sky-projection FOV');
  assert.ok(wheel.includes("api.result.view!=='sky'"), 'PGOM wheel zoom only applies to sky views');
  assert.ok(wheel.includes("el.dispatchEvent(new Event('input',{bubbles:true}));") &&
            wheel.includes("el.dispatchEvent(new Event('change',{bubbles:true}));"),
  'PGOM wheel edits go through label sync and display-dirty/render handling');
  assert.ok(wheel.includes('live.onViewDragEnd()'),
    'camera-local PGOM maps automatically restart after the wheel settles');
  assert.ok(wheel.includes('},180);'), 'PGOM restart is coalesced after the wheel burst');
  assert.ok(wheel.includes('{passive:false}') && wheel.includes('e.preventDefault()'),
    'wheel zoom consumes the event without scrolling the page');
  assert.ok(wheel.includes('for(const cv of [canvas, cpuCanvas, pgLook]'),
    'wheel zoom covers geometry GPU/CPU and the PGOM canvas');
  for (const marker of ['FOV_WHEEL_ZOOM_RATE', 'nextFovForWheel', 'geometryWheelFov', 'pgomWheelFov']) {
    assert.ok(!divergent.includes(marker), 'divergent must not adopt ice wheel-FOV zoom: ' + marker);
  }
});
