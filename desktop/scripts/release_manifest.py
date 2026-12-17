"""生成 latest.json（更新检查读它）和 notes.md（Release 说明），内容都来自 src/changelog.json 第一条。"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

version, arch, asset, base_url, out = sys.argv[1:]
out_dir = Path(out)
entry = json.loads(Path("src/changelog.json").read_text(encoding="utf-8"))[0]
notes = "\n".join(f"- {item}" for item in entry["items"])
signature = (out_dir / f"{asset}.sig").read_text(encoding="utf-8").strip()
manifest = {
    "version": version,
    "notes": notes,
    "pub_date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": {
        f"darwin-{arch}": {
            "signature": signature,
            "url": f"{base_url.rstrip('/')}/v{version}/{asset}",
        }
    },
}
(out_dir / "latest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
title = entry.get("title") or ""
(out_dir / "notes.md").write_text((f"## {title}\n\n" if title else "") + notes + "\n", encoding="utf-8")
print(f"latest.json 已生成：{version} / darwin-{arch}")
