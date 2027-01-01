# 随笔 · Notes — 共享冰蓝界面层

7 个光学实验页和首页共用同一套界面 token；实验页的公共控件由 `theme.css` 提供，`ui.js` 只负责让原生滑杆的填充比例与当前值一致。

## 接入

页面自己的 `<style>` 之后加载共享层。各页历史 CSS 仍保留部分局部规则，但通用 token 已全部移到这里，公共组件的最终样式由后加载的共享层接管；新规则不要再在页面里重复定义背景、面板、强调色、字体和基础控件。

```html
<link rel="stylesheet" href="assets/ui/theme.css">
<script defer src="assets/ui/ui.js"></script>
```

标准实验页使用 `body` → `#app` → `#stage` / `aside` 结构；`aside` 内固定为三段：

```html
<header class="sideHead ui-panel-head">…</header>
<div class="sideScroll">…details.sec…</div>
<footer class="sideFoot">…</footer>
```

旧式双栏页面（焦散、彩虹）使用相同三段，只是外层布局为 `body > #stage + aside`。

首页不套用实验页的全屏应用外壳，只引用 token，并以 `body.ui-home` 保留自己的卡片网格和文档滚动。

## 唯一基准

| 项目 | 值 |
| --- | --- |
| 背景 / 面板 | `#070c14` / `#0b1420` |
| 卡片 / 输入底色 | `#0a121d` / `#09121d` |
| 边框 | `rgba(157,198,232,.14)`；强调边框 `.44` 透明度 |
| 正文 / 次级 / 弱化 | `#eaf3fc` / `#c2d6e8` / `#7e96ae` |
| 冰蓝强调色 | `#a5dcff`，高亮 `#d3f1ff` |
| 字体 | `Avenir Next` 栈；数值、单位、分区标题和代码用等宽栈 |
| 圆角 | 小控件 6px / 控件与按钮 8px / 浮层和卡片 10px |
| 侧栏宽度 | `372px`（`--ui-panel-w`） |
| 窄屏断点 | `860px`，唯一一套上下分区规则 |

完整值在 `theme.css` 顶部；旧页面曾使用的 `--bg`、`--panel`、`--accent` 等名称已作为兼容别名指向 `--ui-*`，新代码请直接使用 `--ui-*`。

## 基础组件

- 标题区：`.ui-panel-head` + `.ui-head-row` + `.ui-kicker` + `.ui-page-title`（中文主标题 + `.ui-title-en` 英文副标题）+ `.ui-tagline` + `.ui-back`
- 折叠分区：`details.sec` + `summary` + `.secBody`，展开/收起符号由共享层绘制
- 滑杆行：`.ctrl` / `.ctrlTop` + `input[type="range"]`；旧式 `.row` + `input[type="range"]` 也使用同一视觉
- 输入与下拉：统一的 `input[type="text"]`、`input[type="number"]`、`textarea`、`select`
- 按钮层级：基础按钮、`.primary`、`.danger`、`.ghost`、`.presetBtn.on` / `[aria-pressed="true"]`
- 底部操作栏：`.sideFoot`、`#actionBar`、`#actions`，主操作按钮加 `.primary`
- 舞台 HUD：`#hud`、`#readout`、`#stageTools`、`#gestureHint`、`#legend`、`.stageGlass`

## 不应被主题覆盖的颜色

彩虹光谱、焦散类别曲线、色温与灯色、暖色提示、成功和错误状态都有语义。只把控件外壳、强调色和交互态映射到冰蓝 token，不要把这些科学颜色改成蓝色。
