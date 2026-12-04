"""合并 / 拆分的接口测试（跑在临时数据目录 + 8099 端口）。

重点验证三件容易出错的事：
  1. 合并后，被吃掉格子里的物品必须转到宿主身上，不能跟着格子一起从柜体视图消失
  2. 被吃掉的格子仍然退回未布局（结构没丢，可以再放回去或删除）
  3. absorb 不能跨柜子搬物品（构造请求也不行）
"""
import json
import urllib.error
import urllib.request
from http.cookiejar import CookieJar

BASE = "http://127.0.0.1:8099"
jar = CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
results = []


def call(path, method="GET", data=None, raw=None, ctype="application/json"):
    body = json.dumps(data).encode() if data is not None else raw
    req = urllib.request.Request(BASE + path, data=body, method=method)
    if body:
        req.add_header("Content-Type", ctype)
    try:
        with opener.open(req, timeout=15) as r:
            c = r.read()
            ct = r.headers.get("content-type", "")
            return r.status, json.loads(c) if "json" in ct else c
    except urllib.error.HTTPError as e:
        c = e.read()
        try:
            return e.code, json.loads(c)
        except Exception:
            return e.code, c[:300]


def form(fields):
    boundary = "----cbtest"
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in fields.items()
    ]
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def post_item(name, loc):
    body, ctype = form({"name": name, "locationId": loc})
    return call("/api/items", "POST", raw=body, ctype=ctype)


def check(name, ok, extra=""):
    ok = bool(ok)
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name} {extra}")
    return ok


def items_at(state, loc_id):
    return [i for i in state["items"] if i["locId"] == loc_id]


def cell(state, cid):
    return next((x for x in state["locations"] if x["id"] == cid), None)


# ---- 准备 ----
call("/api/setup", "POST", {"username": "tester", "password": "Passw0rd!", "displayName": "测试"})

_, room = call("/api/locations", "POST", {"name": "测试房间", "kind": "room", "parentId": None})
_, cab = call("/api/locations", "POST", {"name": "测试柜", "kind": "cabinet", "parentId": room["id"]})
_, cab2 = call("/api/locations", "POST", {"name": "隔壁柜", "kind": "cabinet", "parentId": room["id"]})

# 三个格子 + 隔壁柜一个格子
cells = {}
for key, (r, c) in {"A": (1, 1), "B": (1, 2), "C": (2, 1)}.items():
    _, loc = call("/api/locations", "POST", {
        "name": key, "kind": "shelf", "parentId": cab["id"],
        "cellRow": r, "cellCol": c, "rowSpan": 1, "colSpan": 1,
    })
    cells[key] = loc["id"]

_, far = call("/api/locations", "POST", {
    "name": "隔壁格", "kind": "shelf", "parentId": cab2["id"],
    "cellRow": 1, "cellCol": 1, "rowSpan": 1, "colSpan": 1,
})

# 物品：A 2 件、B 3 件、C 1 件、隔壁 1 件
for i in range(2):
    post_item(f"A物品{i}", cells["A"])
for i in range(3):
    post_item(f"B物品{i}", cells["B"])
post_item("C物品", cells["C"])
post_item("隔壁物品", far["id"])

_, state = call("/api/state")
check("准备：A 有 2 件", len(items_at(state, cells["A"])) == 2)
check("准备：B 有 3 件", len(items_at(state, cells["B"])) == 3)

# ---- 合并：A 吃掉 B 和 C，变成 2×2 ----
payload = {
    "rows": 3, "cols": 3,
    "cells": [
        {"id": cells["A"], "name": "A", "cellRow": 1, "cellCol": 1, "rowSpan": 2, "colSpan": 2,
         "absorb": [cells["B"], cells["C"]]},
        {"id": cells["B"], "name": "B", "cellRow": None, "cellCol": None, "rowSpan": 1, "colSpan": 1},
        {"id": cells["C"], "name": "C", "cellRow": None, "cellCol": None, "rowSpan": 1, "colSpan": 1},
    ],
    "deleted": [],
}
st, out = call(f"/api/cabinets/{cab['id']}/layout", "PUT", payload)
check("合并请求成功", st == 200, st)
state = out if st == 200 else call("/api/state")[1]

check("A 现在有 6 件（2+3+1）", len(items_at(state, cells["A"])) == 6,
      f"实际 {len(items_at(state, cells['A']))}")
check("B 被搬空了", len(items_at(state, cells["B"])) == 0)
check("C 被搬空了", len(items_at(state, cells["C"])) == 0)
check("A 是 2×2", cell(state, cells["A"])["rowSpan"] == 2 and cell(state, cells["A"])["colSpan"] == 2)
check("B 退回未布局", cell(state, cells["B"])["cellRow"] is None)
check("C 退回未布局", cell(state, cells["C"])["cellRow"] is None)
check("隔壁柜的物品没被搬走", len(items_at(state, far["id"])) == 1)

# ---- 拆分：A 缩回 1×1 ----
st, out = call(f"/api/cabinets/{cab['id']}/layout", "PUT", {
    "rows": 3, "cols": 3,
    "cells": [
        {"id": cells["A"], "name": "A", "cellRow": 1, "cellCol": 1, "rowSpan": 1, "colSpan": 1},
        {"id": cells["B"], "name": "B", "cellRow": None, "cellCol": None},
        {"id": cells["C"], "name": "C", "cellRow": None, "cellCol": None},
    ],
    "deleted": [],
})
check("拆分请求成功", st == 200, st)
state = out if st == 200 else call("/api/state")[1]
check("拆分后 A 是 1×1", cell(state, cells["A"])["rowSpan"] == 1)
check("拆分后物品还在 A 里", len(items_at(state, cells["A"])) == 6)

# ---- 安全：absorb 不能跨柜子搬东西 ----
st, out = call(f"/api/cabinets/{cab['id']}/layout", "PUT", {
    "rows": 3, "cols": 3,
    "cells": [
        {"id": cells["A"], "name": "A", "cellRow": 1, "cellCol": 1, "rowSpan": 1, "colSpan": 1,
         "absorb": [far["id"]]},
        {"id": cells["B"], "name": "B", "cellRow": None, "cellCol": None},
        {"id": cells["C"], "name": "C", "cellRow": None, "cellCol": None},
    ],
    "deleted": [],
})
check("跨柜 absorb 请求本身能过", st == 200, st)
state = out if st == 200 else call("/api/state")[1]
check("隔壁柜物品仍在原处（没被偷）", len(items_at(state, far["id"])) == 1,
      f"实际 {len(items_at(state, far['id']))}")
check("A 没有多出物品", len(items_at(state, cells["A"])) == 6)

# ---- 重叠校验仍然生效 ----
st, _ = call(f"/api/cabinets/{cab['id']}/layout", "PUT", {
    "rows": 3, "cols": 3,
    "cells": [
        {"id": cells["A"], "name": "A", "cellRow": 1, "cellCol": 1, "rowSpan": 2, "colSpan": 2},
        {"id": cells["B"], "name": "B", "cellRow": 2, "cellCol": 2},
    ],
    "deleted": [],
})
check("重叠被拒绝（409）", st == 409, st)

print()
print(f"{sum(results)}/{len(results)} 通过")
raise SystemExit(0 if all(results) else 1)
