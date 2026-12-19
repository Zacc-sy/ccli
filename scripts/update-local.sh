#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
export ELECTRON_BUILDER_BINARIES_MIRROR="${ELECTRON_BUILDER_BINARIES_MIRROR:-https://npmmirror.com/mirrors/electron-builder-binaries/}"

echo "==> 1/6 检查代码更新"
if git remote get-url origin >/dev/null 2>&1; then
  git pull --ff-only
else
  echo "    没有 git remote，跳过拉取（本地开发模式）"
fi

echo "==> 2/6 安装依赖"
npm install

echo "==> 3/6 类型检查"
npm run typecheck

echo "==> 4/6 单元测试"
npm test

echo "==> 5/6 构建并打包"
npm run package:mac

echo "==> 6/6 安装到 /Applications"
APP="/Applications/ccli.app"
if [ -d "$APP" ]; then
  BACKUP="/tmp/ccli-app-backup-$(date +%Y%m%d-%H%M%S).app"
  mv "$APP" "$BACKUP"
  echo "    旧版本已备份到 $BACKUP"
fi
ditto "release/mac-arm64/ccli.app" "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"

echo "==> 启动 ccli"
open -a "$APP"
echo "完成。"
