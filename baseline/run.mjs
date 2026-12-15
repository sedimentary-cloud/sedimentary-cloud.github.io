// 渲染回归基线（仓库内自包含入口）：--update 记录，--check 对比。
// 只跑 CPU 路径（确定性）；GPU 的正确性用 tools/div-diff-05.mjs 逐条光线对比。
// 依赖：本地测试基建 tools/cdp.mjs 与一个运行中的 CDP Chrome（tools/chrome-start.cmd）。
import { launchAttach, openPage, sleep } from '../tools/cdp.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { cases } from './cases.mjs';

const mode = process.argv.includes('--update') ? 'update'
           : process.argv.includes('--check') ? 'check'
           : (console.log('用法: node baseline/run.mjs --update | --check'), process.exit(1));

const DIR = new URL('./', import.meta.url);
const JSON_PATH = new URL('baseline.json', DIR);
await mkdir(DIR, { recursive: true });
let baseline = {};
if (existsSync(JSON_PATH)) baseline = JSON.parse(await readFile(JSON_PATH, 'utf8'));

const METRIC_JS = `(()=>{
  const c=$('viewimg'); const g=c.getContext('2d'); const d=g.getImageData(0,0,c.width,c.height).data;
  const W=c.width,H=c.height,cx=W/2,cy=H/2,R=Math.min(cx,cy);
  const NB=8, bin=new Array(NB).fill(0), cnt=new Array(NB).fill(0);
  let sum=0, lit=0;
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){
    const i=(y*W+x)*4, v=(d[i]+d[i+1]+d[i+2])/3;
    sum+=v; if(v>18) lit++;
    const r=Math.hypot(x+0.5-cx,y+0.5-cy)/R, k=Math.min(NB-1,Math.floor(r*NB));
    bin[k]+=v; cnt[k]++;
  }
  return {mean:+(sum/(W*H)).toFixed(3), litPct:+(100*lit/(W*H)).toFixed(3),
          prof:bin.map((v,i)=>+(v/Math.max(cnt[i],1)).toFixed(3))};
})()`;

let cdp = null;
for (const port of [9223, 9222]) {
  try { cdp = await launchAttach(port); break; } catch { /* 试下一个端口 */ }
}
if (!cdp) {
  console.error('没有可用的 CDP Chrome（9222 / 9223）：先运行 tools/chrome-start.cmd 启动一个。');
  process.exit(1);
}
const results = [];
for (const c of cases) {
  const p = await openPage(cdp, `http://127.0.0.1:8765/divergent_halo.html?${c.url}&rays=${c.rays}&auto=1`);
  await p.setViewport(1000, 800);
  await sleep(2600);
  await p.eval(`(()=>{ ${c.setup || 'void 0;'}; return true; })()`);
  await p.eval(`(()=>{
    state.render.mode='${c.mode}'; state.render.rays=${c.rays}; state.render.seed=${c.seed};
    if(renderBtn.dataset.on==='1'){ renderBtn.dataset.on='0'; renderBtn.textContent='开始渲染'; }
    startRender(); return true; })()`);
  for (let i=0;i<200;i++){ await sleep(400); const s = await p.eval(`document.getElementById('stat').textContent`); if(/完成/.test(s)) break; }
  await sleep(400);
  const m = await p.eval(METRIC_JS);
  const dataUrl = await p.eval(`(()=>$('viewimg').toDataURL('image/png'))()`);
  const png = Buffer.from(String(dataUrl).split(',')[1] || '', 'base64');
  results.push({ c, m, png });
  await p.close?.();
}
cdp.close();

let failed = 0;
for (const { c, m, png } of results) {
  const old = baseline[c.id];
  if (mode === 'update') {
    await writeFile(new URL(`${c.id}.png`, DIR), png);
    baseline[c.id] = { url: c.url, rays: c.rays, seed: c.seed, mode: c.mode, setup: c.setup,
                       metrics: m, tolerance: c.tolerance };
    console.log(`[记录] ${c.id.padEnd(20)} mean=${m.mean} lit=${m.litPct}% prof=${m.prof.join(',')}`);
    continue;
  }
  if (!old) { console.log(`[缺失] ${c.id} —— 先跑一次 --update`); failed++; continue; }
  const t = c.tolerance || { mean: 0.03, lit: 0.05, prof: 0.05 };
  const dMean = Math.abs(m.mean - old.metrics.mean) / Math.max(old.metrics.mean, 1e-6);
  const dLit  = Math.abs(m.litPct - old.metrics.litPct) / Math.max(old.metrics.litPct, 1e-6);
  const dProf = Math.max(...m.prof.map((v, i) => Math.abs(v - old.metrics.prof[i]) / Math.max(old.metrics.prof[i], 1e-6)));
  const ok = dMean <= t.mean && dLit <= t.lit && dProf <= t.prof;
  if (!ok) failed++;
  console.log(`[${ok ? '通过' : '失败'}] ${c.id.padEnd(20)} mean ${old.metrics.mean} → ${m.mean} (Δ${(dMean*100).toFixed(1)}%)  lit ${old.metrics.litPct}% → ${m.litPct}%  profΔ${(dProf*100).toFixed(1)}%`);
  if (!ok) console.log(`        基线 prof: ${old.metrics.prof.join(',')}\n        现在 prof: ${m.prof.join(',')}`);
}
if (mode === 'update') await writeFile(JSON_PATH, JSON.stringify(baseline, null, 2) + '\n');
console.log(mode === 'update' ? '\n基线已更新：baseline/baseline.json + baseline/<case>.png' : `\n${failed ? `${failed} 个用例失败` : '全部通过'}`);
process.exit(mode === 'check' && failed ? 1 : 0);
