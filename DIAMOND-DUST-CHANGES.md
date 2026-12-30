# Diamond Dust 修改索引

用途：把用户提出的修改要求对应到提交和源码入口。查找时优先按符号名搜索，行号会随代码变动。
最后记录到提交 `f992059`（2026-12-30）；本索引自身的后续维护见该文件的 Git 历史。

入口：
- 逻辑与着色器：`tools/diamond-dust.js`
- 控件与文案：`tools/diamond-dust.src.html`
- 回归脚本：`tools/dd-harness.html`
- 单文件产物：`diamond_dust.html`

`tools/` 是本地工作源（目前被 `.gitignore` 排除），提交到仓库的是重新嵌入后的 `diamond_dust.html`；改完源后运行 `node tools/embed-diamond-dust.mjs`。坐标约定保持世界坐标、Y 轴向上。

## 本轮逐条需求

| 用户要求 | 提交 | 源码位置 |
| --- | --- | --- |
| 相机 X/Y/Z 滑杆改为 Minecraft 式移动；限制地图边界，给木屋与围栏加空气墙 | `56e84fd` | `diamond-dust.js`：`CAMERA_BLOCKERS`、`CAMERA_RADIUS`、`cameraBlockedAt`、`moveCameraAxis`、`moveCameraBy`、`updateCameraFlight`；`diamond-dust.src.html`：相机区的 `moveHelp`、`gestureHint`、`crosshair` |
| 默认冰晶密度与亮度增益各减半 | `3707d21` | `SCENE_PRESETS`：`crystalDensity:34.5`、`nearBrightness:0.025`；`RANGE_BINDINGS` 的密度格式化；`diamond-dust.src.html` 的 `crystalDensity`（步进 0.5）、`nearBrightness` |
| 活动范围放宽到群山、改用圆柱空域、高度至少到山顶 | `3707d21` | `MAP_RADIUS`、`CAM_LIMITS`（高度上限 160）、`clampCameraPlan`、`MOUNTAIN_GRID`、`mountainHeightAt`、`cameraFloorAt`；`computeMountainLightVP` 的取景 |
| 双击 W 切到 25 m/s 疾飞，并能退出 | `d2e7173` | `FLIGHT_SPEED`、`FAST_FLIGHT_SPEED`、`DOUBLE_TAP_W_MS`、`fastFlight`、`lastWDown`、`setFastFlight`、`resetFlightBoost`、`updateCameraFlight` 与 `keydown` 分支；`diamond-dust.src.html` 的 `flightSpeedBadge` |
| 复位不能丢鼠标视角；彻底删除鼠标拖动回退，任何时候都不回退 | `5719967` | `resetCamera`、`requestMouseLook`、`pointerLockPending`、`pointerlockchange`、`pointerlockerror`；`pointerdown` 只有 touch/pen 才进 `startDrag`；`dblclick` 复位路径 |
| 蓝天略偏紫，往绿色方向微调 | `402d53f` | `atmosphere()` 中的 `skyR=0.96`、`skyG=1.06`、`zenith`、`horizon`（再派生 `horizonWarm`、`fogAway`、`fogSun`） |
| 冰晶密度越过 33 颗/m³ 时远场日晕突然出现/消失 | `4e4021b` | `VOLUME_FS`：去掉 `uDustSigma>0.00001` 硬切，只保留 `uDustSigma>0.0`；`renderFrame` 的 `dustOn` 改为 `crystalDensity > 0.0` |
| 恢复可调远/近相对亮度的滑块 | `fe9a048` | `SCENE_PRESETS.farBrightness`、`FAR_BRIGHT_MIN/MAX`、`RANGE_BINDINGS` 的 `farBrightness`、`VOLUME_FS.uFarBrightness`、`renderFrame` 的 `uFarBrightness` 上传；UI 的「近场亮度 / 远场亮度」 |
| 远山不投阴影；近场逐晶闪光和远场散射也要吃山影 | `8d11d3a` | `MOUNTAIN_VERTEX_START/COUNT`、`computeMountainLightVP`、`RT.shadowFar*`、`makeShadowTarget`、`rebuildShadow`、`GLSL_MOUNTAIN_SHADOW`、`mountainShadow`、`mountainShadowVol`、`renderFrame` 的远景阴影 pass，以及 scene/volume/particle 三处的阴影采样 |
| 冰晶盒/霾盒 Y 改为 0–200 m；风速上限 10 m/s；动态模糊默认 40° | `6175a60` | `BOX_DEFAULTS`；`diamond-dust.src.html` 的 `windSpeed max=10`；`S.windSpeed` 的初始夹取与 `onParamChange('windSpeed')`；`SCENE_PRESETS` 的 `motionBlur:40` |
| 冰晶盒 Y 最大值恢复 750 m；为近晶加入 Gamma 尺度谱（大冰晶更亮），并加前端形状参数 | `d66d465` | `BOX_DEFAULTS.crystalYMax`；`SIZE_SHAPE_MIN/MAX`、`SIZE_RNG_SEED`、`sizeGaussian`、`sampleGamma`、`nextSizeBrightness`、`refreshCrystalSizes`、`scheduleCrystalSizeRefresh`、`ensureParticleCapacity`、`S.sizeShape`；`diamond-dust.src.html` 的 `sizeShape` 滑杆（0.5–8，默认 2.00）；`__DD__.crystalSizeStats` |
| 冰晶盒 Y 最小值较高时，地面出现不应有的密集闪光 | `23df533` | `updateActiveParticles` 的 `nearRayWeightNorm = volume / hitArea`；`PARTICLE_VS` 的 `uRayWeightNorm`、`rayVol`、`jacN`、`rayWeight`，对近晶亮度做光线体积与立体角加权；回归用例「crystal Ymin=1 does not overfill lower near-field glints」 |
| 散射表 8 位对数精度/动态范围不足：改为每通道 16 位 log16、32 个自然对数单位、0 码精确零；上游 ice_halo 散射表导出改为 DDSCT/2 PGF16v1，并兼容旧 DDSCT/1 导入 | `0d3f6a4` | `tools/lut-log16.mjs` 的 `LOG16_RANGE`、`encodeLog16Interleaved`；`geo-pgf-to-diamond-dust.mjs` / `pgom-to-diamond-dust.mjs` / `bake-diamond-dust.mjs` 的 log16 输出与 `out/diamond-dust-lut.json` v5；`diamond-dust.js` 的 `LUT_ENCODING_16`、`readDdsctBuffer`；`diamond-dust.src.html` 的 `lutFile accept`；`ice_halo.html` 的 `DDSCT_PROTOCOL`、`ddsctQuantizeLog16`、`ddsctMakeBlob`、`__ddsctScatter` |
| 钻石尘光点渲染性能：两个 lobe 共用同一位置、四边形、LUT 与距离路径，合并为每颗晶体一次实例化绘制 | `b0246b6` | `PARTICLE_VS` 的 `aSweepA0/B0`、`aSweepA1/B1`、`lobeContribution`、公共 `baseLum`；`PARTICLE_FS` 的 `vLobeGain0/1` 与逐 lobe `softLimitGlint`；`particleVao` 合并 VAO 与单次 `drawArraysInstanced`；脉冲 `hEv` 提前裁剪 |
| 近晶改为固定世界坐标的 1 m 晶胞，相机只流式选择可见晶胞；平均散射改为从 0.3 m 贯穿到盒出口/实体表面，用粗表采样且不受光点远界影响；光点保留全表并在远界前 16% 平滑淡出 | `f992059` | `PARTICLE_CELL_SIZE/BLOCK/MARGIN`、`particleCells`、`particleVisibleCells`、`retireParticleCell`、`addParticleCell` 的 saved 槽迁移、`updateActiveParticles`、`flushParticleSlotUploads`、`particleAdvection`、`windFallDispY`；`PARTICLE_VS` 的 `aLocal.xyz+uWindWorldDisp` 与有界抖动；`VOLUME_FS.tStart`；`buildCoarseLut`、`lutCoarseTex`、`uploadActiveLut`；UI 的「光点远界」「平均散射亮度」与两层观察按钮 |

## 前序功能入口

| 需求主题 | 提交 | 源码位置 |
| --- | --- | --- |
| 近晶数量不再固定，改由密度计算；取消总亮度归一化，加入远尘密度口径（最初按距离带，后来由世界盒替换） | `78015b5` | `crystalDensity`、`CRYSTAL_SIGMA`、`NEAR_BRIGHT_UNIT`、`glintGainPerCrystal`、`updateActiveParticles`；`VOLUME_FS.uDustSigma`；`PARTICLE_FS` 的 `uGlintGain` |
| 冰晶/霾用独立世界坐标盒裁剪，远处只做体积平均 | `0a60c96` | `BOX_DEFAULTS`、`crystalBoxBounds`、`hazeBoxBounds`、`rayBoxInterval`、`updateActiveParticles`；`VOLUME_FS`/`SKY_FS` 的 `uCrystalMin/Max`、`uHazeMin/Max` |
| 区域盒边界从滑杆改为数字输入 | `b01ee0f` | `BOX_IDS`、`boundNumbers`、`syncNumber`、`syncAllNumbers`、`bindNumber`；`diamond-dust.src.html` 中 12 个 `type=number` 输入 |
| 每次脉冲可随机偏向暖/冷色，默认 50% | `c5c09f6` | `SCENE_PRESETS.pulseTint`、`RANGE_BINDINGS`；`PARTICLE_FS` 的 `uPulseTint`、`pulseTinted`；`renderFrame` 的 `uPulseTint` 上传 |
| 蓝天底色随太阳高度做 Rayleigh 校正 | `97703eb` | `atmosphere()` 的 `airMass`、`rTint`、`gTint`、`bTint`；后由 `402d53f` 在同处加 `skyR/skyG` |
| 全局时变风场（风速起伏、风向摆动、周期） | `ce619bf` | `windAtTime`、`advanceWindDisplacement`、`WIND_ADVECT_SCALE`；`SCENE_PRESETS` 的 `windGust/windVeer/windPeriod`；`uWindWorld`、`uWindAdvect` |
| 圆形散景与胶囊拖影；快门动态模糊 | `0056c76`、`35a193b` | `PARTICLE_VS` 的 `motionPx`、`uExposureTime`；`PARTICLE_FS` 的 `cocPx`、`sigmaAlong`、`halfPx`；`motionBlur` 控件与预设默认 |
| 三张预设散射表重烘到 5000M 光线，改用等方差拉普拉斯天顶 | `0f7f817` | `LUT`、`LUTMETA`；烘焙与转换脚本 `tools/dd-geo-bake.mjs`、`tools/geo-pgf-to-diamond-dust.mjs`、`tools/embed-diamond-dust.mjs` |

更早的逐提交日志可用：

```powershell
git log --oneline --reverse -- diamond_dust.html
```

## 维护规则

- 每次用户提出可验证的修改并完成后，在本文件「本轮逐条需求」追加一行：需求摘要 → 提交 → 源码符号/控件 ID。
- 优先记录稳定的函数、常量、uniform、控件 ID；行号会变化，不写死行号。
- 如果改动同时修改默认值与实现，两者要分别写入，例如本轮的 `BOX_DEFAULTS`、`SCENE_PRESETS` 和着色器 uniform。
- README 只保留用户可见功能，不把这份开发索引的细节写进 README。
