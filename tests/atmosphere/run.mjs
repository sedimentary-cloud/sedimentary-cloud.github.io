#!/usr/bin/env node
/* Atmosphere LUT golden regression.
 *
 * Usage:
 *   node tests/atmosphere/run.mjs
 *   node tests/atmosphere/run.mjs --update
 *   node tests/atmosphere/run.mjs --core=/tools/atmo-old-reference.js
 *
 * The runner is dependency-free: it starts a local static server, launches an
 * installed Chromium/Chrome in headless mode with WebGL2 software rendering,
 * bakes the LUTs through harness.html, and compares sampled pixels with
 * tests/atmosphere/golden.json.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const GOLDEN = path.join(HERE, 'golden.json');
const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const update = !!args.update;
const corePath = String(args.core || '/assets/atmosphere/atmosphere.js');
const absTol = Number(args.absTol || 1e-5);
const relTol = Number(args.relTol || 2e-4);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = path.resolve(ROOT, '.' + pathname);
      if (!file.startsWith(ROOT + path.sep) && file !== ROOT) throw new Error('outside root');
      const data = await fsp.readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, port: server.address().port };
}

function browserCandidates() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe'));
  }
  return candidates.filter(Boolean);
}

async function launchBrowser(port) {
  const exe = browserCandidates().find(p => fs.existsSync(p));
  if (!exe) throw new Error('Chrome/Chromium not found; set CHROME_PATH');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atmo-golden-'));
  const child = spawn(exe, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--window-size=1000,800',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let info;
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { info = await r.json(); break; }
    } catch (_) {}
    await sleep(100);
  }
  if (!info) {
    child.kill();
    throw new Error('browser DevTools endpoint did not start');
  }
  return {
    child,
    profile,
    close: async () => {
      try { child.kill(); } catch (_) {}
      await sleep(300);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    },
  };
}

async function cdpConnect(port) {
  const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
    if (!msg.id) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  });
  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
    close() { try { ws.close(); } catch (_) {} },
  };
}

async function bake(port, base, core) {
  const cdp = await cdpConnect(port);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => cdp.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  const url = `${base}/tests/atmosphere/harness.html?core=${encodeURIComponent(core)}`;
  await send('Page.navigate', { url });
  let result, error;
  for (let i = 0; i < 200; i++) {
    try {
      const r = await send('Runtime.evaluate', {
        expression: `(async () => {
          if (typeof window.runAtmosphereGolden !== 'function') return null;
          await window.__atmoCoreReady;
          return await window.runAtmosphereGolden();
        })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails) {
        error = r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluation error';
        break;
      }
      result = r.result?.value;
      if (result) break;
    } catch (e) {
      error = e.message;
    }
    await sleep(100);
  }
  try { await cdp.send('Target.closeTarget', { targetId }); } catch (_) {}
  cdp.close();
  if (error) throw new Error('atmosphere harness: ' + error);
  if (!result) throw new Error('atmosphere harness returned no result');
  return result;
}

function compare(g, a, pathName, failures) {
  if (failures.length > 40) return;
  if (typeof g === 'number' && typeof a === 'number') {
    const diff = Math.abs(g - a);
    const tol = absTol + relTol * Math.max(Math.abs(g), Math.abs(a));
    if (Number.isFinite(diff) && diff > tol) failures.push({ path: pathName, expected: g, actual: a, diff, tol });
    return;
  }
  if (Array.isArray(g)) {
    if (!Array.isArray(a)) { failures.push({ path: pathName, expected: 'array', actual: typeof a }); return; }
    if (g.length !== a.length) { failures.push({ path: pathName, expected: g.length, actual: a.length }); return; }
    for (let i = 0; i < g.length; i++) compare(g[i], a[i], `${pathName}[${i}]`, failures);
    return;
  }
  if (g && typeof g === 'object') {
    if (!a || typeof a !== 'object') { failures.push({ path: pathName, expected: 'object', actual: typeof a }); return; }
    for (const k of Object.keys(g)) compare(g[k], a[k], pathName ? `${pathName}.${k}` : k, failures);
    return;
  }
  if (g !== a) failures.push({ path: pathName, expected: g, actual: a });
}

function sourceContract() {
  // Keep page code from silently re-growing a private copy of the atmosphere
  // core. These signatures were the duplicated pre-refactor implementation.
  const checks = [];
  const roots = [
    ['nacreous_clouds.html', 'full', 'farFieldAngular'],
    ['diamond_dust.html', 'averageSingle', 'cameraShadowed'],
  ];
  for (const [file, mode, policy] of roots) {
    const full = path.join(ROOT, file);
    const text = fs.readFileSync(full, 'utf8');
    checks.push([`${file}: loads shared atmosphere script`,
      /<script src="assets\/atmosphere\/atmosphere\.js(?:\?[^"]*)?"><\/script>/.test(text)]);
    checks.push([`${file}: uses shared multi-scattering mode ${mode}`,
      new RegExp(`AtmoCore\\.shaderMultiScattering\\([^\\n]+, '${mode}'\\)`).test(text)]);
    checks.push([`${file}: uses shared aerial policy ${policy}`,
      new RegExp(`AtmoCore\\.shaderAerial\\([^\\n]+, '${policy}'\\)`).test(text)]);
    for (const signature of [
      'float atmRaySphereFar(vec3 ro,vec3 rd,float radius)',
      'float atmDensityOzone(float h)',
      'vec3 atmMieScatterDensity(float h,float haze)',
      'vec2 atmTransmittanceUv(float r,float mu)',
    ]) {
      checks.push([`${file}: no private copy of ${signature.split('(')[0]}`, !text.includes(signature)]);
    }
  }
  // Divergent Dust has its own moonless, boxed-haze atmosphere; it only reuses
  // the shadow chunk exports that the camera-shadowed policy owns.
  {
    const full = path.join(ROOT, 'divergent_dust.html');
    const text = fs.readFileSync(full, 'utf8');
    checks.push(['divergent_dust.html: loads shared atmosphere script',
      text.includes('<script src="assets/atmosphere/atmosphere.js"></script>')]);
    checks.push(['divergent_dust.html: shadow chunks are shared aliases',
      text.includes('const GLSL_SHADOW = AtmoCore.glslShadow;') &&
      text.includes('const GLSL_MOUNTAIN_SHADOW = AtmoCore.glslMountainShadow;')]);
    checks.push(['divergent_dust.html: no private copy of shadowPCF/mountainShadow',
      !text.includes('float shadowPCF(vec3 world, float bias, float radius)') &&
      !text.includes('float mountainShadow(vec3 world, float bias, float radius)')]);
  }
  // Cloud Lab is the first page that mounts a volumetric cloud over the shared
  // clear-sky atmosphere. It may own the cloud march, but not the atmosphere
  // core or the LUT shader builders.
  {
    const pagePath = path.join(ROOT, 'cloud_lab/index.html');
    const appPath = path.join(ROOT, 'cloud_lab/app.js');
    if (fs.existsSync(pagePath) && fs.existsSync(appPath)) {
      const page = fs.readFileSync(pagePath, 'utf8');
      const app = fs.readFileSync(appPath, 'utf8');
      checks.push(['cloud_lab/index.html: loads shared atmosphere script',
        page.includes('<script src="../assets/atmosphere/atmosphere.js"></script>')]);
      checks.push(['cloud_lab/app.js: selects the cleanRayleigh medium',
        app.includes("AtmoCore.getMedium('cleanRayleigh')")]);
      checks.push(['cloud_lab/app.js: uses shared transmittance and sky-view builders',
        app.includes('AtmoCore.shaderTransmittance(MEDIUM)') && app.includes('AtmoCore.shaderSkyView(MEDIUM)')]);
      checks.push(['cloud_lab/app.js: uses shared full multi-scattering',
        app.includes("AtmoCore.shaderMultiScattering(MEDIUM, 'full')")]);
      checks.push(['cloud_lab/app.js: no private atmosphere helper definitions',
        !app.includes('float atmRaySphereFar(vec3 ro,vec3 rd,float radius)') &&
        !app.includes('vec2 atmTransmittanceUv(float r,float mu)')]);
    }
  }
  // Local editable sources are intentionally untracked; check them when present
  // so a future generated page cannot hide a copied implementation.
  for (const file of ['tools/nacreous-app.js', 'tools/diamond-dust.js']) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    checks.push([`${file}: no private atmosphere helper definitions`,
      !text.includes('float atmDensityOzone(float h)') && !text.includes('float atmRaySphereFar(vec3 ro,vec3 rd,float radius)')]);
  }
  {
    const file = 'tools/divergent-dust.js';
    const full = path.join(ROOT, file);
    if (fs.existsSync(full)) {
      const text = fs.readFileSync(full, 'utf8');
      checks.push([`${file}: no private shadow helper definitions`,
        !text.includes('float shadowPCF(vec3 world, float bias, float radius)') &&
        !text.includes('float mountainShadow(vec3 world, float bias, float radius)')]);
    }
  }
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length) {
    console.error(`atmosphere source contract FAILED: ${failed.length} check(s)`);
    for (const [name] of failed) console.error(' ', name);
    process.exitCode = 1;
  } else {
    console.log(`atmosphere source contract PASS: ${checks.length} checks`);
  }
}

async function main() {
  const { server, port: serverPort } = await startServer();
  const debugPort = await freePort();
  let browser;
  try {
    browser = await launchBrowser(debugPort);
    const actual = await bake(debugPort, `http://127.0.0.1:${serverPort}`, corePath);
    if (update) {
      await fsp.writeFile(GOLDEN, JSON.stringify(actual, null, 2) + '\n');
      console.log(`wrote ${path.relative(ROOT, GOLDEN)}: ${actual.cases.length} cases`);
      for (const c of actual.cases) {
        console.log(`  ${c.id}: ${c.medium}, haze=${c.hazeScatter}, ` +
          Object.entries(c.luts).map(([k, v]) => `${k} ${v.samples.length} pts`).join(', '));
      }
      return;
    }
    const golden = JSON.parse(await fsp.readFile(GOLDEN, 'utf8'));
    const failures = [];
    compare(golden, actual, '', failures);
    if (failures.length) {
      console.error(`atmosphere golden FAILED: ${failures.length} mismatch(es) above tolerance (abs=${absTol}, rel=${relTol})`);
      for (const f of failures.slice(0, 20)) console.error(' ', JSON.stringify(f));
      process.exitCode = 1;
    } else {
      let points = 0;
      for (const c of actual.cases) for (const l of Object.values(c.luts)) points += l.samples.length;
      console.log(`atmosphere golden PASS: ${actual.cases.length} cases, ${points} sampled pixels (abs=${absTol}, rel=${relTol})`);
      sourceContract();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

await main();
