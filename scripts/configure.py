#!/usr/bin/env python3
"""把 statusLine 指向采集器；原来的 statusLine 命令保存下来继续用。"""
import json, os, shutil, sys
path, cmd, prev = (os.path.expanduser(a) for a in sys.argv[1:4])
os.makedirs(os.path.dirname(path), exist_ok=True)
data = {}
if os.path.exists(path):
    shutil.copy(path, path + ".bak-agent-widget")
    txt = open(path).read().strip()
    data = json.loads(txt) if txt else {}
old = data.get("statusLine") or {}
oldcmd = old.get("command", "") if isinstance(old, dict) else ""
if oldcmd and "agent-widget" not in oldcmd:
    open(prev, "w").write(oldcmd)
    print(f"  已保留你原来的状态栏命令：{oldcmd}")
new = dict(old) if isinstance(old, dict) else {}
new.update({"type": "command", "command": cmd})
if "antigravity" in path:
    new["enabled"] = True
data["statusLine"] = new
with open(path, "w") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
print(f"  已配置 {path}")
