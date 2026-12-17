#!/usr/bin/env python3
"""Wicket sensitive-data checks. Never print matches, messages or scanner errors."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

CONFIG = Path(__file__).resolve().with_name(".gitleaks.toml")
if not CONFIG.exists():
    CONFIG = CONFIG.parent.parent / ".gitleaks.toml"

BLOCKED = re.compile(
    r"(^|/)(?:\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|\.dev\.vars(?:\..*)?"
    r"|id_(?:rsa|ed25519|dsa|ecdsa)|\.wrangler/.*|\.config/wicket/.*"
    r"|(?:accounts|credentials|tokens?|oauth_tokens|client_secret[^/]*|"
    r"contacts|totp|mailbox|keychain|cookies)\.json|[^/]+\.(?:eml|emlx|mbox|pst|ost|"
    r"keychain(?:-db)?|p12|pfx|pem|key|kdbx|sqlite3?|db)(?:-wal|-shm|-journal)?"
    r"|[^/]*(?:passwords?|contacts|credentials|inbox|mailbox)[^/]*\.csv)$", re.I
)
TEMPLATE = {".env.example", ".env.sample", ".env.template", ".dev.vars.example"}


def git(*args):
    return subprocess.run(["git", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          check=True).stdout


def safe(text):
    name = str(text)
    if "@" in name or len(name) > 160 or name.startswith(("/", "../")):
        return "[路径已隐藏]"
    return ascii(name)


def reject_paths(data):
    paths = set()
    for raw in data.split(b"\0"):
        name = os.fsdecode(raw).lstrip("\n")
        if BLOCKED.search(name) and name.split("/")[-1] not in TEMPLATE:
            paths.add(name)
    if paths:
        for path in sorted(paths)[:10]:
            print("禁止提交本机数据或凭据文件", safe(path), file=sys.stderr)
        raise SystemExit(1)


def scan(*args, data=b""):
    binary = shutil.which("gitleaks")
    if not binary or not CONFIG.is_file():
        raise SystemExit("缺少 Gitleaks 或扫描规则，已停止。请查看 SECURITY.md。")
    command = [binary, *args, "--config", str(CONFIG), "--no-banner", "--redact=100",
               "--ignore-gitleaks-allow", "--gitleaks-ignore-path", os.devnull,
               "--report-format", "json", "--report-path", "-", "--exit-code", "42"]
    result = subprocess.run(command, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode == 42:
        print("发现疑似敏感数据，已阻止。请移除并轮换真实凭据。", file=sys.stderr)
        for item in (json.loads(result.stdout) or [])[:12]:
            print(safe(item["RuleID"]), safe(item["File"]), item["StartLine"], file=sys.stderr)
        raise SystemExit(1)
    if result.returncode:
        raise SystemExit("Gitleaks 未完成检查，已停止。请确认版本和规则文件。")


def history(tip):
    if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", tip):
        raise ValueError
    oid = git("rev-parse", "--verify", tip + "^{commit}").decode().strip()
    if git("rev-parse", "--is-shallow-repository").strip() == b"true":
        raise SystemExit("浅克隆无法验证完整历史，请先运行 git fetch --unshallow。")
    reject_paths(git("log", "-m", "--full-history", "--format=", "--name-only",
                     "--no-renames", "--diff-filter=AMT", "-z", oid))
    scan("git", "--log-opts=" + oid + " --full-history -m --no-renames", ".")
    scan("stdin", data=git("log", "--format=%B", oid))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["staged", "message", "push", "history"])
    parser.add_argument("message", nargs="?")
    args = parser.parse_args()
    if args.mode == "staged":
        reject_paths(git("diff", "--cached", "--no-renames", "--name-only",
                         "--diff-filter=AMT", "-z"))
        scan("git", "--staged", ".")
    elif args.mode == "message":
        scan("stdin", data=Path(args.message).read_bytes())
    elif args.mode == "history":
        history(git("rev-parse", "HEAD").decode().strip())
    else:
        tips = set()
        for line in sys.stdin:
            local, oid, remote, old = line.split()
            if oid in ("0" * 40, "0" * 64):
                continue
            if git("cat-file", "-t", oid).strip() == b"tag":
                scan("stdin", data=git("cat-file", "tag", oid))
            tips.add(oid)
        for tip in sorted(tips):
            history(tip)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError):
        raise SystemExit("无法验证提交内容，已停止。请检查 Git 仓库和 Gitleaks。")
