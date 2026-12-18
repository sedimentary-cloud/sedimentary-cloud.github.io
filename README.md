# 随笔 · Notes

个人小实验/随笔的静态站点。每个条目是一个独立的单文件 HTML。

## 目录

- `index.html` — 首页，卡片列表（条目写在文件底部的 `NOTES` 数组里）
- `divergent_halo.html` — 发散光冰晕（有限距离光源）；**本站既源码即发布页面**
- `ice_halo.html` — 冰晶折射光线追踪（平行日光、GPU/CPU）
- `rainbow.html` — 凸轴对称水滴彩虹（平行日光、有限太阳圆面、可编辑水滴种群与光线预算（默认 300M）、光滑馒头形预设、自定义截面控制点可增删/拖动并放大编辑（带单位球形参考虚线）、0.05–6 mm 连续 D_eq 雨滴形状预设与雨滴谱 → 面积加权水滴种群、光源 9 段光谱 → 128 段渲染色散采样、内反射至 20 阶、2048 分辨率、主题可折叠参数栏、GPU/CPU 同源内核）
- `caustic_halo_v2.html` — 冰晶焦散 v2（当前重构版，index 卡片指向此页）：按 Lumice Analyze v2 的层次重做路径固有对象、姿态流形、精确 Jet AD 与曲线分类呈现：PathIntrinsic（M, n_a, Mᵀn_b, fold_dot, wedge_angle, slab, identity, rank-zero）；PoseManifold 逐轴声明（Plate/Parry 1D；Column、Lowitz 整圈 zenith torus 2D）；1D kFamily1D（360 scan、AD sky speed、自适应细分、52 次域边界二分、cusp/point-kink）；2D kCaustic2D（180 网格 + marching-squares 粗链种子 + J_reg=wJ 的 predictor–corrector 延拓，residual/grad/turning/step/Newton/closure 预算，整链与局部 point-image 段，kCusp 事件 52 次二分）；rank-0 → kCollapsed2D 点像，rank-1 → 逐 base 取像 + 720 点 fiber 边界延伸；kDomainBoundary（出口 TIR、口径）与 kTirKink（内部面 d_k=0）目前为网格等值线草稿；P/B/D 物理 gating、proper 同类只渲染一个代表、improper 镜像伙伴按太阳竖直面反射复用不重 trace（mirrored 标记）、L1-a/L1-b 算符展开（开关、上限/overflow）与 curve inspector/图例/统计。**v2 当前明确不做/未做**：random/SO(3)、点光源 3D、波长/强度、一般曲线 fiber、Hessian 认证 X 交叉、边界 walker/角点与事件精化；边界与 kink 只是网格等值线，不是已完成严格数值契约。旧 `caustic_halo.html` 留作对照。
- **v2 proper 覆盖说明**：曾出现同一 proper 轨道不同代表 counts 不一致（column 3-5 的 3-5 vs 3-7 为 5 vs 4 curves；pyramid 3-26 vs 3-16 为 3 arcs+1 cusp vs 3 arcs+0 cusp）。修复：① 每条粗链 primary 中点跑完后追加 20%/80% fallback seeds（pyramid 两代表都变 5 arcs+2 cusp）；② 链重叠去重阈值 0.7→0.9（column 3-5 两代表都 5 curves/2 cusp）。验收 9 case 的 curve/kind/event/boundary/kink 计数自检一致；junctions 2/2 一致；symCheck 的 corner 项只计 `certified`（当前都 0），所以 9 个 case 的 symCheck 现在都 match（lowitz 只有 identity）。若把未认证的 corner 候选也计入，column 3-5 rep 4 vs alt 2 仍不一致（候选覆盖依赖代表）。失败并回滚的实验：canonical 代表、每粗链多种子、降低 dedupTol、更密集 fallback、无条件双向 trace。页面「对称性与算符」有 **对称覆盖自检（symCheck，默认关）**，结果写 `window.__v2AltCheck`。
- v2 的详细实现状态、验收结果与未完成项：见 [V2-STATUS.md](V2-STATUS.md)。
- `caustic_halo.html` — 冰晶焦散：给定形状（棱柱/锥面）、光路（标准面号序列）、对称性（P/B/D）与取向流形（片状/柱状/Parry/Lowitz/随机），在天球上求 fold 焦散线、cusp 点、TIR 边界与口径截断（取向→天空方向映射的临界集 / 定义域边界）；等值线串链后用牛顿法把顶点投回零集并以 Catmull-Rom 平滑；导数在邻点 TIR/失效时退化为单边差分，等值线在失效点截断并丢弃碎片，fold/cusp 的判据与数值按 Lumice Analyze v2 对齐：定义函数用 Snell 去奇异的 J_reg = entry_disc·exit_disc·J（零集不变、接近 grazing 时 |∇J_reg| 仍 O(1)），J/∇J 由二阶前向 AD（Jet2，到二阶导）精确计算；fold 曲线从粗网格种子沿 J_reg=0 做 predictor–corrector 弧长延拓（O(1) 残差 |J_reg|/‖∇J_reg‖ 加 raw J 门限、自适应步长），不再依赖网格连通性；cusp 由 sky_speed = |dF·τ| 在相邻顶点间变号（e_sky 为主左奇异向量并按相邻顶点连续定向、对齐门限）判定，取代旧的像切向反转；整条静止（speed/σ1 很小）的 fold 链标为 point-image。P/B/D 对称性按 Lumice Analyze v2 的物理语义保留：形状对称（B 需上/下对称）× 取向流形（plate/column/random 的 roll 满周 → P；column/parry/random 的 B；D 由 roll mean 定镜面，本 app 取 σ0）。24 个 D6h 元素拆成 proper/improper：proper 合并同类（同一天空方向），improper 是镜像伙伴（如 plate 的左右幻日），symInfo 分别列出并一起渲染；点光源模式仍用标签对称。plate/column/random 对 P 不变，只算一个 P 陪集代表。另有发散光（点光源）模式：参数为入射点、固定取向（θ/φ/ψ 滑块 + 自动朝向）；并解 det[∂uX,∂vX,d]=0 得 3D 焦散面（像散两叶，可拖动旋转查看）。平行光下把退化像与普通 fold/cusp 分开显示：全局 rank-0（M=I 且入口/出口法线反向，如 column 1-2、3-6，lowitz 3-6）→ 太阳方向的 point image；一维取向族整段像是同一点（如 plate 1-4-5-2 的 120° 幻日）→ point image；二维取向族整体 σ2/σ1<1e-6（如 column 3-1-6）→ collapse 曲线（从主网格合法 U 的每个 base 取像；对与合法 base 相邻的空 base 再用 720 点细 fiber 扫描补边界，紫色虚线，不计入 fold）；整条临界链 sky_speed 恒零的二维 fold 链也归为 point image（如 column 3-5-1-7），不再画成 fold。legend 与 stats 里有 fold / cusp / point image / collapse 四项计数。 fold/cusp 搜索参数按 Lumice CausticContinuationParams / Family1DParams 对齐：2D 的 residual_tol 1e-12、grad_tol 1e-9、speed_tol 1e-9、initial_step 0.02、min_step 1e-6、max_step 0.04、max_turning_angle 0.15、max_newton_iters 12、max_steps_per_branch 8000、max_curves 64、dedup_tol 0.04、closure_tol 0.05、rank_tol 1e-7；cusp 位置用 bisection_iters 52 次二分。1D 的 scan_samples 对齐 360。保留的偏差：seed_grid_n 仍用 180 主网格（Lumice 36；本 app 的简化种子在 36 下会漏支，如 pyramid column 3-26 丢 cusp 支）；1D 尚未实现 Lumice 的自适应 TraceFamily1D（只对齐了扫描数）；raw J<1e-8 是额外的安全门；cusp 二分沿参数弦进行，未做精确的折痕再投影。另做 Lumice 的算符等价：以 (入口, 出口, 长度, M=∏H) 为证书，做 L1-a（相邻可交换反射重排；H 垂直/平行时交换）与 L1-b（平行等价反射面替换，如 1↔2、3↔6、4↔7、5↔8），从输入光路枚举、上限 64 条并标 overflow；它与 P/B/D 正交，只把当前物理渲染集之外的展开词并入渲染，symInfo 标注标签轨道覆盖数与新词
- `.nojekyll` — 关闭 Jekyll，避免下划线开头的文件被忽略

`rainbow.html` 的光源光谱编辑保留 9 段（400–700 nm），渲染时线性插值到 128 段水色散采样，避免 9 个离散色环。水滴折射率用 Daimon–Masumura（2007）20°C 纯水绝对色散式（0.18–1.13 µm），再除以 Ciddor 标准干空气折射率得到追踪内核所需的相对空气折射率（400 / 589.29 / 700 nm 约为 1.343177 / 1.332980 / 1.330151）；旧版 `1.324+0.0033/λ²` Cauchy 近似在 400 nm 约高 1.45e−3，会使球面主虹极限角偏小约 0.20°。当前固定水温 20°C，不建模水温、气压或湿度变化。默认预设：太阳高度 25°、太阳圆面直径 0.53°；相机视轴高度 -25°、方位 180°（相对太阳方位 0° 的反日方向）、FOV 135°、等距鱼眼；水滴种群为球形权重 2、椭球半轴比 1.02 权重 1、椭球半轴比 0.98 权重 1；内反射显示 0–6 阶；光线预算 300M；自动曝光与 `divergent_halo.html` 一致（全图 RGB 均值 × 锚定系数 4.5，EV 不随预算或累积光线数漂移；默认曝光偏移 0）。分辨率在 1024–2048 之间提供 1024、1280、1536、1792、2048 档位。自定义形状下可输入任意体积等效直径 `D_eq`（0.05–6 mm）载入雨滴预设：采用 Beard–Chuang 平衡雨滴余弦级数（1 bar 标准空气、收尾速度；系数表见 [IOP Conf. Ser. 2034 (2021) 012015](https://doi.org/10.1088/1742-6596/2034/1/012015) 表1）生成目标轮廓，再以 0.5 mm 为间隔的 13 控制点凸 B 样条锚点插值（垂直/水平轴比 1 mm≈0.984、2 mm≈0.935、3 mm≈0.847、3.5 mm≈0.807）；`D_eq≤0.5 mm` 作球形，`0.5–3.5 mm` 为 Beard–Chuang 平衡形状；`D_eq>3.5 mm` 时平衡形状底部已凹陷（非凸）、超出凸模型，`3.5–6 mm` 改用轴比取自同一模型的椭球近似，`D_eq>6 mm` 截断不载入。载入后可继续拖动、增删控制点或放大编辑。这是静态平均平衡形状，不包含真实雨滴的振荡与瞬态变形。数值上，自定义截面用 2049 个极点加密的非均匀剖面节点（4096 点 B 样条密采样、三次 Hermite），比旧的 513 节点显著改善高阶彩虹；谱生成与实测预设中 `D≤0.5 mm` 用解析球形、`3.5<D≤6 mm` 用解析椭球，避免近球/近椭球 B 样条拟合残差在 6 阶彩虹中被放大。另有「雨滴谱 → 种群」：Gamma 参数（`N(D)∝D^μ e^(−ΛD)`）或 N(D) 对数谱图编辑器（横轴 D_eq 0.05–6 mm；纵轴 `log10 N(D)` 为 1e−6…1e6 共 12 个数量级，最底部单独表示 0；可拖动/添加/删除控制点；滚轮按指针位置缩放 Y 轴（范围限制在 1e−6…1e6），双击或“Y轴复位”恢复全范围，选中后用 ↑/↓ 微调 0.05 个数量级、←/→ 微调 0.01 mm；“放大编辑”打开大图编辑视图；N(D) 在控制点间线性插值）在 [Dmin,Dmax] 等宽分档积分，类数默认 64（可设 2–64），生成最多 64 个雨滴类（D≤0.5 mm 球、0.5–3.5 mm 平衡形状、3.5–6 mm 椭球近似、>6 mm 截断）；每类权重按该档数量浓度 n_i 乘实际投影截面积 A_i 归一（`w_i∝n_i·A_i`；球形为 πD²/4，自定义形状由等体积体积归一后积分 2∫R dz 得到）。修改雨滴谱（Gamma 参数、谱图点、Dmin/Dmax/类数或模式）后，“生成雨滴种群”按钮会亮起并显示“待更新”；成功生成后恢复常态，滚轮 Y 轴缩放不触发待更新。水滴类别列表带独立的折叠栏（点击“类别列表”可收起/展开，不影响预设、添加/复制按钮和形状编辑区）；种群预设下拉提供“默认三形态”和“实测彩虹匹配谱”（22 类，D_eq 0.12–1.48 mm，相对权重按用户提供值原样保存）；还可将当前全部水滴类导出为 `rainbow-population-preset` JSON 预设，并从文件导入替换当前种群（形状控制点、权重、直径标签；1–64 类）。导出/导入范围只是水滴种群，不包含太阳、相机、曝光或光源光谱参数。椭球半轴比支持 0.450–1.600、显示和输入 3 位小数；滑块的物理值采用以 1.000 为中心的三次非线性映射（`1 ± span·|x|³`，下方 span 即对应范围），靠近 1 时精细调整、远离 1 时快速调整，旁边也可直接输入 0.001 精度的数值。自定义剖面 `R(z)` 在上下极点附近使用二次加密节点（513 点，CPU/GPU 同一映射；B 样条密集采样 2048 点），避免球形/雨滴极点的平方根曲率因等距节点欠采样而在画面上下产生假褶皱。

## 新增一篇随笔

1. 把 `xxx.html` 放到仓库根目录（或子目录）；
2. 在 `index.html` 的 `NOTES` 数组里加一条：

```js
{
  title: '标题',
  en: 'English name',
  desc: '一句话说明',
  href: 'xxx.html',
  date: '2026-12',
  tags: ['WebGL2', 'demo']
},
```

3. 提交并推送：

```bash
git add -A
git commit -m "note: xxx"
git push
```

GitHub Pages 会在 1–2 分钟内自动更新（`https://sedimentary-cloud.github.io/`）。

## 同步「← 随笔」返回链接

早先的布局是「工作区里放源码 → `sync.sh` 复制到站点目录并注入返回链接」，
本项目改成**单文件即发布**：根目录的 `divergent_halo.html` 同时是源码和线上页面。
因此复制步骤不再需要，只保留链接注入（幂等）：

```bash
bash sync.sh          # 等价于 node tools/sync-link.mjs
```

## 本地开发与测试

测试基建（零依赖 CDP 客户端、可调试 Chrome 启动器、静态服务器、直方图/亮度假剖面探针）
**不在本仓库**，只存在于本地工作区（`.gitignore` 里的 `tools/`）。页面必须走 http 打开
（`file://` 下 Blob Worker 起不来），用任意静态服务器即可，例如：

```bash
node tools/serve.mjs 8765   # 本地未入库的小工具
```

页面自带开发开关，可直接用 URL 参数驱动，例如 `?mode=gpu&rays=1e7&auto=1`、
`?gpucheck=1`、`?probe=8`、`?solo=plate`、`?dump=1`、`?gpuinfo=1`。

`rainbow.html` 的本地验证脚本（同样在未入库的 `tools/` 中）：

```bash
node tools/rb-energy.mjs       # 共享内核能量守恒审计（含入口外反射记录）
node tools/rb-parity.mjs       # CPU/GPU 逐光线对拍（球/椭球/自定义形状、含/不含太阳圆面）
node tools/rb-parity-high.mjs  # 最高 20 次内反射的 CPU/GPU 21 槽位对拍
node tools/rb-water-index.mjs  # Daimon–Masumura 20°C 水/空气相对折射率与 128 段 Float32 采样校验
node tools/rb-physics.mjs      # 128 段色散主副虹角 vs 解析解；太阳高度无关性；太阳圆面平滑；球形极限
node tools/rb-symmetry.mjs     # 镜像对称与太阳在 90° 轴向的旋转对称
node tools/rb-ui.mjs           # 自定义 2D 截面拖动与 GPU 渲染
node tools/rb-shape-edit.mjs   # 自定义截面增删控制点、放大编辑视图（含单位球参考）与控制点拖动
node tools/rb-shape-stress.mjs # 控制点增删的凸性/有限性压力检查（各位置、端点、最少 4 点）
node tools/rb-rain-preset.mjs # 连续 D_eq 雨滴预设、截断边界与 GPU 渲染
node tools/rb-rain-dsd.mjs     # Gamma/N(D) 对数谱图 → 雨滴种群：数量浓度×截面积权重、球形与截断
node tools/rb-pop-preset.mjs   # 实测彩虹匹配谱预设、JSON 导出/导入与文件导入往返
node tools/rb-class64.mjs      # 64 类种群生成、GPU 渲染与类数上限
node tools/rb-aspect-fine.mjs # 半轴比 0.001 精度、三次非线性滑块覆盖范围与数值框输入
node tools/rb-artifact-repro.mjs # 1 mm 雨滴预设的极点轮廓解析（对照椭球），检查上下假褶皱
node tools/rb-spectrum.mjs     # 光源光谱编辑（色温/取色器/9 波段）与折叠面板
node tools/rb-orders.mjs       # 数字内反射阶次输入、0–20 校验与高阶 GPU 渲染
node tools/rb-pop-ui.mjs       # 水滴种群列表、权重归一、逐光线分类采样与多类渲染
node tools/rb-budget.mjs       # 300M 预算自动停止、开始清屏、开始/暂停单按钮、2048 分辨率
node tools/rb-autoev.mjs       # 自动曝光锚定：不同预算/连续采样下 EV 保持稳定
node tools/rb-mode-switch.mjs  # 运行中 GPU ↔ CPU 切换
node baseline/run.mjs --check   # 既有冰晶页面回归基线
node baseline/rainbow.mjs --check # 新增彩虹物理基线（需 8765 服务与 CDP Chrome）
```
