# assets/halo — 冰晕两页共享内核

`ice_halo.html` 与 `divergent_halo.html` 共用的冰晶模型、几何与几何光学追迹内核。
目标是：形状、取向分布、预设、面距处理和追迹算法只保留一份实现，避免两页继续分叉。
页面专属的渲染管线、相机、光源、PGOM（物理光学）、灰体相位函数和 DOM 编辑器仍在各自页面。

## 文件

| 文件 | 内容 |
|---|---|
| `crystal.js` | 冰晶/锥面几何、顶底盖推导、多边形入口采样数据、天顶/方位/滚转分布的语义与页面编码、共享预设、编辑器范围、对数高度映射、JSON 导出/导入编解码 |
| `kernel.js` | 受限方言写的几何光学追迹内核 + 到 JavaScript / GLSL 的转译器 |

两个文件都是 UMD 风格：浏览器里挂到 `window.HaloCrystal` / `window.HaloKernel`，Node 里可 `require`。

## 物理与兼容口径

### 取向分布

- 自定义取向有三个独立自由度：天顶 θ、方位 φ、滚转 ψ。天顶与方位使用**规范编码** `0 uniform, 1 fixed, 2 gaussian, 3 laplace`；滚转保留历史编码 `0 uniform, 1 gaussian, 2 laplace`，并追加 `3 fixed`，避免旧存档中的高斯/拉普拉斯改变含义。
- 页面的历史编码不同，保留以避免破坏 URL（如 `?zm=`）和旧场景：
  - `ice`：天顶 `0 uniform, 1 fixed, 2 laplace, 3 gaussian`；
  - `divergent`：天顶 `0 uniform, 1 fixed, 2 gaussian, 3 laplace`；
  - 方位两页都使用 `0/1/2/3`，与规范编码相同；`ice` 仍通过 `HaloCrystal.canonicalAzMode` 转换，保持统一的内核入口；
  - 滚转两页都是 `0/1/2/3`，新增的固定模式为 `3`。`divergent` 的天顶编号已经与规范编码相同，`ice` 在送入内核前通过 `HaloCrystal.canonicalZenMode` 转换。
- 天顶与方位的拉普拉斯统一为与高斯**同方差**的 `b = σ/√2`（`HaloCrystal.ZEN_LAPLACE_SCALE`）；方位均值/σ 使用角度制输入、弧度制送入内核。原先冰晕页天顶用 `σ/√2`、发散光页天顶用 `0.4636σ`。
- 滚转的拉普拉斯仍是 `b = 0.4636σ`，两页一致；本次没有改它的标定。
- 四个取向预设（column/plate/parry/lowitz）的天顶默认统一为**拉普拉斯**；`random` 仍是球面均匀。
- 滚转：column/plate 均匀；parry/lowitz 为高斯锁定（均值 0、σ=1°）。自定义滚转还可选固定、高斯或拉普拉斯。
- 五个共享预设的方位都默认**均匀**（均值/σ 为 0），因此预设的物理行为不变。方位均匀、天顶均匀时各向同性；天顶与方位都为 0 时等效旧的球面均匀分布，天顶标签相应写作「均匀天顶」。
- 方位固定取所选均值；高斯/拉普拉斯围绕均值展开，可超过 0–360°，由旋转基的三角函数自然周期化。方位非均匀时 PGOM 不再使用各向同性/太阳垂直面镜像优化。
- 滚转固定同样取所选均值并忽略 σ；编辑器在固定模式下只显示滚转均值，只有高斯/拉普拉斯才显示 σ。六方晶体的滚转按 60° 周期等价，PGOM 的固定 roll 也会回绕到该周期；均值位于 30° 整数倍时仍可使用太阳垂直面镜像优化。

### 画面滚轮缩放（仅 ice_halo）

- 几何光学画面（GPU 或 CPU 回退）以及 PGOM 的天空投影画面都支持滚轮缩放 FOV：向上滚缩小 FOV（放大画面），向下滚增大 FOV（缩小画面）。几何限 3–180°，PGOM 限 3–170°。
- 几何滚轮沿用现有 `sFov` 滑条输入路径，触发样本清零和重新累积。PGOM 沿用 `pgFov` 的标签同步与视图刷新路径；相机局部光谱图会在滚轮停下约 180ms 后自动重新计算，非相机天空投影则直接重绘。
- 滚轮事件只在 `ice_halo` 的主画面和 PGOM 画布上消费，并阻止页面滚动；`divergent_halo` 不采用这一交互。

### 几何

- 单位外接圆直径；正六边形侧面距离 `A_REF = √3/4`；`height` 即高径比 `L/D`。
- 面序：0–5 竖直侧面；6–11 上锥面；12–17 下锥面；18 顶盖；19 底盖。棱柱只有 8 个面（顶=6、底=7），锥面 20 个面。
- 顶盖/底盖不是独立输入：由 `L/D`、各侧面的**实际面距**和锥高比例/楔角推导（`deriveFaceCaps`）。
- 手动 `faceD` 只读取侧面项；旧式全长度数组里的顶/底项会被忽略并重新推导。`buildCrystalData` 返回 `faceDApplied` 表示手动面距是否真的生效；页面在失效时清空手动面距。
- 手动面距有效时，`buildCrystalData` 还会输出真实多边形数据 `polyN/polyV/polyCdf`，供 GPU/CPU 内核按面积 CDF 做入口采样。
- `type: 2` 是冰晕页专用的灰体占位，返回 `faceCount: 0` 的几何 stub；发散光页不支持灰体。
- 两页的高度滑条统一为 `L/D 0.001–20` 的对数刻度（`HaloCrystal.heightToT/tToHeight`）。冰晕页 PGOM 面板自己的 `pgAspect` 仍是独立的 0.02–20，不随几何晶体的下限调整。
- 冰晕页 PGOM 的 D 只有一个编辑入口：每颗冰晶形状卡片里的「外接圆直径 D（PGOM）」。PGOM 面板不再有独立的 D 滑条；固定取向模式取当前选中冰晶的 D，列表平均按各颗冰晶自己的 D 计算（自动取样预算按列表最大 D 计算）。

### 编辑器范围（`HaloCrystal.LIMITS`）

| 项 | 范围 |
|---|---|
| `height` L/D | 0.001–20 |
| `upper` / `lower` | 0–1 |
| `wedge` | 0.1°–89.9° |
| `zenMean` | 0–180° |
| `zenStd` | 0–90°（0 可由对数滑条拖到最左得到） |
| `azMean` | 0–360° |
| `azStd` | 0–90°（高斯/拉普拉斯显示对数滑条） |
| `rollMean` | 0–360° |
| `rollStd` | 0–90° |
| `grayG` | 0–0.95 |
| `diameterUm`（仅冰晕页 PGOM） | 1–200，缺省 24 |
| 单文件冰晶数 | ≤ 512 |

天顶 σ 滑条上限：所有预设与自定义分布统一为 90°（`zenStdUiMax`），使用 0.01°–90° 的对数滑条。方位角 σ 与滚转 σ 同样使用 0.01°–90° 对数滑条；方位角/滚转均值使用线性滑条并覆盖 0–360°。天顶角均值仍按物理范围 0–180°。

## 内核契约

`kernel.js` 的 `traceSrc` 是受限方言：`@f/@fv/@iv/@bv` 是类型标注，`func` 是函数关键字；只允许标量运算和 `return`，不能使用 JS 模板反引号或 `${}`。`kernelToJS` / `kernelToGLSL` 分别转成 Worker JS 和 GLSL。

- 取向采样顺序：roll → zen → az。取向基 `Rz(az-π)·Ry(-zen)·Rz(roll)`，与原先的 Lumice 对齐实现一致。
- 入口采样：按 `cos·area` 选择入射面；若 `faceD` 生效则使用实际多边形面积 CDF，否则使用规则面参数采样。
- 折射/内反射：每个晶体最多 16 步（`maxSteps` 可提前截断），最多输出 `K` 个出口槽，权重低于 `wmin` 截止。
- `maxSteps` 是按旧循环边界传入的：`ice` 传 `hits+1`（对应旧的 `b <= hits`），`divergent` 传其配置的 `hits`（对应旧的 `b < hits`）。
- 数值稳定性约定：无分支求交、相对容差近似 tie 时“先出现者胜”、命中后重投影到离开的面、全反射判据留 `1e-6` 余量且不在双条件循环里用 `continue`。这些细节保证 GPU/CPU 一致，修改前请先看测试。
- `kCapProfile` 仍在共享内核中：冰晕页传中性参数（`capScale=1, capT=0, capSoft=0, ...`）；发散光页用它做有限光锥的柔边强度剖面。`kSampleRoll` 的拉普拉斯仍用页面统一常数 `0.4636σ`；天顶与方位的拉普拉斯宽度由 `zenLaplaceScale` 参数传入。
- 宿主 shim（页面提供）：`rnd(), fr(), planeX/Y/Z/D(i), areaOf(i), kindOf(i), polyOn(), polyCount(i), polyVX/VY/VZ(i,k), polyCdfAt(i,t), projSet/Get(i,v), emit(slot,x,y,z,w), trapX/Y/Z`。宿主还负责波段、太阳/光源采样、相机、灰体和渲染输出。

`traceVs` 的 GPU 侧和 CPU Worker 侧都只做宿主接线；两页不要再内联一份 `kTraceCrystal` 或其取向采样器。

## 导出/导入格式（halo-crystals v1）

两页冰晶区的「导出冰晶设置 / 导入冰晶设置」使用同一份 JSON。导出文件名均为 `halo_crystals.json`；导入会**整体替换**当前冰晶列表（发散光页参与其撤销栈）。

```json
{
  "format": "halo-crystals",
  "version": 1,
  "source": "ice_halo.html",
  "crystals": [
    {
      "name": "柱状",
      "weight": 1,
      "type": "prism",
      "height": 1.2,
      "upper": 0.3,
      "lower": 0.3,
      "wedge": 28,
      "zenDist": "laplace",
      "zenMean": 90,
      "zenStd": 1.5,
      "azDist": "uniform",
      "azMean": 0,
      "azStd": 0,
      "rollDist": "uniform",
      "rollMean": 0,
      "rollStd": 0,
      "lateralFaceDistances": null,
      "preset": "column",
      "diameterUm": 24
    }
  ]
}
```

- `format` 必须为 `"halo-crystals"`，`version` 当前为 `1`；`source` 只作来源标记，导入时忽略。
- 分布用语义名：`zenDist`、`azDist`、`rollDist` 都是 `uniform/fixed/gaussian/laplace`。文件中**不写**页面内部的 `zenMode/azMode/rollMode` 数字；导入时按目标页编码转换。
- 兼容旧版 v1 文件：`azDist` 缺失按 `uniform`，`azMean/azStd` 缺失按 0。方位分布被隐藏时均值/σ 仍会保存。
- 普通冰晶：`type` 为 `"prism"` 或 `"pyramid"`（兼容旧的数字 `0/1`）。`height/upper/lower/wedge` 为形状参数。
- `lateralFaceDistances`：只有手动面距真的生效时才写数组，否则为 `null`。棱柱 6 个、带锥面的锥体 18 个；锥高全为 0 的锥体退化后按棱柱处理（6 个）。顶/底盖永远不会写入文件，导入时由共享几何重新推导。失效的旧 `faceD` 不会被复制。
- 灰体：`{ "name": "...", "weight": 1, "type": "gray", "grayG": 0.42 }`（可带旧数字 `type: 2`）。不写形状/取向字段；冰晕页导入时补上内部默认值。
- `preset`：已知 key（`column/plate/parry/lowitz/random`）保留，其余写成 `"custom"`；两页的预设下拉都新增了「自定义（保留当前值）」。
- `diameterUm`：只有冰晕页写；它对应每颗晶体的 PGOM 外接圆直径 `D`。导出时若当前 `D` 缺失或不在 1–200，则写默认 24。发散光页导出省略此字段；导入冰晕页时缺失则默认 24，超出 1–200 则报错；导入发散光页时忽略并提示。
- 导入后 `id` 按顺序重排为 `1..N`，不读取文件里的 id。
- 发散光页不支持灰体：遇到灰体条目会跳过并继续导入其余条目，状态行报告跳过数量；若全部条目都是灰体则整次导入失败并说明原因。冰晕页完整支持灰体。
- 文件校验失败不会改动当前冰晶列表。UI 会把 `HaloCrystal` 抛出的中文原因（含“第几颗/名字/字段/范围”）显示在状态行。UI 文件上限 8 MB。
- 导出在返回前会用同一读取器做一次往返校验，因此不会生成连本页都无法导入的文件；若当前内存中的设置本身越界，导出会报错而不是写出坏文件。

### 跨页能力差异（有损点）

- 冰晕页 → 发散光页：灰体会被跳过；`diameterUm` 被忽略。
- 发散光页 → 冰晕页：`diameterUm` 缺失，普通晶体统一取 24。
- 冰晕页 → 发散光页 → 冰晕页：上述 D 会回到默认 24；其余可表示字段保持一致。
- 文件中的 `zenDist/azDist/rollDist` 有意义，隐藏分布下的均值/σ 也会原样保存（即使该分布当前不使用它们）。

## 测试

提交在仓库里的纯 Node 回归（无需浏览器）：

```bash
node --test "tests/halo/*.test.mjs"
```

覆盖：

- `crystal.test.mjs`：共享 API/编码、预设默认、几何哈希黄金（来自重构前的发散光黄金快照）、手动面距顶底盖推导、高度/σ 映射、JSON 编解码跨页往返（含固定 roll）、方位字段的旧文件兼容及范围校验、灰体跳过、非法文件拒绝、输入不被修改、失效 `faceD` 导出为 `null`。
- `kernel.test.mjs`：受限方言与转译器契约、数值稳定性标记、对重构前内核的 16 条光线功能黄金对比（包含面距多边形入口、有限光锥柔边、高折射率全反射、多出口槽）、方位均匀/固定/高斯/拉普拉斯采样、固定 roll 与历史编号兼容、`laplaceScale` 只影响拉普拉斯分支、`maxSteps` 截断。
- `pages.test.mjs`：两页都加载共享模块、不再内联旧内核/几何/预设/LUT、三轴取向控件与 GPU/CPU 接线、固定 roll 的仅均值控件语义、高度与 σ 控件统一、PGOM 的 0.02–20 范围未被改动、PGOM 方位/固定滚转计划及各向同性/镜像对称判定、ice 专属的滚轮 FOV 步进/夹取与两页导出/导入控件和状态提示接线。

需要真实浏览器（GPU 着色器编译、CPU Worker、DOM 导入导出）的验证仍建议用本地的 `tools/cdp.mjs` 做一次冒烟；它与基线执行器一样属于本地测试基建，不入版本库。发散光页的渲染回归：

```bash
node baseline/run.mjs --check
```

## 变更指引

- 改取向分布种类/编码：同步 `ZEN_KINDS/AZ_KINDS/ROLL_KINDS/PAGE_MODES/canonical*`、内核取样与宿主接线、两页标签、PGOM 计划、JSON 字段和测试。
- 改几何：先改 `crystal.js`，跑几何哈希；如果是有意的行为变化，用新表现重新生成 `tests/halo/geometry-golden.json`，并确认基线/截图。
- 改追迹数值逻辑：先跑 `kernel.test.mjs` 的黄金对比；确认两页 GPU 编译和 CPU 路径，以及 `baseline/run.mjs --check`。
- 改导出字段：只做向后兼容的追加，或提升 `CRYSTAL_VERSION`；保持文件中不出现页面内部数字编码。
