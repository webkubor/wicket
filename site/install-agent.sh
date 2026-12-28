#!/usr/bin/env bash
# Wicket 一键 Agent 接入脚本
#
# 用法：
#   curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash
#   curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash -s -- --skill-only
#   curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash -s -- --agent claude-code
#   curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash -s -- --dry-run
#
# 做什么（全部幂等，改任何 Agent 配置前都会自动留 .bak-wicket 备份）：
#   1. 若已安装 /Applications/Wicket.app 且本机还没有 ~/.local/bin/wicket，
#      自动创建一个指向 App 内置 CLI 的启动命令；
#   2. 下载配套 skill.md，安装到本机已存在的 Agent skills 目录；
#   3. 探测本机已安装的 AI Agent，自动接入 Wicket MCP（--skill-only 可跳过）。
set -euo pipefail

SKILL_URL="${WICKET_SKILL_URL:-https://wicket.webkubor.online/skill.md}"
APP_CLI="${WICKET_APP_CLI:-/Applications/Wicket.app/Contents/Resources/cli/wicket}"
BIN_DIR="${HOME}/.local/bin"
LOCAL_BIN="${BIN_DIR}/wicket"

SKILL_ONLY=0
DRY_RUN=0
LIST_ONLY=0
UNINSTALL=0
TARGET_AGENT=""
TMP_SKILL=""
trap 'rm -f "${TMP_SKILL:-}"' EXIT

usage() {
  cat <<'EOF'
用法: install-agent.sh [选项]

选项:
  --agent <id>    只接入指定的 Agent（如 claude-code、codex、cursor）
  --skill-only    只安装配套 Skill，不修改 Agent 的 MCP 配置
  --list          查看将要安装到的目录与当前检测结果
  --dry-run       演练模式：只打印将要执行的动作，不写文件
  --uninstall     移除本脚本安装的 wicket Skill（不动源码软链）
  -h, --help      显示帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --agent)
      [ $# -ge 2 ] || { echo "错误: --agent 需要参数" >&2; exit 1; }
      TARGET_AGENT="$2"
      shift 2
      ;;
    --skill-only) SKILL_ONLY=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --list) LIST_ONLY=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 1 ;;
  esac
done

FRAMEWORKS=(
  "claude-code:.claude/skills"
  "codex:.codex/skills"
  "cursor:.cursor/skills"
  "agents:.agents/skills"
  "opencode:.config/opencode/skills"
  "gemini:.gemini/config/skills"
  "hermes:.hermes/skills"
  "alma:.config/alma/skills"
  "openclaw:.openclaw/skills"
  "goose:.config/goose/skills"
  "dsh:.dsh/skills"
  "antigravity:.gemini/antigravity-cli/skills"
)

find_wicket_bin() {
  if [ -n "${WICKET_BIN:-}" ] && [ -x "${WICKET_BIN}" ]; then
    printf '%s\n' "${WICKET_BIN}"
    return 0
  fi
  if [ -x "${LOCAL_BIN}" ]; then
    printf '%s\n' "${LOCAL_BIN}"
    return 0
  fi
  if command -v wicket >/dev/null 2>&1; then
    command -v wicket
    return 0
  fi
  if [ -f "${APP_CLI}" ]; then
    printf '%s\n' "${APP_CLI}"
    return 0
  fi
  return 1
}

ensure_cli_shim() {
  if [ -x "${LOCAL_BIN}" ]; then
    echo "CLI 已就绪：${LOCAL_BIN}"
    return 0
  fi
  if [ ! -f "${APP_CLI}" ]; then
    if command -v wicket >/dev/null 2>&1; then
      echo "CLI 已就绪：$(command -v wicket)"
      return 0
    fi
    echo "提示：未检测到 /Applications/Wicket.app 或 wicket 命令。"
    echo "      请先下载并安装 Mac 版：https://wicket.webkubor.online/#install"
    return 1
  fi
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] 创建 ${LOCAL_BIN} -> ${APP_CLI}"
    return 0
  fi
  mkdir -p "${BIN_DIR}"
  cat > "${LOCAL_BIN}" <<EOF
#!/usr/bin/env bash
exec /usr/bin/python3 "${APP_CLI}" "\$@"
EOF
  chmod +x "${LOCAL_BIN}"
  echo "已关联 App 内置 CLI：${LOCAL_BIN}"
  case ":${PATH}:" in
    *":${BIN_DIR}:"*) ;;
    *) echo "提示：将 ${BIN_DIR} 加入 PATH 可在任意终端直接运行 wicket。" ;;
  esac
}

install_skills() {
  if [ "$UNINSTALL" -eq 0 ] && [ "$LIST_ONLY" -eq 0 ] && [ "$DRY_RUN" -eq 0 ]; then
    TMP_SKILL="$(mktemp "${TMPDIR:-/tmp}/wicket-skill.XXXXXX")"
    curl -fsSL "${SKILL_URL}" -o "${TMP_SKILL}"
    if ! head -1 "${TMP_SKILL}" | grep -q '^---$' || ! grep -q '^name: wicket$' "${TMP_SKILL}"; then
      echo "错误: 下载到的 skill.md 内容格式异常（${SKILL_URL}）" >&2
      exit 1
    fi
  fi

  local installed=0
  local matched_any=0
  for entry in "${FRAMEWORKS[@]}"; do
    local name="${entry%%:*}"
    local rel="${entry#*:}"
    local root="${HOME}/${rel}"
    local target="${root}/wicket"

    if [ ! -d "${root}" ]; then
      continue
    fi
    matched_any=1

    if [ "$LIST_ONLY" -eq 1 ]; then
      echo "skill  ${name} -> ${target}/SKILL.md"
      continue
    fi

    if [ "$UNINSTALL" -eq 1 ]; then
      if [ -L "${target}" ]; then
        echo "保留源码软链（跳过）：${target}"
      elif [ -f "${target}/.wicket-site-managed" ]; then
        if [ "$DRY_RUN" -eq 1 ]; then
          echo "[dry-run] 移除 ${target}"
        else
          rm -rf "${target}"
          echo "已卸载 ${name} skill：${target}"
        fi
      fi
      continue
    fi

    if [ -L "${target}" ]; then
      echo "已检测到本地软链（跳过覆盖）：${target}"
      installed=$((installed + 1))
      continue
    fi

    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] 安装 ${name} skill -> ${target}/SKILL.md"
      installed=$((installed + 1))
      continue
    fi

    mkdir -p "${target}"
    cp "${TMP_SKILL}" "${target}/SKILL.md"
    printf 'source=%s\n' "${SKILL_URL}" > "${target}/.wicket-site-managed"
    echo "已安装 ${name} skill -> ${target}/SKILL.md"
    installed=$((installed + 1))
  done

  if [ "$UNINSTALL" -eq 0 ] && [ "$LIST_ONLY" -eq 0 ] && [ "$matched_any" -eq 0 ]; then
    local fallback="${HOME}/.agents/skills/wicket"
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] 安装默认 skill -> ${fallback}/SKILL.md"
    else
      mkdir -p "${fallback}"
      cp "${TMP_SKILL}" "${fallback}/SKILL.md"
      printf 'source=%s\n' "${SKILL_URL}" > "${fallback}/.wicket-site-managed"
      echo "已安装默认 skill -> ${fallback}/SKILL.md"
    fi
    installed=1
  fi

  if [ "$LIST_ONLY" -eq 0 ] && [ "$UNINSTALL" -eq 0 ]; then
    echo "配套 Skill 安装完成（共 ${installed} 处）。"
  fi
}

run_wicket() {
  local bin="$1"
  shift
  if [ -x "$bin" ]; then
    "$bin" "$@"
  else
    /usr/bin/python3 "$bin" "$@"
  fi
}

connect_agents() {
  [ "$SKILL_ONLY" -eq 1 ] && return 0
  [ "$UNINSTALL" -eq 1 ] && return 0

  local bin=""
  if ! bin="$(find_wicket_bin)"; then
    echo "跳过 MCP 自动接入：未找到 wicket CLI（安装 Wicket.app 后重新运行本脚本，或在 App「Agent 授权」里点接入）。"
    return 0
  fi

  if [ -n "$TARGET_AGENT" ]; then
    if [ "$LIST_ONLY" -eq 1 ] || [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] wicket gate connect --agent ${TARGET_AGENT}"
      return 0
    fi
    if run_wicket "$bin" gate connect --agent "$TARGET_AGENT" --json >/dev/null 2>&1; then
      echo "已接入 MCP：${TARGET_AGENT}"
    else
      echo "提示：接入 ${TARGET_AGENT} 未成功，可打开 Wicket「Agent 授权」页点击接入。"
    fi
    return 0
  fi

  local agents_json=""
  if ! agents_json="$(run_wicket "$bin" gate agents --json 2>/dev/null)"; then
    echo "提示：无法自动探测 Agent，请打开 Wicket「Agent 授权」页点击接入。"
    return 0
  fi

  local candidates
  candidates="$(
    /usr/bin/python3 - "$agents_json" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
for item in data.get("agents", []):
    aid = item.get("id")
    if not aid:
        continue
    if item.get("installed") and not item.get("connected"):
        print(f"connect\t{aid}\t{item.get('label', aid)}")
    elif item.get("connected"):
        print(f"connected\t{aid}\t{item.get('label', aid)}")
PY
  )"

  if [ -z "$candidates" ]; then
    echo "未检测到需要新接入的本机 AI Agent（可在 Wicket「Agent 授权」页查看全部支持的 Agent）。"
    return 0
  fi

  local newly_connected=0
  while IFS=$'\t' read -r action aid label; do
    [ -n "$aid" ] || continue
    if [ "$action" = "connected" ]; then
      echo "MCP 已接入（跳过）：${label} (${aid})"
      continue
    fi
    if [ "$LIST_ONLY" -eq 1 ] || [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] 接入 MCP：${label} (${aid})"
      continue
    fi
    if run_wicket "$bin" gate connect --agent "$aid" --json >/dev/null 2>&1; then
      echo "已接入 MCP：${label} (${aid})（原配置已留 .bak-wicket 备份）"
      newly_connected=$((newly_connected + 1))
    else
      echo "跳过 ${label} (${aid})：请在 Wicket「Agent 授权」页手动点击接入。"
    fi
  done <<< "$candidates"

  if [ "$newly_connected" -gt 0 ]; then
    echo "已新接入 ${newly_connected} 个 Agent。"
  fi
}

echo "=== Wicket Agent 一键接入 ==="
if [ "$UNINSTALL" -eq 0 ] && [ "$LIST_ONLY" -eq 0 ]; then
  ensure_cli_shim || true
fi
install_skills
connect_agents

if [ "$UNINSTALL" -eq 0 ] && [ "$LIST_ONLY" -eq 0 ] && [ "$DRY_RUN" -eq 0 ]; then
  echo ""
  echo "完成。重启你的 AI 工具，然后直接对它说："
  echo "  「帮我查一下最近邮箱里有没有新的验证码」"
  echo "Wicket 会在桌面弹出审批框，点「批准」后 AI 就可以开始干活。"
fi
