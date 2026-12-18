// Rainbow physical-baseline runner.
// Uses the page's CPU worker to trace a fixed number of rays (deterministic, no timing/exposure).
// Records per-band primary-rainbow maximum angle and secondary-rainbow minimum angle.
// Baseline uses the same dense render-time dispersion sampling as the page (currently 128 bands).
// Usage: node baseline/rainbow.mjs --update | --check
import { launchAttach, openPage, sleep } from '../tools/cdp.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const mode = process.argv.includes('--update') ? 'update'
           : process.argv.includes('--check') ? 'check'
           : (console.log('用法: node baseline/rainbow.mjs --update | --check'), process.exit(1));
const DIR = new URL('./', import.meta.url);
const JSON_PATH = new URL('rainbow-baseline.json', DIR);
let baseline = {};
if (existsSync(JSON_PATH)) baseline = JSON.parse(await readFile(JSON_PATH, 'utf8'));

const N = 32768;
const cases = [
  { id:'sphere-pt-alt20', alt:20, dia:0,    shape:0, aspect:1, analytic:true,  expect:'primaryMax/secondaryMin vs analytic' },
  { id:'sphere-pt-alt70', alt:70, dia:0,    shape:0, aspect:1, analytic:true,  expect:'independent of sun altitude' },
  { id:'sphere-sun053',   alt:20, dia:0.53, shape:0, aspect:1, analytic:false, expect:'finite sun broadens the edge' },
  { id:'sphere-sun150',   alt:20, dia:1.5,  shape:0, aspect:1, analytic:false, expect:'cusp smoothing vs sun angular radius' },
  { id:'spheroid-aspect1',alt:20, dia:0,    shape:1, aspect:1, analytic:true,  expect:'spheroid aspect=1 equals sphere' },
  { id:'spheroid-oblate', alt:20, dia:0,    shape:1, aspect:0.75, analytic:false, expect:'shape changes the rainbow' },
];

const ANALYTIC = `(function(){
  function waterN(lamNm){ const w=lamNm/1000; return 1.324 + 0.0033/(w*w); }
  function analyticAngle(k,n){
    const i=Math.acos(Math.sqrt((n*n-1)/(k*(k+2))));
    const r=Math.asin(Math.sin(i)/n);
    const D=k*Math.PI+2*i-2*(k+1)*r;
    return Math.abs(Math.PI-D)*180/Math.PI;
  }
  const band=[], theory=[];
  for(let b=0;b<NB;b++){
    const lam=400+b*300/(NB-1), n=waterN(lam);
    band.push(lam);
    theory.push({n, primary:analyticAngle(1,n), secondary:analyticAngle(2,n)});
  }
  return {band, theory};
})()`;

const cdp = await (async()=>{
  for(const port of [9223,9222]){ try{ return await launchAttach(port); }catch(_){} }
  return null;
})();
if(!cdp){ console.error('没有可用的 CDP Chrome（9222 / 9223）'); process.exit(1); }
const page = await openPage(cdp, 'http://127.0.0.1:8765/rainbow.html');
await sleep(900);

const got = await page.eval(`(async()=>{
  const N=${N};
  const an=${ANALYTIC};
  function hash32(x){
    x=x>>>0; x^=x>>>16; x=Math.imul(x,0x7feb352d)>>>0;
    x^=x>>>15; x=Math.imul(x,0x846ca68b)>>>0; x^=x>>>16; return x>>>0;
  }
  function metrics(g){
    const sx=-Math.cos(__rb.state.alt*Math.PI/180), sy=0, sz=-Math.sin(__rb.state.alt*Math.PI/180);
    const p=Array(NB).fill(-Infinity), s=Array(NB).fill(Infinity);
    for(let rr=0; rr<N; rr++){
      const band=hash32((rr ^ 0x85ebca6b)>>>0)%NB;
      for(let j=1;j<=2;j++){
        const o=(rr*4+j)*4, w=g[o+3]; if(!(w>0)) continue;
        const tx=g[o], ty=g[o+1], tz=g[o+2];
        const ang=Math.acos(Math.max(-1,Math.min(1,-(tx*sx+ty*sy+tz*sz))))*180/Math.PI;
        if(j===1){ if(ang>p[band]) p[band]=ang; }
        else { if(ang<s[band]) s[band]=ang; }
      }
    }
    return {primary:p, secondary:s};
  }
  const out={};
  for(const c of ${JSON.stringify(cases)}){
    const st=__rb.state;
    const prof=JSON.parse(JSON.stringify(st.profilePts));
    st.pop=[{type:c.shape, aspect:c.aspect, weight:1, profilePts:prof}]; st.sel=0;
    st.alt=c.alt; st.dia=c.dia; st.seed=12345; st.orderMin=1; st.orderMax=3;
    const raw=await __rb.cpuTraceRaw(N);
    out[c.id]={...metrics(raw), analytic:c.analytic};
  }
  return {N, bands:NB, an, cases:out};
})()`);
await cdp.send('Target.closeTarget', { targetId: page.targetId });
cdp.close();
if(!got || !got.cases) { console.error('no raw trace result'); process.exit(1); }

const rounded = (a)=>a.map(v=>+v.toFixed(6));
const metrics = {};
for(const c of cases) metrics[c.id] = { primary: rounded(got.cases[c.id].primary), secondary: rounded(got.cases[c.id].secondary) };

if(mode === 'update'){
  const data = { page:'rainbow.html', seed:12345, N, bands:got.bands, cases:metrics, note:'CPU raw trace; per-band degree angles; dense dispersion bands; see baseline/README.md' };
  await writeFile(JSON_PATH, JSON.stringify(data,null,2)+'\n');
  console.log('已记录 baseline/rainbow-baseline.json');
  process.exit(0);
}

let failed = 0;
function fail(msg){ failed++; console.log('  [失败] '+msg); }
function diff(a,b){ return Math.max(...a.map((v,i)=>Math.abs(v-b[i]))); }

// 1) Stored-baseline comparison
if(!baseline.cases){ console.log('缺少 rainbow-baseline.json：先运行 --update'); process.exit(1); }
for(const c of cases){
  const old = baseline.cases[c.id];
  if(!old){ console.log(`[缺失] ${c.id}`); failed++; continue; }
  const dP = diff(metrics[c.id].primary, old.primary), dS = diff(metrics[c.id].secondary, old.secondary);
  const ok = dP <= 5e-4 && dS <= 5e-4;
  if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] ${c.id.padEnd(18)} primaryΔ=${dP.toExponential(2)}° secondaryΔ=${dS.toExponential(2)}°`);
}

// 2) Physical reference comparisons
const th = got.an.theory;
for(const c of cases.filter(c=>c.analytic)){
  let dP=0, dS=0;
  for(let b=0;b<got.bands;b++){
    dP=Math.max(dP, Math.abs(got.cases[c.id].primary[b]-th[b].primary));
    dS=Math.max(dS, Math.abs(got.cases[c.id].secondary[b]-th[b].secondary));
  }
  const ok = dP <= 0.03 && dS <= 0.03;
  if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] ${c.id.padEnd(18)} analytic: primaryΔ=${dP.toExponential(2)}° secondaryΔ=${dS.toExponential(2)}°`);
}
const p20 = got.cases['sphere-pt-alt20'], p70 = got.cases['sphere-pt-alt70'];
{
  const dP=diff(p20.primary,p70.primary), dS=diff(p20.secondary,p70.secondary);
  const ok=dP<=0.02 && dS<=0.02; if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] sphere altitude : primaryΔ=${dP.toExponential(2)}° secondaryΔ=${dS.toExponential(2)}°`);
}
{
  const dP=diff(got.cases['spheroid-aspect1'].primary, p20.primary), dS=diff(got.cases['spheroid-aspect1'].secondary, p20.secondary);
  const ok=dP<=1e-5 && dS<=1e-5; if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] spheroid aspect=1: primaryΔ=${dP.toExponential(2)}° secondaryΔ=${dS.toExponential(2)}°`);
}
{
  const base=p20.primary, sun=got.cases['sphere-sun053'].primary, sun2=got.cases['sphere-sun150'].primary;
  const edge = (a,b)=>Math.max(...a.map((v,i)=>v-b[i]));
  const d1=edge(sun,base), d2=edge(sun2,base);
  const ok = d1 > 0.1 && d2 > d1 + 0.2; if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] finite sun edge : sun0.53 +${d1.toFixed(3)}°, sun1.5 +${d2.toFixed(3)}° vs point`);
}
{
  const o=got.cases['spheroid-oblate'], s=got.cases['sphere-pt-alt20'];
  const dP=diff(o.primary,s.primary), dS=diff(o.secondary,s.secondary);
  const ok=dP>0.5 || dS>0.5; if(!ok) failed++;
  console.log(`[${ok?'通过':'失败'}] shape dependence: oblate vs sphere primaryΔ=${dP.toFixed(3)}° secondaryΔ=${dS.toFixed(3)}°`);
}
if(failed){ console.log(`\n${failed} 项失败`); process.exit(1); }
console.log('\n全部通过');
