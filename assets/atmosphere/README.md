# 共享大气模块

`atmosphere.js` 是 Nacreous Clouds、Diamond Dust 与 Cloud Lab 共用的 Hillaire 风格大气物理层。它只负责大气介质、通用 GLSL 数学和 LUT 着色器构建；场景着色、云/粒子积分、LUT 纹理分配和缓存仍由各页负责。

## 接入

在页面内联应用脚本之前加载：

```html
<script src="assets/atmosphere/atmosphere.js"></script>
```

页面读取一份 medium 配置，再从同一个模块获取着色器：

```js
const medium = AtmoCore.getMedium('snowDust');
const glsl = AtmoCore.glsl(medium);
const transFS = AtmoCore.shaderTransmittance(medium);
const multiFS = AtmoCore.shaderMultiScattering(medium, 'averageSingle');
const skyFS = AtmoCore.shaderSkyView(medium);
const irradianceFS = AtmoCore.shaderIrradiance(medium); // 仅配置了 irrW/H 时返回字符串
const aerialFS = AtmoCore.shaderAerial(medium, 'cameraShadowed');
const haze = AtmoCore.hazeScatter(medium, 50); // 百分比
```

## 三套 medium

| 字段 | `polarTwilight`（贝母云） | `snowDust`（钻石尘） | `cleanRayleigh`（Cloud Lab） |
| --- | --- | --- | --- |
| 行星/大气顶半径 | 6360 / 6460 km | 6360 / 6460 km | 相同 |
| Rayleigh 散射 / 标高 | `[5.802, 13.558, 33.1]e-6` / 8000 m | 相同 | 相同 |
| Mie 散射 / 吸收 | `1.5e-6` / `0.3e-6` | `3.996e-6` / `4.4e-6` | `0` / `0` |
| Mie 标高 / `g` | 1000 m / 0.8 | 1200 m / 0.8 | 1200 m / 0.8（未启用） |
| 臭氧有效吸收 | `[1.15, 1.60, 0.20]e-6` | `[0.650, 1.881, 0.085]e-6` | `[0.650, 1.881, 0.085]e-6` |
| 霾模型 | 固定 `3e-6`，标高 1000 m | `0.0002 × 浓度%`，标高 200 m | 固定 `0` |
| 地面反照率 | full 多散射的雪面 `[0.82,0.86,0.90]` | 场景 Lambert 环境项 `0.30` | full 多散射 `[0.26,0.27,0.26]` |
| LUT 尺寸 | 256×64 / 32×32 / 192×108 | 256×64 / 32×32 / 192×108 / 1×1 | 256×64 / 32×32 / 192×108 |

`polarTwilight.spectral` 还保存贝母云 7 波段 CPU 透射表的波长、Rayleigh 系数、臭氧截面和 300 DU 高斯廓线参数。该 7 波段表只服务云束颜色，仍由贝母云页面生成，但物理常数不再散落在页面里。

共享 GLSL 还提供通用归一化 Henyey–Greenstein 相位函数 `atmHgPhase(mu,g)`；页面可以在自己的场景着色器中叠加显式的前向散射层（例如太阳窄光环），无需复制 HG 核。`atmMiePhase(mu)` 等价于 `atmHgPhase(mu, medium.mieG)`。

## 两种多次散射模式

- `full`：Hillaire 高阶反馈，64 方向 × 20 步，包含地面反弹和 `L2/(1-f)`。贝母云与 Cloud Lab 的晴空使用。
- `averageSingle`：32 方向 × 32 步，各向同性单散射平均，跳过向下到地面的方向。钻石尘使用，保持其原有低成本近似。

两者是有意的物理/性能差异，不是配置漂移；改其中一种不会悄悄改变另一页。

## 两种航空透视策略

- `farFieldAngular`：32³ 固定体积，按 `(azimuth,elevation,distance)` 采样，远至 80 km，无场景阴影。贝母云使用。
- `cameraShadowed`：相机视锥 + 对数深度切片，读取建筑和远山阴影图；尺寸与近远界由 `snowDust` 配置。钻石尘使用。

钻石尘另外的 shader 仍使用 `AtmoCore.glslShadow` / `AtmoCore.glslMountainShadow`，与实际航空透视策略共享同一份阴影采样代码。

Divergent Dust 是月夜、局部盒霾模型，不接入这套 Hillaire 介质与 LUT；它只复用 `AtmoCore.glslShadow` 和 `AtmoCore.glslMountainShadow` 两组阴影采样 GLSL，避免与钻石尘的相机阴影策略重复。

Cloud Lab（`cloud_lab/`）是独立的体积云实验：它只向本模块要 `cleanRayleigh` 的透射率、Sky-view 与 `full` 多次散射 LUT，云体噪声、包围盒、体积积分和 Hillaire octave 多次散射都在项目自己的代码里。Cloud Lab 目前不做航空透视，所以没有选用 aerial policy。

## 修改规则

1. 基础物理常数改 medium 或共享模块，不在页面里写第二份 GLSL。
2. 新的多次散射或航空透视必须作为显式 mode/policy 加入共享模块；页面负责选型，不复制基础核。
3. 修改后运行 `node tests/atmosphere/run.mjs`。黄金基线覆盖固定太阳高度、观察高度和霾浓度下的 LUT 采样像素，以及接入页的源码契约。
