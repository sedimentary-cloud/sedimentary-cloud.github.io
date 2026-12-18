# 冰晶焦散 v2 — 当前状态（Lumice Analyze v2 风格重构）

入口：[caustic_halo_v2.html](caustic_halo_v2.html)。`index.html` 的冰晶焦散卡片已指向这里；旧
[caustic_halo.html](caustic_halo.html) 保留作对照。单文件、无依赖，页面自带「严格性清单」。

## 对象链

```
PathIntrinsic (M, n_a, n~_b=Mᵀn_b, fold_dot, wedge_angle, slab, identity, rank-zero)
        ↓
Φ_P : u-sphere → sky
        ↓ R(q)
F_P : Q → S²_sky
        ↓
OpticalDomain（入口/出口条件、口径、内部 TIR 权重折线）
        ↓
CurveKernel（kFamily1D / kCaustic2D / kCollapsed2D / kPointImage）
        ↓
PBD physical gating + proper 类合并 + improper 镜像复用 + L1-a/L1-b 算符展开
        ↓
Presenter（kind / segments / events / coverage；图例 + inspector + 统计）
```

## 已实现（实测）

- **PathIntrinsic**：`M = H_{f_{k-2}}…H_{f_1}`，`n_a`，`n~_b=Mᵀn_b`，`fold_dot=n_a·n~_b`，
  `wedge_angle=acos(−fold_dot)`，`slab`、`identity`、rank-0（`M=I` 且 `n_a ∥ −Mᵀn_b`），
  按 shape+path+n 缓存；页面「光路」显示这些量。
- **PoseManifold**：production Euler chart `Rz(az−π)Ry(−zen)Rz(roll)`，逐轴声明 free/fixed/periodic。
  - plate：roll 1D；parry：az 1D；
  - column：az、roll 2D；
  - lowitz：整圈 torus，az∈[0,2π)、zen∈[−π,π) 都周期，roll pinned。
- **精确 AD**：`Jet`（1D，`traceRayAD`）与 `Jet2`（2D，`traceRayAD2`）；
  Euler 姿态的一、二阶导数用矩阵生成元解析给出；不靠有限差分。
- **1D 家族**（kFamily1D）：360 扫描；AD sky speed；按天空转角自适应细分；隐藏非法口袋用
  52 次二分找域边界；整段天空展宽 <1e-7 → `kPointImage` 段；cusp = speed 局部极小 →
  golden-section → `stationary_tol=1e-5`；events / coverage。
- **2D 一般 fold**（kCaustic2D）：180×180 预扫；marching-squares 粗链 → 每条粗链取种子；
  `J_reg = entry_disc·exit_disc·J` 及精确梯度（Jet2）；
  predictor–corrector：residual 1e-12、grad 底限 1e-9、raw |J|≤1e-8、turning≤0.15、
  step 0.02→0.04、min 1e-6、maxNewton 12、max steps 8000、closure 0.05 + 切向对齐 0.7、
  visited/dedup 0.04、链重叠过滤、max 64。
- **cusp**：`e_sky·(dF·τ)`（e_sky = 主左奇异向量并连续定向，对齐 >0.5）在相邻移动节点变号 →
  参数弦上 52 次二分；每链按天空角 0.02 rad 去重。
- **point image**：整链天空展宽 <1e-7 → 整链 `kPointImage`；moving chain 内的局部静止 run
  （speed≤speedTol·σ1 且 sky 展宽 <1e-7）切成 `kPointImage` 子段，其余为 `kArc`。
- **rank / collapse**：
  - 全局 rank-0 → `kCollapsed2D` + 太阳方向 kPointImage；
  - 2D 网格整体 `σ2/σ1 < rank_tol 1e-7` → `kCollapsed2D`，逐 base 取像；
    **轴对齐** base + 720 点细 fiber 边界延伸（`collapsedImageFromGrid`，v1 已验证 helper）；
  - 其他 → kCaustic2D。
- **域边界**：2D 网格的出口 Snell TIR `H=n²(1−ci²)−1=0`（cause exitTIR）与口径 cutoff
  `A=epsA`（cause aperture）等值线；**每条 crossing 用精确 value field 做 52 次二分** 精化后
  再串链。
- **内部 TIR kink**：traceRayDiag 返回每个内部面入射余弦；`d_k=1−n²(1−cos² i_k)=0` 的
  等值线（不删域，是权重折点，语义同 Lumice 的 Kinks），同样每条 crossing 52 次二分精化。
  boundary/kink 每条带 `coverage={method:'grid-contour+52bisection', bisectionIters:52,
  walker:false}`，inspector 显示 closed/open。
- **停止原因 coverage**：2D trace 的 `coverage.stopReason` 记录 closed / boundary / gradFloor / turnLimit / newtonUnconverged / degenerateTangent / stepFloor（可组合，如 newtonUnconverged/stepFloor）/ maxSteps；双向链为 bw / fw；stat 增加 `stop: reason ×n` 行。column 3-5：1 closed + 4 newtonUnconverged/stepFloor。
- **Hessian 认证 X 交叉（kXJunction）**：对 kept chain 的参数空间折线求交会候选；
  Newton 解 `∇J_reg=0`（Hessian 由 **exact AD 梯度的 central difference** h=1e-5，
  并非三阶 AD Hessian）；通过 |J|≤1e-8、|∇J|≤1e-7、det H<0、特征值异号的 gate 后
  记 `certified:true`，附 q/sky/J/grad/Hessian/det/eigenvalues/armChains/tangents。
  Lowitz 4-2-8-6（sym off）：q=[2.460,−1.571]，J=3.5e-16，det=−5.15e-3，
  eig=[0.268,−0.019]，arms=[1,2]；column 3-5（sym off）：q=[2.694,2.094] 及
  [0.448,2.094]，det=−5.13e-3，eig=[0.023,−0.221]（同 q 的重复候选会合并 arms）。
- **对称性（kernel 之上）**：D6h 24 元素标签代数；P/B/D 物理保留表（plate P,D；parry B,D；
  column P,B,D；lowitz D；B 还要上下对称）；UI 开关；
  - **proper 类只渲染一个代表**（取输入 literal word），修复了早期对 12 个 proper word
    各自重 trace 的重复；
  - **improper 镜像伙伴复用**：天空按太阳竖直面反射 `(x,y,z)→(x,−y,z)`，克隆 curves /
    segments / events / boundaries / kinks，标记 `mirrored:true`，不重 trace；
  - **L1-a/L1-b 算符展开**（flags 3）开关与 overflow；operator-new word 也按自身 proper
    轨道去重、各类单独镜像复用。
- **验收**（默认 all-on、sun 20°）：column 3-5 → 5 kCaustic2D（4 kArc+1 kPointImage）、
  2 kCusp、3 bounds；3-5-1-7 → 26 kPointImage、50 bounds、46 kinks（含算符/镜像类）；
  3-1-6 → 1 kCollapsed2D；1-2 / 3-6 → kCollapsed2D 点像；1-3-2-4-1 → 16 kCollapsed2D
  （8 proper + 8 mirror）、62 bounds；plate 1-4-5-2 → 4 kFamily1D 全 point image；
  pyramid column 3-26 → 5 kArc + 2 kCusp（fallback seed 后，和 proper 等价词 3-16 自检一致）；lowitz 1-3 → 2 kArc。无 console error。

## 明确未完成 / 不能当作已完成严格性（页面也显示）

- ~~proper 代表覆盖差异~~ **已修复（验收范围内）**：fallback seeds 20%/80% + 重叠阈值 0.9 后，column 3-5 两代表 5 curves / 2 cusp，pyramid 3-26 与 3-16 都是 5 arcs + 2 cusp；9 个验收 case 的 curve/kind/event/boundary/kink 计数自检一致；junctions 2/2 一致；symCheck 的 corner 项只计 certified（当前都 0），故 9 个 case 现在都 match。未认证 corner 候选的计数仍 rep 4 vs alt 2（依赖代表），但不计入严格签名。不宣称对所有可能路径都完备。

- ~~Hessian 认证的 X 交叉拓扑~~ **已实现（数值 Hessian 认证）**：见上 `kXJunction`。
- **BoundaryWalker / 角点 / 闭环状态**：Walker 未实现。边界与 kink 是 52 次二分精化的网格等值线；
  closed 只来自 chainSegs，`walker:false`。新增 `results.corners`：exitTIR∩aperture 的
  **折线交点候选**（status:'polyline-intersection', certified:false；不是 walker 认证角点）。
  column 3-5 有 4 个候选；3-5-1-7 / 3-1-6 / 1-3-2-4-1 为 0。boundary/kink 对象现在带 `params`。
  对角点尝试了 2D Newton（AD grad H from cij；TIR 分支无 cij 时 H 也用 central diff；
  grad A 用 central diff h=1e-5），之后加了 damped line search（20 iters, 12 halvings）。
  column 3-5 的 4 个候选仍未收敛：初始 residual 显示 H≈4e-7（已在 H=0 上）但 A−epsA≈0.255；
  折线交点的 chord 误差太大，Newton 步无法在两个场同时下降。保留原折线候选坐标，
  `status:'polyline-intersection-unresolved'`、`certified:false`，
  `attempt:{steps,residual,method}` 记录失败证据。未实现 walker 认证角点。
  还试过从原候选沿 H=0 切向做一维 bracketed bisection 寻 A=epsA（扫描 ±0.6，再 ±3.0），
  再沿 grad H 投影回 H=0；column 3-5 均未找到 sign change / 未认证，已回滚。
  还试过真正沿 H=0 边界走（grad H 切向步进 0.01、Newton 投影回 H=0、最多 160 步、
  查 A-epsA 变号）来认证角点：column 3-5 的候选都没有找到变号，仍 0 certified。
  试过对边界折线每段插入一个 Newton 投影中点（densify，A 值场 + central-diff grad）以降低 chord 误差：corner q 基本不变（q≈5.7836,0.00006），A 残差仍 ≈0.255，未认证，已回滚。这说明折线交点里可能混有 chord 造成的伪角点；已回滚。
- **rank-1 一般曲线 fiber**：轴对齐 base + 边界细 fiber 已做；**实验 fallback** 在 axis-aligned collapsedImageFromGrid 返回空时启用：有效 sky 网格点按角度去重 → 最近邻串链（gap>0.12 断开），`coverage.chart:'general-sampled-uncertified'`, `certified:false`，note 明示 uncertified。合成 U（t=a+0.8 sin b 的圆）→ 1 run/760 pts；真实输入没有命中（搜索未找到 general case）。
  一般 fiber 搜索：随机/枚举 ~48 条 4–5 面 column/lowitz 路径（sym/op off）中，
  collapsed 案例（如 column 7-6-3-4）都落入轴对齐 base；没有找到“rank-1 但
  collapsedImageFromGrid 返回 no axis-aligned base image”的实测 case。
- **scope 外**：random/SO(3) sky fiber、BandSum、点光源 3D、波长/强度/Fresnel/谱学 TIR。

## 页面上的调试入口

- `window.__v2Sym`：properList / improperList / pathList / renderList / mirrorWord / mirrorWords /
  opAll / opCovered / opNew / opOverflow。
- `window.__v2KernelDebug`：2D kernel 最近一次调用的 {grid, mPolys, mPts, seeds, seedParams, rawChains, keptChains}。
- `window.__v2AltCheck`：勾 symCheck 后：`{word, match, rep, alt}`（kind/segment/event 计数）。
- `results`：当前合并结果（curves / boundaries / kinks / counts / ms）。

## 验证方式

本地静态服务器 `node tools/serve.mjs 8765`，打开
`http://127.0.0.1:8765/caustic_halo_v2.html`。探针脚本在 `tools/`（未入库）：`probe-v2accept.mjs`、
`probe-v2altcheck.mjs` 等；验收日志在 `out/v2_acceptance.txt`（未入库）。


## 2026-12-18：column 3-5 @ sun 63° 无焦散线修复

- 复现：v2 默认 all-on、sun=63° 时只剩一个 7 节点闭环 kArc（点状）；v1 同条件有 168 点 fold。
- 根因：180 网格给出 1 条 235 点粗链；种子 [1.501,1.185] 与 [3.399,0.628] 的 Newton 投影在 double 下
  驻留在 |v|/|∇J_reg| ≈6.8e-11 与 1.98e-10（严格门限 1e-12 无法达到），project() 返回 null，
  只剩第三个种子 [5.899,0.564] 追出 7 点闭环。不是 F 场差异：v1/v2 的 18×18 J_reg 网格逐点一致（0 mismatch）。
- 修复：project() 在 strict 循环失败后增加数值 fallback：若 |J_reg|<=1e-8 且
  |v|/|∇J_reg|<=5e-10，接受该数值投影点（仍记录 ok-relaxed）。
- 结果（缓存未移除前，见下节最终结果）：sun63 column3-5 → 3 条 kCaustic2D（1 条 108 节点长弧 + 2 条 7 节点闭环）、2 boundaries、0 kink；
  不再是单点。sun20 column3-5 仍 5 kCaustic2D。注意 3-5-1-7 在放宽后从 26 变 28 条 kPointImage（覆盖增加）。
- 还加入了 `window.__v2KernelDebug.seedTries / mPolySamples`、project 的 `window.__projDebug` 便于诊断。

## 2026-12-18：sun 82° column 3-5 环不完整 → foldAt 取整缓存根因，已移除

- 复现：sun82 column3-5 为 3 条 7 节点闭环，每条 sky 展宽 ~0.01 rad（点状）；v1 同条件为 160 点 closed fold 环。
- 诊断：v1/v2 的 18×18 J_reg 网格逐点一致（0 mismatch）；mPolys=1（197 点）；3 个种子投影后全都 trace 成 7 点小环。
- 根因：`foldAt` 的 memo key 把 a,b 各自 `Math.round(*1e9)`。Newton/预测校正过程中 q 的变化小于 1e-9 时，
  会拿到上一点的缓存 (v,grad)，于是切线/投影不自洽，被带进 7 步小环。
- 修复：去掉 foldAt 的取整缓存，直接每次 `evalFold2D(pint,man,a,b)`。
- 结果：sun82 column3-5 → **1 条 closed kCaustic2D，159 节点环**（v1 160 点环）；
  sun63 column3-5 → 1 条 closed kCaustic2D，167 节点环（v1 168 点环）。此前 sun63 的 108 弧+2 环是缓存未移除前的中间结果。
- 回归（all-on sun20）：column3-5 现在 3 kCaustic2D（2 kArc + 1 kPointImage）、1 cusp、3 bounds；
  3-5-1-7 回到 26 kPointImage / 50 bounds / 46 kinks；3-1-6 / 1-2 / 3-6 / 1-3-2-4-1 /
  plate 1-4-5-2 / lowitz 1-3 不变；pyramid 3-26 → 3 arcs + 2 cusp。无 console error。
- 取整缓存同时解释了之前部分 v2 曲线/计数对不上的现象；移除后与 v1 的环长度基本一致。
