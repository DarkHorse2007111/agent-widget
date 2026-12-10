"""采集脚本和查询脚本共用的读写工具。数据都放在 ~/.agent-widget/。"""
import json, os, shutil, tempfile

DATA_DIR = os.path.expanduser("~/.agent-widget")
ICLOUD_DIR = os.path.expanduser("~/Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents")
os.makedirs(DATA_DIR, exist_ok=True)


def load(name):
    try:
        with open(os.path.join(DATA_DIR, name)) as f:
            return json.load(f)
    except Exception:
        return {}


def save(name, obj):
    """原子写入，避免小组件读到写了一半的文件。"""
    fd, tmp = tempfile.mkstemp(dir=DATA_DIR)
    with os.fdopen(fd, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, os.path.join(DATA_DIR, name))


def _strip(o):
    if isinstance(o, dict):
        return {k: _strip(v) for k, v in o.items() if k not in ("updated", "reset_in_seconds", "source")}
    return o


def sync_icloud():
    """同步一份到 iCloud 云盘里 Scriptable 的文件夹，给 iPhone 小组件用。只在数据变化时写。"""
    try:
        if not os.path.isdir(ICLOUD_DIR):
            return
        combined = {"claude": load("claude.json"), "gemini": load("gemini.json")}
        target = os.path.join(ICLOUD_DIR, "agent-usage.json")
        try:
            with open(target) as f:
                if _strip(json.load(f)) == _strip(combined):
                    return
        except Exception:
            pass
        fd, tmp = tempfile.mkstemp(dir=DATA_DIR)
        with os.fdopen(fd, "w") as f:
            json.dump(combined, f)
        shutil.move(tmp, target)
    except Exception:
        pass
