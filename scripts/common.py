"""采集脚本和查询脚本共用的读写工具。数据都放在 ~/.agent-widget/。"""
import json, os, shutil, tempfile

DATA_DIR = os.path.expanduser("~/.agent-widget")
ICLOUD_DIR = os.path.expanduser("~/Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents")
# 普通 iCloud 云盘里的 AgentWidget 文件夹：手机上用 Scriptable 的“文件书签”指向它，比依赖 Scriptable 专属文件夹更可靠
CLOUDDOCS_DIR = os.path.expanduser("~/Library/Mobile Documents/com~apple~CloudDocs/AgentWidget")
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


def _write_if_changed(folder, combined):
    target = os.path.join(folder, "agent-usage.json")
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


def sync_icloud():
    """同步一份到 iCloud 云盘，给 iPhone 小组件用。只在数据变化时写。"""
    combined = {"claude": load("claude.json"), "gemini": load("gemini.json"), "codex": load("codex.json")}
    targets = []
    if os.path.isdir(ICLOUD_DIR):
        targets.append(ICLOUD_DIR)
    if os.path.isdir(os.path.dirname(CLOUDDOCS_DIR)):   # iCloud 云盘开着才建文件夹
        try:
            os.makedirs(CLOUDDOCS_DIR, exist_ok=True)
            targets.append(CLOUDDOCS_DIR)
        except Exception:
            pass
    for folder in targets:
        try:
            _write_if_changed(folder, combined)
        except Exception:
            pass
