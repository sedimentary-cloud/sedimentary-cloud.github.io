# 渲染回归基线

这里保存的是**用户确认过的正确渲染表现**，用来防止以后的改动造成回退。

## 里面有什么

| 文件 | 说明 |
|---|---|
| `cases.mjs` | 用例定义：场景、参数、CPU 路径、seed、容差 |
| `baseline.json` | 每个用例记录下来的指标（8 档径向亮度、总亮度、亮像素占比） |
| `<case>.png` | 每个用例的参考截图，方便人眼比对 |
| `run.mjs` | 执行器（依赖 `tools/cdp.mjs`，属于本地测试基建，不进版本库） |
| `rainbow.mjs` | 水滴彩虹物理基线执行器：`--update` / `--check` |
| `rainbow-baseline.json` | 水滴彩虹 CPU raw trace 的 9 波段主/副虹角基线 |

## 已确认的用例

- **`lumice-cpu`** —— Lumice 发散光预设，CPU 路径，256²、1M 光线、seed 12345。
  **正确表现 = 中心亮斑 + 薄片光柱。**
  （2026-12-13 修正棱柱盖面入口采样后确认；此前记录的"只有亮斑、没有光柱"是盖面入射被
  压到一条弦上的产物，属于 bug 输出，已作废。）
- **`city-cpu`** —— 陆家嘴-外滩预设，256²、30 万光线。射灯 50% 柔边（155 盏），
  片状 plate 高/宽比 0.01（宽 = 2R = 1.0，故 height = 0.01）。
- **`xiwu-prism-cpu`** —— 西乌旗，把 plate（晶体 1）设成棱柱，作为锥面对比的基准。
- **`xiwu-cone001-cpu`** —— 锥高占比 0.01，应与棱柱几乎一致（差值只有几个百分点，来自厚度变化）。
- **`xiwu-cone050-cpu`** —— 锥高占比 0.5，应与棱柱明显不同（径向分布不同，不是简单缩放）。

## 水滴彩虹物理基线

`rainbow.mjs` 会把内反射显示范围固定为 1–3 阶（4 个输出槽）再取 32768 条 CPU raw 光线，避免页面默认阶次变化影响基线。
`rainbow.mjs` / `rainbow-baseline.json` 记录固定 seed、固定 32768 条 CPU raw 光线的
128 段渲染色散采样行为（源光谱编辑仍为 9 段）：

- 球形点光源的主虹最大角、副虹最小角（逐波段）；
- 球形太阳高度 20°/70° 的图案不变；
- 有限太阳圆面 0.53°/1.5° 对角散边的平滑；
- 旋转椭球 aspect=1 与球形一致、oblate 0.75 改变彩虹；
- 同时用解析主副虹公式检查（容差 0.03°）。

```bash
node baseline/rainbow.mjs --check    # 需本地 8765 静态服务器与 CDP Chrome
```

GPU/CPU 逐光线一致性由 `tools/rb-parity.mjs` 单独检查。

## 怎么用

```bash
# 只检查，不改动（改动后先跑这个）
node tools/baseline.mjs --check      # 或 node baseline/run.mjs --check

# 确认新表现是对的之后，重新记录基线
node tools/baseline.mjs --update
```

`--check` 全部通过时退出码为 0，有失败时非 0，方便接到脚本里。

## 为什么只收 CPU 路径

CPU 路径是确定性的：同 seed、同预算，结果逐位可复现（实测 `Δ0.0%`）。
GPU 路径的曝光/色调映射与 CPU 不同，不能逐像素对比；它的正确性由另一套检查保证：

```bash
node tools/div-diff-05.mjs     # GPU 与 CPU 逐条光线对比，要求"槽数相同、maxΔdir = 0"
```

## 改代码时的建议顺序

1. `node tools/baseline.mjs --check` —— 先确认没动坏已确认的表现；
2. 改代码；
3. 再跑一次 `--check`；
4. 如果某个用例失败且**新表现才是对的**，先肉眼确认截图，再 `--update` 并把新截图连同改动一起提交；
5. 涉及锥面/光路时，额外跑 `node tools/div-diff-05.mjs` 确认 GPU 与 CPU 仍然逐位一致。
