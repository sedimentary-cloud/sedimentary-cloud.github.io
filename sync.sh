#!/usr/bin/env bash
# 把工作区里最新的应用复制到站点目录
set -e
cd "$(dirname "$0")"
cp ../divergent_halo.html divergent_halo.html
cp ../ice_halo.html ice_halo.html
echo "synced divergent_halo.html / ice_halo.html"
