// 回归基线用例。每个用例都在 CPU 路径下渲染（确定性：同 seed 同结果），
// 记录 8 档径向亮度 + 总亮度/亮像素占比，用来防止以后的改动造成回退。
//
// 用法：node tools/baseline.mjs --check     # 对比基线
//       node tools/baseline.mjs --update    # 重新记录基线（确认改动没问题后）
//
// 注意：只收 CPU 路径。GPU 路径的曝光/色调映射与 CPU 不同，不能逐像素对比，
// 它的正确性靠 tools/div-diff-05.mjs（GPU 与 CPU 逐条光线对比）来保证。

export const cases = [
  {
    id: 'lumice-cpu',
    // 用户确认过的正确表现：Lumice 发散光预设，CPU 路径，只应有那颗直射亮斑
    url: 'scene=lumice&res=256',
    rays: 1e6, seed: 12345, mode: 'cpu',
    setup: '',
    tolerance: { mean: 0.03, lit: 0.05, prof: 0.05 },
  },
  {
    id: 'xiwu-prism-cpu',
    // 西乌旗：把 plate（晶体 1）设成棱柱，作为锥面对比的基准
    url: 'scene=xiwu&res=256',
    rays: 1e6, seed: 12345, mode: 'cpu',
    setup: `(()=>{ const c=state.crystals[1]; c.type=0; c.height=0.23; c.upper=0.3; c.lower=0.3;
      c.wedge=28; c.faceD=null; c.zenMode=3; c.zenMean=0; c.zenStd=1.489; c.rollMode=0; c.weight=0.5;
      buildCrystal(); return true; })()`,
    tolerance: { mean: 0.03, lit: 0.05, prof: 0.05 },
  },
  {
    id: 'xiwu-cone001-cpu',
    // 锥高占比 0.01：应与棱柱几乎一致（用户期望"不显著"）
    url: 'scene=xiwu&res=256',
    rays: 1e6, seed: 12345, mode: 'cpu',
    setup: `(()=>{ const c=state.crystals[1]; c.type=1; c.height=0.23; c.upper=0.01; c.lower=0.01;
      c.wedge=28; c.faceD=null; c.zenMode=3; c.zenMean=0; c.zenStd=1.489; c.rollMode=0; c.weight=0.5;
      buildCrystal(); return true; })()`,
    tolerance: { mean: 0.05, lit: 0.08, prof: 0.08 },
  },
  {
    id: 'city-cpu',
    // 陆家嘴-外滩：9899 个光源、射灯 50% 柔边、片状 plate 高/宽比 0.01（宽 = 1.0，故 height=0.01）
    url: 'scene=city&res=256',
    rays: 3e5, seed: 12345, mode: 'cpu',
    setup: '',
    tolerance: { mean: 0.05, lit: 0.08, prof: 0.08 },
  },
  {
    id: 'xiwu-cone050-cpu',
    // 锥高占比 0.5：应与棱柱明显不同
    url: 'scene=xiwu&res=256',
    rays: 1e6, seed: 12345, mode: 'cpu',
    setup: `(()=>{ const c=state.crystals[1]; c.type=1; c.height=0.23; c.upper=0.5; c.lower=0.5;
      c.wedge=28; c.faceD=null; c.zenMode=3; c.zenMean=0; c.zenStd=1.489; c.rollMode=0; c.weight=0.5;
      buildCrystal(); return true; })()`,
    tolerance: { mean: 0.05, lit: 0.08, prof: 0.08 },
  },
];
