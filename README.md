# 随笔 · Notes

个人小实验/随笔的静态站点。每个条目是一个独立的单文件 HTML。

## 目录

- `index.html` — 首页，卡片列表（条目写在文件底部的 `NOTES` 数组里）
- `divergent_halo.html` — 发散光冰晕（有限距离光源）
- `ice_halo.html` — 平行光冰晕（太阳）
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

## 同步工作区里的应用

`sync.sh` 会把工作区里的最新版本复制进来：

```bash
./sync.sh && git add -A && git commit -m "sync apps" && git push
```
