#!/usr/bin/env bash
# 把工作区里最新的应用复制到站点目录，并补上返回首页的链接
set -e
cd "$(dirname "$0")"
cp ../divergent_halo.html divergent_halo.html
python3 - <<'PY'
link = '<a href="./" style="position:fixed;left:12px;bottom:10px;z-index:9999;color:#8fb3c4;font:12px ui-monospace,monospace;text-decoration:none;background:rgba(9,15,21,.78);border:1px solid #223546;border-radius:6px;padding:3px 9px">← 随笔</a>'
path = 'divergent_halo.html'
s = open(path).read()
if '← 随笔' not in s:
    s = s.replace('</body>', link + '\n</body>')
    open(path, 'w').write(s)
PY
echo "synced divergent_halo.html"
