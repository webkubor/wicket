"""发版前检查：三处版本号一致，更新日志第一条就是这个版本。"""
import json
import re
import sys
from pathlib import Path

version = sys.argv[1]
log = json.loads(Path("src/changelog.json").read_text(encoding="utf-8"))
if not log or log[0].get("version") != version:
    sys.exit(f"错误: src/changelog.json 第一条不是 {version}，先写这个版本的更新日志")
if not log[0].get("items"):
    sys.exit(f"错误: {version} 的更新日志是空的")
pkg = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]
if pkg != version:
    sys.exit(f"错误: package.json 的 version 是 {pkg}，和 tauri.conf.json 的 {version} 不一致")
cargo = re.search(r'^version = "([^"]+)"', Path("src-tauri/Cargo.toml").read_text(encoding="utf-8"), re.M)
if not cargo or cargo.group(1) != version:
    sys.exit(f"错误: src-tauri/Cargo.toml 的 version 不是 {version}")
print(f"版本 {version} 检查通过")
