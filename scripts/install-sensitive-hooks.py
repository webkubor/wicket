#!/usr/bin/env python3
"""Install local wrappers, preserving existing hooks and replaying pre-push input."""
from pathlib import Path
import os
import shlex
import shutil
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


root = Path(git("rev-parse", "--show-toplevel"))
os.chdir(root)
common = Path(git("rev-parse", "--git-common-dir")).resolve()
dest = common / "wicket-hooks"
dest.mkdir(mode=0o700, exist_ok=True)
previous = dest / "previous"
current = Path(git("rev-parse", "--git-path", "hooks")).resolve()
if current != dest and not previous.exists():
    previous.write_text(str(current))
elif not previous.exists():
    raise SystemExit("缺少原钩子路径，安装中止。")
source = Path(previous.read_text())
if source == dest:
    raise SystemExit("检测到递归钩子配置。")
scanner = root / "scripts/check-sensitive.py"
subprocess.run(["python3", "-I", str(scanner), "history"], check=True)
for file in (scanner, root / ".gitleaks.toml"):
    shutil.copyfile(file, dest / file.name)
modes = {"pre-commit": "staged", "commit-msg": "message", "pre-push": "push"}
for hook in source.iterdir() if source.is_dir() else []:
    if hook.is_file() and os.access(hook, os.X_OK) and hook.name not in modes and "." not in hook.name:
        link = dest / hook.name
        if not link.exists() and not link.is_symlink():
            link.symlink_to(hook)
for name, mode in modes.items():
    path = dest / name
    if path.is_symlink():
        raise SystemExit("钩子目标不能是软链接。")
    check = 'python3 -I "$(dirname "$0")/check-sensitive.py" ' + mode
    prior = shlex.quote(str(source / name))
    text = '#!/bin/sh\nset -eu\n'
    if name == "pre-push":
        text += """input=$(mktemp)
trap 'rm -f "$input"' EXIT
cat > "$input"
""" + check + ' < "$input"\nexec < "$input"\n'
    else:
        text += check + (' "$1"' if name == "commit-msg" else '') + '\n'
    text += f'if [ -x {prior} ]; then {prior} "$@"; fi\n'
    path.write_text(text)
    path.chmod(0o700)
if current != dest and not str(current).startswith(str(common / "wicket-hooks")):
    git("config", "--local", "core.hooksPath", str(dest))
print("Wicket 敏感数据检查已安装。")
