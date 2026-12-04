"""端到端 API 冒烟测试：用真实 HTTP 打一遍，确认关键路径都能通。"""
import io
import json
import sys
import urllib.request
from http.cookiejar import CookieJar

BASE = "http://127.0.0.1:8088"
jar = CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(path, method="GET", data=None, raw=None, ctype="application/json"):
    body = None
    if data is not None:
        body = json.dumps(data).encode()
    elif raw is not None:
        body = raw
    req = urllib.request.Request(BASE + path, data=body, method=method)
    if body:
        req.add_header("Content-Type", ctype)
    try:
        with opener.open(req, timeout=15) as r:
            content = r.read()
            ct = r.headers.get("content-type", "")
            return r.status, json.loads(content) if "json" in ct else content
    except urllib.error.HTTPError as e:
        content = e.read()
        try:
            return e.code, json.loads(content)
        except Exception:
            return e.code, content[:200]


def check(name, ok, extra=""):
    ok = bool(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name} {extra}")
    return ok


def form(fields, file_bytes=None, filename="a.jpg"):
    """构造 multipart 表单，用于物品接口。"""
    boundary = "----cbtest"
    parts = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    if file_bytes:
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: image/jpeg\r\n\r\n".encode() + file_bytes + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def post_item(fields, file_bytes=None):
    body, ctype = form(fields, file_bytes)
    return call("/api/items", "POST", raw=body, ctype=ctype)


def patch_item(item_id, fields):
    body, ctype = form(fields)
    return call(f"/api/items/{item_id}", "PATCH", raw=body, ctype=ctype)


results = []

# 登录
s, r = call("/api/login", "POST", {"username": "admin", "password": "test1234"})
results.append(check("登录", s == 200, str(r)[:80]))

s, state = call("/api/state")
results.append(check("拉全量", s == 200 and len(state["locations"]) == 49, f"locs={len(state['locations'])}"))

# 新建房间
s, room = call("/api/locations", "POST", {"name": "测试房间", "kind": "room"})
results.append(check("新建房间", s == 200 and room["kind"] == "room", room.get("id", "")))
room_id = room["id"] if s == 200 else None

# 新建柜子
s, cab = call("/api/locations", "POST", {"name": "测试柜", "kind": "cabinet", "parentId": room_id, "rows": 2, "cols": 3})
results.append(check("新建柜子", s == 200 and cab["rows"] == 2, cab.get("id", "")))
cab_id = cab["id"] if s == 200 else None

# 柜子挂房间下以外的类型应被拒
s, _ = call("/api/locations", "POST", {"name": "错柜", "kind": "cabinet", "parentId": cab_id})
results.append(check("柜子不能挂柜子下", s == 400))

# 改名
s, r = call(f"/api/locations/{room_id}", "PATCH", {"name": "测试房间改名"})
results.append(check("改名", s == 200 and r["name"] == "测试房间改名"))

# 布局保存：新建两个格子 + 一个电视
layout = {
    "rows": 2, "cols": 3,
    "cells": [
        {"id": None, "name": "电视", "cellRow": 1, "cellCol": 1, "rowSpan": 1, "colSpan": 2, "fixture": "tv"},
        {"id": None, "name": "左抽屉", "cellRow": 2, "cellCol": 1, "rowSpan": 1, "colSpan": 1},
        {"id": "tmp_x1", "name": "右格", "cellRow": 2, "cellCol": 2, "rowSpan": 1, "colSpan": 2},
    ],
    "deleted": [],
}
s, r = call(f"/api/cabinets/{cab_id}/layout", "PUT", layout)
cells = [l for l in r.get("locations", []) if l.get("parentId") == cab_id] if s == 200 else []
results.append(check("保存布局", s == 200 and len(cells) == 3, f"cells={len(cells)}"))
tv = next((c for c in cells if c["fixture"] == "tv"), None)
results.append(check("电视位已落库", bool(tv) and tv["colSpan"] == 2, tv["name"] if tv else "无"))

# 重叠应被拒
s, r = call(f"/api/cabinets/{cab_id}/layout", "PUT", {
    "rows": 2, "cols": 3,
    "cells": [
        {"id": None, "name": "A", "cellRow": 1, "cellCol": 1, "rowSpan": 1, "colSpan": 2},
        {"id": None, "name": "B", "cellRow": 1, "cellCol": 2, "rowSpan": 1, "colSpan": 2},
    ],
    "deleted": [],
})
results.append(check("重叠布局被拒", s == 409, str(r)[:60]))

# 往电视位放物品应被拒
s, r = post_item({"name": "不该成功", "locationId": tv["id"], "category": "电子"}) if tv else (0, "")
results.append(check("电器位拒收物品", s == 400, str(r)[:60]))

# 正常建物品（带图片）
from PIL import Image, ImageDraw
img = Image.new("RGB", (1200, 900), (200, 190, 170))
ImageDraw.Draw(img).rectangle([100, 100, 1100, 800], fill=(120, 90, 60))
buf = io.BytesIO()
img.save(buf, "JPEG", quality=90)
jpeg = buf.getvalue()

boundary = "----cbtest"
s, item = post_item(
    {"name": "测试电钻", "locationId": cells[1]["id"], "category": "工具",
     "quantity": "2", "unit": "台", "note": "冒烟测试用", "isMedicine": "false"},
    jpeg,
)
results.append(check("新建物品带图", s == 201 and item.get("image"), str(item.get("image"))))
item_id = item.get("id") if s == 201 else None
results.append(check("缩略图路径正确", bool(item.get("thumb")) and "@s" in (item.get("thumb") or ""), item.get("thumb") or ""))

# 图片能取到
if item_id:
    s, blob = call(f"/media/{item['image']}")
    results.append(check("主图可访问", s == 200 and len(blob) > 5000, f"{len(blob)}B"))
    s, blob = call(f"/media/{item['thumb']}")
    results.append(check("缩略图可访问", s == 200 and len(blob) > 1000, f"{len(blob)}B"))

# 编辑物品
s, item2 = patch_item(item_id, {"name": "测试电钻改名", "quantity": "3"})
results.append(check("编辑物品", s == 200 and item2["name"] == "测试电钻改名", str(item2.get("qty"))))

# 药品 + 有效期
s, med = post_item({"name": "测试药", "locationId": cells[1]["id"], "category": "药品",
                    "isMedicine": "true", "expireOn": "2026-12-01", "shelfLifeDays": "30",
                    "openedOn": "2026-11-20", "spec": "10mg×12片", "dosageForm": "片剂"})
results.append(check("新建药品", s == 201 and med["isMedicine"] and med["expireOn"] == "2026-12-01", str(med)[:50]))

# 非法日期
s, r = post_item({"name": "坏药", "locationId": cells[1]["id"], "expireOn": "2026/12/01"})
results.append(check("非法日期被拒", s == 400, str(r)[:50]))

# 二维码（用电器位以外的普通格子）
qr_cell = cells[1]
s, png = call(f"/api/qr/{qr_cell['qr']}.png") if qr_cell.get("qr") else (0, b"")
results.append(check("二维码 PNG", s == 200 and png[:4] == b"\x89PNG", f"{len(png)}B"))

# 扫码解析
s, r = call(f"/api/resolve/{qr_cell['qr']}") if qr_cell.get("qr") else (0, {})
results.append(check("短码解析", s == 200 and r.get("id") == qr_cell["id"], str(r)[:60]))

# 电器位不该有二维码
results.append(check("电器位无二维码", tv and not tv.get("qr"), str(tv.get("qr") if tv else "-")))

# 自动填充
s, r = call(f"/api/cabinets/{cab_id}/autofill", "POST")
results.append(check("自动填充", s == 200, f"filled={r.get('filled') if s==200 else r}"))

# 导出
s, xlsx = call("/api/export/excel")
results.append(check("导出 Excel", s == 200 and xlsx[:2] == b"PK", f"{len(xlsx)}B"))
s, js = call("/api/export/json")
results.append(check("导出 JSON", s == 200 and "locations" in js, f"{len(js.get('items', []))} items"))

# 备份
s, r = call("/api/backups", "POST")
results.append(check("手动备份", s == 200 and r.get("status") == "ok", str(r)[:60]))
s, r = call("/api/backups")
results.append(check("备份列表", s == 200 and len(r) >= 1, f"{len(r)} 份"))

# 删除房间（连带柜子）
s, r = call(f"/api/locations/{room_id}", "DELETE")
results.append(check("删除房间连带", s == 200 and r["locations"] >= 3, str(r)))

# 鉴权
jar.clear()
s, r = call("/api/state")
results.append(check("未登录被拦", s == 401, str(r)[:40]))

print()
print(f"{sum(1 for r in results if r)}/{len(results)} 通过")
sys.exit(0 if all(results) else 1)
