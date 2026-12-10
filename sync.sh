#!/usr/bin/env bash
# 本站点采用「单文件即发布」布局：根目录的 divergent_halo.html 同时是源码与线上页面。
# 原来的「从 ../ 复制应用」步骤已不需要，本脚本只保证侧栏标题右上角的
# 「← 随笔」返回链接存在（幂等），逻辑在 tools/sync-link.mjs。
set -e
cd "$(dirname "$0")"
node tools/sync-link.mjs
