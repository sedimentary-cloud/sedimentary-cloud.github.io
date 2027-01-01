# 大气 LUT 黄金回归

运行：

```powershell
node tests/atmosphere/run.mjs
```

运行器不依赖第三方包：自带静态服务器，自动启动本机 Chrome/Chromium 的 headless + SwiftShader WebGL2，页面内烘焙 RGBA16F LUT，再按采样像素与 `golden.json` 比较。默认容差为绝对 `1e-5`、相对 `2e-4`。

## 固定用例

| case | medium | 多次散射 | 航空透视 | 太阳高度 | 观察高度 | 霾浓度 |
| --- | --- | --- | --- | --- | --- | --- |
| `polar-twilight` | `polarTwilight` | `full` | `farFieldAngular` | −2.9° | 0.01 km | 100%（`3e-6`） |
| `snow-dust-gold` | `snowDust` | `averageSingle` | `cameraShadowed` | 12.5° | 0.00172 km | 50%（`1e-4`） |

每个 case 烘焙透射率、多重散射、Sky-view，以及适用的 Irradiance 和航空透视 LUT。黄金文件共保存 **115 个采样像素**（含 RGBA），每张 2D LUT 取 4×4 点，航空透视取 3 个切片 × 3×3 点。

钻石尘的航空透视黄金用例使用白色阴影贴图和单位矩阵，只验证大气积分和阴影采样的数值通路；真实场景的阴影变化由页面现有渲染回归负责。

## 基线来源与更新

当前 `golden.json` 是在重构前由两页当时的 GLSL 着色器直接提取生成，不是用共享模块自我验证。重构后共享模块必须以默认容差通过。

只有确认要改变画面/物理时才更新基线：

```powershell
node tests/atmosphere/run.mjs --update
```

更新后必须检查 diff 中的采样值变化，并在提交说明里写明原因。

`run.mjs` 还会检查各页确实加载共享脚本、贝母云/钻石尘调用对应的 mode/policy、不再保留私有的通用大气或阴影辅助函数，以及 Cloud Lab 选中 `cleanRayleigh` 并调用共享的透射率 / Sky-view / `full` 多次散射构建器；当前为 25 项契约检查。

`cleanRayleigh` 是 Cloud Lab 新增的晴空介质，目前只进入源码契约（页面冒烟），没有加入上面的固定 LUT 黄金用例；黄金用例仍以重构前两页的旧输出为基线。
