# DDLUT3D/1：发散光钻石尘 3D 散射 LUT 导入格式

这是**散射相函数表**，不是调色 LUT。一个文件同时描述一个完整的 3D 角分布和可选的体采样低阶表；导入成功后立即替换当前活动 LUT，只影响当前页面会话。刷新页面或点击「恢复内置」会回到 HTML 内嵌的默认表。

生产者：`divergent_dust.html` 使用本格式导入；`ice_halo.html` 的「几何光学 → 散射表导出 → 3D 散射 LUT → Divergent Dust」按本格式导出（默认 90 层、0–89°、1°/层、每层 500 万条光线，仅完整表；低阶表由导入端线性域派生）。

## 文件布局

所有整数都是小端。

| 偏移 | 长度 | 内容 |
|---:|---:|---|
| 0 | 8 B | ASCII 魔数 `DDLUT3D\0`（最后一个字节为 0） |
| 8 | 4 B | `headerLen`，uint32LE |
| 12 | `headerLen` | UTF-8 JSON 头 |
| `12+headerLen` | 见下 | 完整表 RGB8 载荷 |
| 随后（可选） | 见下 | 低阶表 RGB8 载荷 |

不能有多余尾随字节。扩展名为 `.ddlut3d`。

## JSON 头

必填字段：

```json
{
  "format": "DDLUT3D/1",
  "encoding": "rgb8log",
  "thetaBins": 901,
  "phiBins": 451,
  "altCount": 90,
  "altMinDeg": 0,
  "altStepDeg": 1,
  "lo": [-12.6069, -12.6695, -12.5969],
  "hi": [5.3931, 5.3305, 5.4031]
}
```

- `format` 必须为 `"DDLUT3D/1"`。
- `encoding` 必须为 `"rgb8log"`。
- `thetaBins`、`phiBins`：2–2048 的整数；实际还受 `MAX_TEXTURE_SIZE` 限制。
- `altCount`：2–512 的整数；实际还受 `MAX_ARRAY_TEXTURE_LAYERS` 限制。
- `altMinDeg`：有限数；`altStepDeg`：有限正数。第 `i` 层对应 `altMinDeg + i * altStepDeg`。
- `lo`、`hi`：各 3 个有限数（R/G/B 的线性对数值域），每通道必须 `hi > lo`。
- `name`：可选，最多 120 字符；缺省使用文件名。
- `description`：可选，最多 500 字符。

可选低阶表字段（必须成对出现）：

```json
{
  "coarseThetaBins": 226,
  "coarsePhiBins": 113
}
```

两个值都必须在 `[2, thetaBins]` / `[2, phiBins]` 内。它们存在时，完整表载荷后必须再接一份 `altCount × coarseThetaBins × coarsePhiBins × 3` 字节的低阶 RGB8 表。两者缺省时，运行时用完整表在线性域做约 1/4 分辨率的区域平均派生，维度为 `ceil(thetaBins/4)` 与 `ceil(phiBins/4)`（最小 2、不超过完整表）。

最大文件 640 MiB；完整表、低阶表各自最多 512 MiB 载荷。建议从 90×901×451 或更小开始。

## 轴与载荷顺序

完整表与低阶表的载荷均按：

```
((altIndex * thetaBins + thetaIndex) * phiBins + phiIndex) * 3 + channel
```

按顺序为 `alt → theta → phi → R,G,B`，每个值 1 字节。`channel` 0/1/2 是 R/G/B。

- `theta = thetaIndex / thetaBins * π`，范围 `0…π`（前向散射 → 后向散射）。
- `phi = phiIndex / phiBins * π`，范围 `0…π`；这是**折叠后的 `|φ|`**，不是 0…2π 的全天方位。
- `alt = altMinDeg + altIndex * altStepDeg`，单位为度，表示光源相对晶体的高度角。默认表覆盖 0…89°。
- 纹理上传尺寸：宽 `phiBins`、高 `thetaBins`、层数 `altCount`。GPU 以归一化纹理坐标对这三维线性插值。

表值应为**线性**散射辐射/相函数，不是 sRGB 显示值。默认表覆盖太阳/灯高度 0–89°，并使用水平片晶的上下镜像；其它晶体取向分布可以改变 alt 轴范围和层数。

## RGB8 对数编码

每个通道的字节 `q`：

```
q = 0        → v = 0（精确零）
q = 1…255    → v = exp(lo + (q - 1) / 254 * (hi - lo))
```

反向编码 `v > 0`：

```
q = clamp(round(1 + 254 * (ln(v) - lo) / (hi - lo)), 1, 255)
v <= 0 → q = 0
```

`lo`/`hi` 是三个通道共用的头字段，每通道独立。默认表是 3D 散射统计的 RGB8 对数表；导入文件可以用自己的范围，但必须让想要保留的正值落在 `[lo, hi]` 内，否则编码后会被钳到端点。

## 最小 Python 写文件示例

下面把形状 `(alt, theta, phi, 3)` 的线性 RGB 数组写成 `.ddlut3d`：

```python
import json
import struct
import numpy as np


def encode_rgb8(values, lo, hi):
    """values.shape == (..., 3), linear phase; returns RGB8 log uint8."""
    v = np.asarray(values, dtype=np.float64)
    lo = np.asarray(lo, dtype=np.float64)
    hi = np.asarray(hi, dtype=np.float64)
    q = np.zeros(v.shape, dtype=np.uint8)
    m = v > 0
    t = (np.log(v[m]) - lo) / (hi - lo)
    q[m] = np.clip(np.rint(1 + 254 * t), 1, 255).astype(np.uint8)
    return q


def write_ddlut3d(path, values, lo, hi, name="my snow halo",
                  alt_min_deg=0.0, alt_step_deg=1.0, coarse=None):
    v = np.asarray(values, dtype=np.float64)
    alt_count, theta_bins, phi_bins, channels = v.shape
    assert channels == 3
    head = {
        "format": "DDLUT3D/1",
        "name": name,
        "encoding": "rgb8log",
        "thetaBins": theta_bins,
        "phiBins": phi_bins,
        "altCount": alt_count,
        "altMinDeg": alt_min_deg,
        "altStepDeg": alt_step_deg,
        "lo": list(map(float, lo)),
        "hi": list(map(float, hi)),
    }
    payload = encode_rgb8(v, lo, hi).tobytes()
    if coarse is not None:
        c = np.asarray(coarse, dtype=np.float64)
        assert c.shape[0] == alt_count and c.shape[3] == 3
        head["coarseThetaBins"] = int(c.shape[1])
        head["coarsePhiBins"] = int(c.shape[2])
        payload += encode_rgb8(c, lo, hi).tobytes()
    header = json.dumps(head, separators=(",", ":")).encode("utf-8")
    with open(path, "wb") as f:
        f.write(b"DDLUT3D\0")
        f.write(struct.pack("<I", len(header)))
        f.write(header)
        f.write(payload)
```

`coarse` 的形状是 `(altCount, coarseThetaBins, coarsePhiBins, 3)`；不传时由页面自动派生。建议用归一化相函数：若将整张表乘以常数，场景亮度和曝光都会跟着变化。

## 页面入口

侧栏「3D 散射 LUT」→「导入 .ddlut3d」。显示导入成功前不会替换当前活动纹理；尺寸、魔数、JSON、编码、载荷长度任一不匹配都会报错并保留原 LUT。导入是会话级的，刷新页面或点击「恢复内置」回到 HTML 内嵌默认表。
