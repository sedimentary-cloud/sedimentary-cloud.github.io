// Rainbow camera interactions: drag-to-look, wheel FOV zoom, and reset.
// Run with: node --test "tests/rainbow/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const rainbow = readFileSync(new URL('../../rainbow.html', import.meta.url), 'utf8');

test('rainbow camera controls cover the full sphere with fine drag steps', () => {
  assert.match(rainbow, /id="camAlt" min="-90" max="90" step="0\.1" value="-25"/);
  assert.match(rainbow, /id="camAz" min="-180" max="180" step="0\.1" value="180"/);
  assert.match(rainbow, /id="fov" min="30" max="170" step="1" value="135"/,
    'rainbow keeps its existing 30–170 FOV range');
  assert.ok(rainbow.includes('id="view" width="512" height="512" title="拖动转视角，滚轮缩放视场，双击回正"'));
});

test('rainbow wheel FOV helper zooms in/out and clamps at 30–170 degrees', () => {
  const start = rainbow.indexOf('const RAINBOW_FOV_MIN = 30');
  const end = rainbow.indexOf('function resetRainbowCamera(', start);
  assert.ok(start > 0 && end > start, 'wheel FOV helper exists');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    rainbow.slice(start, end) + `\nglobalThis.__fov=[
      nextWheelFov(135,-100,0,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX),
      nextWheelFov(135,100,0,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX),
      nextWheelFov(30,-100,0,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX),
      nextWheelFov(170,100,0,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX),
      nextWheelFov(31,-100,0,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX),
      nextWheelFov(120,-1,1,RAINBOW_FOV_MIN,RAINBOW_FOV_MAX)
    ];`,
    sandbox,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.__fov)), [122, 150, 30, 170, 30, 116]);
});

test('rainbow azimuth wrapping keeps the complete circle in signed bounds', () => {
  const start = rainbow.indexOf('function wrapCamAz(');
  const end = rainbow.indexOf('function syncCameraUi(', start);
  assert.ok(start > 0 && end > start, 'camera azimuth wrapper exists');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    rainbow.slice(start, end) + '\nglobalThis.__az=[wrapCamAz(0),wrapCamAz(180),wrapCamAz(181),wrapCamAz(-181),wrapCamAz(540),wrapCamAz(-540)];',
    sandbox,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.__az)), [0, 180, -179, 179, 180, 180]);
});

test('rainbow drag and wheel interactions update the camera and restart the render', () => {
  assert.ok(rainbow.includes("view.addEventListener('pointerdown'"));
  assert.ok(rainbow.includes("view.addEventListener('pointermove'"));
  assert.ok(rainbow.includes("view.addEventListener('wheel'"));
  assert.ok(rainbow.includes('const k = state.fov / side;'),
    'drag sensitivity follows the current FOV and square image size');
  assert.ok(rainbow.includes('state.camAz = wrapCamAz(state.camAz + dx * k);'),
    'horizontal drag increases camera azimuth when dragging right');
  assert.ok(rainbow.includes('state.camAlt = Math.max(-90, Math.min(90, state.camAlt + dy * k));'),
    'vertical drag follows the pointer and clamps at both poles');
  assert.ok(rainbow.includes('syncCameraUi();') && rainbow.includes('scheduleLookRestart();'),
    'drag synchronizes the sliders and requests a throttled restart');
  assert.ok(rainbow.includes("view.addEventListener('dblclick'") && rainbow.includes('resetRainbowCamera()'),
    'double-click resets the default camera');
  assert.ok(rainbow.includes('FOV_WHEEL_ZOOM_RATE') && rainbow.includes('{passive:false}') &&
            rainbow.includes('e.preventDefault()'),
  'wheel FOV zoom consumes the event without scrolling the page');
  assert.ok(rainbow.includes("view.addEventListener('wheel', e=>{") &&
            rainbow.includes('nextWheelFov(state.fov, e.deltaY, e.deltaMode, RAINBOW_FOV_MIN, RAINBOW_FOV_MAX)'),
  'wheel zoom is wired to the rainbow FOV range');
  assert.ok(rainbow.includes('if(state.running){ stopRender(); startRender(); }'),
    'interaction restarts go through the existing render lifecycle');
});
