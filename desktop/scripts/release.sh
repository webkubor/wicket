#!/usr/bin/env bash
# 发一个桌面端新版本：构建、签名、生成 latest.json，加 --publish 才真的发到 R2。
#
# 已装的 Wicket 会读 tauri.conf.json 中的更新地址，
# 用内置公钥验签后提示用户更新。签名私钥在本机钥匙串（服务 wicket-updater / 账户 signing-key），
# 丢了它，已装的版本就再也收不到更新（只能手动重装），请另外备份。
#
# 用法：
#   ./scripts/release.sh            只构建和生成产物，打印要发的内容（默认）
#   ./scripts/release.sh --publish  构建后将产物和更新清单上传至 R2
#
# 发版前：改 src-tauri/tauri.conf.json、src-tauri/Cargo.toml、package.json 的 version，
# 并在 src/changelog.json 最前面加这个版本的更新日志（界面和 Release 说明都用它），CHANGELOG.md 也加一节，
# 然后跑 node ../site/scripts/sync-release.mjs，把版本号和发布日期同步到官网、README、llms.txt。
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
R2_BUCKET="wicket"
R2_BASE_URL="https://pub-6ad33d2f5ccc440fb54a7e1ad325e127.r2.dev"
PUBLISH=0
[[ "${1:-}" == "--publish" ]] && PUBLISH=1

VERSION="$(python3 -c 'import json;print(json.load(open("src-tauri/tauri.conf.json"))["version"])')"
TAG="v${VERSION}"
python3 scripts/release_check.py "$VERSION"
node ../site/scripts/check.mjs  # 官网、README 的版本号和发布日期没同步就不往下走

# 私钥只放进这个进程的环境变量，不落盘、不打印
# 改名前存的私钥在旧服务名下：用 WICKET_UPDATER_SERVICE=<旧服务名> 临时指定，或在「钥匙串访问」里复制一份到 wicket-updater
SERVICE="${WICKET_UPDATER_SERVICE:-wicket-updater}"
if ! TAURI_SIGNING_PRIVATE_KEY="$(security find-generic-password -s "$SERVICE" -a signing-key -w 2>/dev/null)"; then
  echo "错误: 钥匙串里没有更新签名私钥（服务 ${SERVICE}）。私钥还在改名前的服务名下时，用 WICKET_UPDATER_SERVICE 指定它" >&2
  exit 2
fi
export TAURI_SIGNING_PRIVATE_KEY
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""

pnpm tauri build --bundles app

# 按产物实际架构命名：终端跑在 Rosetta 下时 uname -m 会报 x86_64，产物却是 arm64（0.15.0 踩过，清单错挂成 darwin-x86_64）
BIN="$(ls src-tauri/target/release/bundle/macos/Wicket.app/Contents/MacOS/* | head -1)"
case "$(lipo -archs "$BIN")" in
  *arm64*) ARCH="aarch64" ;;
  *x86_64*) ARCH="x86_64" ;;
  *) echo "错误: 认不出 $BIN 的架构" >&2; exit 2 ;;
esac
BUNDLE="src-tauri/target/release/bundle/macos"
OUT="src-tauri/target/release/publish"
rm -rf "$OUT"
mkdir -p "$OUT"
ASSET="Wicket_${VERSION}_${ARCH}.app.tar.gz"
cp "$BUNDLE/Wicket.app.tar.gz" "$OUT/$ASSET"
cp "$BUNDLE/Wicket.app.tar.gz.sig" "$OUT/$ASSET.sig"
python3 scripts/release_manifest.py "$VERSION" "$ARCH" "$ASSET" "$R2_BASE_URL" "$OUT"

echo "产物：$OUT"
ls -l "$OUT"
if (( ! PUBLISH )); then
  echo "没有发布。确认无误后加 --publish 再跑一次。"
  exit 0
fi
cf r2 objects put "v${VERSION}/${ASSET}" --bucket-name "${R2_BUCKET}" --file "$OUT/$ASSET" --content-type application/gzip
cf r2 objects put "v${VERSION}/${ASSET}.sig" --bucket-name "${R2_BUCKET}" --file "$OUT/$ASSET.sig" --content-type text/plain
cf r2 objects put "latest.json" --bucket-name "${R2_BUCKET}" --file "$OUT/latest.json" --content-type application/json
echo "已发布 ${TAG} 至 R2：${R2_BASE_URL}/latest.json"
