#!/usr/bin/env bash
# 一条命令发版。先在 src/changelog.json 最前面写好这一版（含官网两条介绍 site / site_en），然后：
#   ./scripts/ship.sh            演练：同步版本号和官网、跑全部测试、构建签名，不提交不发布
#   ./scripts/ship.sh --publish  在 main 上：再提交、推送、打标签、发布安装包、部署官网，最后核对线上
# 中途断了重跑同一条命令，已经做完的步骤会跳过。
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
case "${1:-}" in
  "") PUBLISH=0 ;;
  --publish) PUBLISH=1 ;;
  *) echo "用法: $0 [--publish]" >&2; exit 2 ;;
esac
step() { printf '\n== %s\n' "$1"; }
die() { echo "错误: $1" >&2; exit 1; }
R2_BASE_URL="$(sed -n 's/^R2_BASE_URL="\(.*\)"$/\1/p' desktop/scripts/release.sh)"
[[ -n "$R2_BASE_URL" ]] || die "release.sh 里找不到下载地址"
SITE_URL="https://wicket.webkubor.online"
SYNCED=(CHANGELOG.md README.md README.en.md llms.txt site/llms.txt site/index.html site/en/index.html site/sitemap.xml
  desktop/package.json desktop/src/changelog.json desktop/src-tauri/tauri.conf.json desktop/src-tauri/Cargo.toml desktop/src-tauri/Cargo.lock)

VERSION="$(python3 -c 'import json;print(json.load(open("desktop/src/changelog.json"))[0]["version"])')"
TITLE="$(python3 -c 'import json;print(json.load(open("desktop/src/changelog.json"))[0].get("title",""))')"
TAG="v${VERSION}"
live_version() { curl -fsS "$R2_BASE_URL/latest.json?t=$(date +%s)" | python3 -c 'import json,sys;print(json.load(sys.stdin)["version"])'; }

step "检查能不能发 ${VERSION}"
git fetch -q origin
REMOTE_TAG="$(git ls-remote origin "refs/tags/${TAG}" | cut -f1)"
if (( PUBLISH )); then
  [[ "$(git branch --show-current)" == main ]] || die "正式发布要在 main 上跑"
  git merge-base --is-ancestor origin/main HEAD || die "本机 main 落后于远端，先 git pull --ff-only"
  OTHER="$(git status --porcelain -- . "${SYNCED[@]/#/:(exclude)}")"
  [[ -z "$OTHER" ]] || die "有和发版无关的未提交改动，先处理：
$OTHER"
  [[ -z "$REMOTE_TAG" || "$REMOTE_TAG" == "$(git rev-parse HEAD)" ]] || die "${TAG} 已经发过了，在 changelog.json 最前面写新版本"
fi

step "同步版本号、日期、官网和 CHANGELOG"
node site/scripts/sync-release.mjs
bash site/scripts/deploy.sh --check

step "测试"
python3 -I -m unittest discover -s tests
(cd desktop && pnpm install --frozen-lockfile && pnpm test && pnpm build)
(cd desktop/src-tauri && cargo test)

step "构建并签名（还不发布）"
desktop/scripts/release.sh
if (( ! PUBLISH )); then
  printf '\n演练通过，没有提交也没有发布。确认后在 main 上跑：desktop/scripts/ship.sh --publish\n'
  exit 0
fi

step "提交、推送、打标签"
git add -- "${SYNCED[@]}"
if ! git diff --cached --quiet; then
  python3 scripts/check-sensitive.py staged
  git commit -q -m "chore(release): Wicket ${VERSION} ${TITLE}"
fi
git push origin HEAD:main
if [[ -z "$REMOTE_TAG" ]]; then
  git tag -f "$TAG" >/dev/null
  git push origin "refs/tags/${TAG}"
fi

step "发布安装包"
if [[ "$(live_version)" == "$VERSION" ]]; then echo "线上已经是 ${VERSION}，跳过"; else desktop/scripts/release.sh --publish; fi

step "部署官网"
bash site/scripts/deploy.sh

step "核对线上"
[[ "$(git ls-remote origin "refs/tags/${TAG}" | cut -f1)" == "$(git rev-parse HEAD)" ]] || die "远端标签 ${TAG} 不对"
node site/scripts/verify-live.mjs "$SITE_URL" "$R2_BASE_URL"
printf '\nWicket %s 已发布。已装的 App 会自动收到更新。\n' "$VERSION"
