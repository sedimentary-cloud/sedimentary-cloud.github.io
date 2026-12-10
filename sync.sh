#!/usr/bin/env bash
# 本站点采用「单文件即发布」布局：根目录的 divergent_halo.html 同时是源码与线上页面。
# 本脚本只做一件事：保证侧栏标题右上角的「← 随笔」返回链接存在（幂等）。
# 依赖：node（仅用于 UTF-8 安全的字符串替换，不依赖仓库外的任何脚本）。
set -e
cd "$(dirname "$0")"
node - <<'JS'
const fs = require('fs');
const file = 'divergent_halo.html';
const ANCHOR = '<h1>Divergent Halo</h1>';
const LINK = '<a href="./" style="float:right;margin-top:4px;color:#8fb3c4;font:11px ui-monospace,monospace;text-decoration:none;background:rgba(9,15,21,.6);border:1px solid #223546;border-radius:6px;padding:2px 8px">← 随笔</a>';
const s = fs.readFileSync(file, 'utf8');
if (s.includes('← 随笔')) {
  console.log('back-link already present');
} else if (s.includes(ANCHOR)) {
  fs.writeFileSync(file, s.replace(ANCHOR, ANCHOR + LINK));
  console.log('back-link injected');
} else {
  console.error('anchor not found: ' + ANCHOR);
  process.exit(1);
}
JS
