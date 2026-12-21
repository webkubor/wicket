#!/usr/bin/env bash
# ./site/scripts/deploy.sh --check  仅生成并核对临时发布目录
# ./site/scripts/deploy.sh          将已推送到 main 的站点发布至 Cloudflare Pages
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
case "${1:-}" in
  ""|--check) ;;
  *) echo "用法: $0 [--check]" >&2; exit 2 ;;
esac
node site/scripts/check.mjs
if [[ "${1:-}" != --check ]]; then
  [[ "$(git branch --show-current)" == main && -z "$(git status --porcelain -- site)" ]] ||
    { echo '仅发布 main 上已提交的站点。' >&2; exit 1; }
  [[ "$(git rev-parse HEAD)" == "$(git ls-remote --exit-code origin refs/heads/main | cut -f1)" ]] ||
    { echo '本机版本与远端 main 不一致。' >&2; exit 1; }
fi
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/en" "$stage/assets/brand" "$stage/assets/shots" "$stage/assets/sponsor"
cp site/_redirects site/_headers site/{index,contact,privacy,refund,terms}.html site/{app,film}.js site/{style,product}.css \
  site/{apple-touch-icon,favicon-32}.png site/{install-agent.sh,llms.txt,humans.txt,robots.txt,sitemap.xml,skill.md} "$stage/"
cp site/en/index.html "$stage/en/"
cp site/assets/og{,-en}.png "$stage/assets/"
cp site/assets/brand/{favicon,logo,logo-white,mascot-hello,mascot-key,mascot-peek}.svg "$stage/assets/brand/"
cp site/assets/shots/{codes,gate,gate-dialog,inbox,totp}-{dark,light}.webp "$stage/assets/shots/"
cp site/assets/shots/android-{inbox,setup,dark}.webp "$stage/assets/shots/"
cp site/assets/sponsor/{wechat,alipay}.png "$stage/assets/sponsor/"
if [[ "${1:-}" == --check ]]; then
  echo "发布目录检查通过，共 $(find "$stage" -type f | wc -l | tr -d ' ') 个文件。"
  exit 0
fi
wrangler pages deploy "$stage" --project-name wicket --branch main --commit-hash "$(git rev-parse HEAD)"
