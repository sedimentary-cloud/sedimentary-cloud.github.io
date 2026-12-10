# 随笔 · Notes

个人小实验/随笔的静态站点。每个条目是一个独立的单文件 HTML。

## 目录

- `index.html` — 首页，卡片列表（条目写在文件底部的 `NOTES` 数组里）
- `divergent_halo.html` — 发散光冰晕（有限距离光源）；**本站既源码即发布页面**
- `ice_halo.html` — 冰晶折射光线追踪（尚未在首页挂卡片）
- `.nojekyll` — 关闭 Jekyll，避免下划线开头的文件被忽略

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

```bash
node tools/serve.mjs 8765            # 静态服务器（必须走 http，Blob Worker 才可用）
cmd /c tools\chrome-start.cmd        # 启动可 CDP 驱动的真实 Chrome（独立 profile）
node tools/smoke.mjs                 # 冒烟：导航 / 真实点击「开始渲染」/ 截图
```

测试脚本见 `tools/`，产物落在 `out/`（已 gitignore）。页面自带开发开关，可直接用
URL 参数驱动，例如 `?mode=gpu&rays=1e7&auto=1`、`?gpucheck=1`、`?probe=8`、
`?solo=plate`、`?dump=1`、`?gpuinfo=1`。
