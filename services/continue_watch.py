import json, os, time

FILE = "continue_watch.json"


def _load():
    if not os.path.exists(FILE):
        return []
    try:
        return json.load(open(FILE, "r", encoding="utf-8"))
    except Exception:
        return []


def _save(data):
    json.dump(data, open(FILE, "w", encoding="utf-8"), ensure_ascii=False)


def save_progress(item):
    data = _load()
    content_id = str(item.get("item_id") or item.get("id") or "")
    if not content_id:
        return
    normalized = dict(item)
    normalized["id"] = content_id
    normalized["ts"] = int(time.time())
    data = [x for x in data if str(x.get("id") or x.get("item_id") or "") != content_id]
    data.insert(0, normalized)
    _save(data[:120])


def list_items():
    return _load()
