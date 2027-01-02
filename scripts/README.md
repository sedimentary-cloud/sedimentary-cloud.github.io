# Nacreous Mie LUT tools

本目录存放需要纳入版本控制的离线构建源码。旧的 `tools/` 是本地忽略目录，源码不在仓库中。

## `build_nacreous_lut.py`

生成页面使用的七波段 Mie 查找表，输出结构兼容 `nacreous_clouds.html` 的 `window.__MIE_DATA__`：

```powershell
python scripts/build_nacreous_lut.py
```

默认写入 `out/nacreous-lut.json`。脚本依赖 `numpy` 和 `scipy`；`--output` 可指定输出路径，`--quadrature-nodes` 可调整对数正态积分的基础半径节点数（默认 720，并额外加入每个分布的中位半径）。

表包含冰（n=1.310）和 NAT（n=1.430）两种无吸收等效球，每物种包含七波段、320 个前向加密散射角、44 个有效半径和 11 个几何标准差的网格。每个粒径点使用解析 Mie 级数计算 `Q_ext`、`Q_sca`、消光和归一化相函数，再按对数正态数谱积分。输出保存 550 nm 相对消光，以及每单位 550 nm 消光光深的散射源项，便于和现有的七波段云渲染着色器直接对接。

脚本只生成 JSON，不会改写 `nacreous_clouds.html`。

测试：

```powershell
python -m unittest discover -s tests/mie -v
```
