"""杂项：全量状态、二维码、落地页解析、导出、备份。"""
from __future__ import annotations

import io
import json

import qrcode
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

from ..auth import current_user, require_admin
from ..backup import list_backups, run_backup
from ..db import get_db, now_iso, readonly_db
from ..serializers import item_out, loc_out

router = APIRouter(prefix="/api", tags=["misc"])


@router.get("/state")
def state(user=Depends(current_user)):
    """前端启动时一次性把全量数据拉走。

    家庭数据量（几千条）一次传输几百 KB，比按需请求更省事，
    也让搜索、筛选、统计全部在本地完成，输入即出结果。
    """
    with readonly_db() as conn:
        locs = conn.execute("SELECT * FROM locations ORDER BY sort_order, id").fetchall()
        items = conn.execute("SELECT * FROM items ORDER BY created_at DESC").fetchall()
    return {
        "locations": [loc_out(r) for r in locs],
        "items": [item_out(r) for r in items],
        "serverTime": now_iso(),
    }


@router.get("/qr/{token}.png")
def qr_png(token: str, request: Request, size: int = 320):
    """位置二维码。内容是 /p/<token>，手机相机扫了直达位置页。"""
    with readonly_db() as conn:
        row = conn.execute("SELECT id, name FROM locations WHERE qr_token=?", (token,)).fetchone()
    if not row:
        raise HTTPException(404, "二维码不存在")

    base = str(request.base_url).rstrip("/")
    url = f"{base}/p/{token}"

    img = qrcode.make(url, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return Response(
        content=buf.getvalue(),
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/resolve/{token}")
def resolve(token: str):
    """扫码落地：短码 → 位置 id，前端据此跳转。"""
    with readonly_db() as conn:
        row = conn.execute(
            "SELECT id, name, parent_id FROM locations WHERE qr_token=?", (token,)
        ).fetchone()
    if not row:
        raise HTTPException(404, "这个二维码不认识，可能位置已经被删了")
    return {"id": row["id"], "name": row["name"]}


@router.get("/export/json")
def export_json(user=Depends(current_user)):
    with readonly_db() as conn:
        locs = [dict(r) for r in conn.execute("SELECT * FROM locations ORDER BY sort_order, id")]
        items = [dict(r) for r in conn.execute("SELECT * FROM items ORDER BY created_at")]
        users = [dict(r) for r in conn.execute(
            "SELECT id, username, display_name, role, is_active, created_at FROM users")]
    payload = {
        "version": 1,
        "exportedAt": now_iso(),
        "locations": locs,
        "items": items,
        "users": users,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=2)
    filename = f"cabinet-{now_iso()[:10]}.json"
    return Response(
        content=body.encode("utf-8"),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/excel")
def export_excel(user=Depends(current_user)):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    with readonly_db() as conn:
        locs = conn.execute("SELECT * FROM locations ORDER BY sort_order, id").fetchall()
        items = conn.execute("SELECT * FROM items ORDER BY created_at").fetchall()

    by_id = {r["id"]: r for r in locs}

    def path_of(lid: str) -> str:
        names, cur, guard = [], by_id.get(lid), 0
        while cur and guard < 30:
            names.append(cur["name"])
            cur = by_id.get(cur["parent_id"])
            guard += 1
        return " › ".join(reversed(names))

    wb = Workbook()
    head_font = Font(bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="B0603A")

    def style_sheet(ws, widths):
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w
        for cell in ws[1]:
            cell.font = head_font
            cell.fill = head_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.freeze_panes = "A2"

    # 位置表
    ws = wb.active
    ws.title = "位置"
    ws.append(["ID", "名称", "类型", "完整路径", "行", "列", "跨行", "跨列", "电器位", "备注", "二维码短码"])
    for r in locs:
        ws.append([
            r["id"], r["name"], r["kind"], path_of(r["id"]),
            r["cell_row"], r["cell_col"], r["row_span"], r["col_span"],
            r["fixture"] or "", r["note"] or "", r["qr_token"] or "",
        ])
    style_sheet(ws, [10, 24, 10, 44, 6, 6, 6, 6, 10, 30, 12])

    # 物品表
    ws2 = wb.create_sheet("物品")
    ws2.append(["ID", "名称", "类别", "数量", "单位", "所在位置", "完整路径", "备注", "录入时间"])
    for r in items:
        ws2.append([
            r["id"], r["name"], r["category"], r["quantity"], r["unit"],
            by_id.get(r["location_id"])["name"] if r["location_id"] in by_id else "",
            path_of(r["location_id"]), r["note"] or "", r["created_at"],
        ])
    style_sheet(ws2, [10, 28, 10, 8, 8, 20, 44, 30, 20])

    # 药品表
    ws3 = wb.create_sheet("药品")
    ws3.append(["名称", "规格", "剂型", "数量", "单位", "到期日", "开封日", "开封后可用天数", "完整路径", "备注"])
    for r in items:
        if not r["is_medicine"]:
            continue
        ws3.append([
            r["name"], r["spec"] or "", r["dosage_form"] or "",
            r["quantity"], r["unit"], r["expire_on"] or "",
            r["opened_on"] or "", r["shelf_life_days"] or "",
            path_of(r["location_id"]), r["note"] or "",
        ])
    style_sheet(ws3, [28, 18, 12, 8, 8, 14, 14, 18, 44, 30])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"cabinet-{now_iso()[:10]}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/backups")
def get_backups(user=Depends(require_admin)):
    return list_backups()


@router.post("/backups")
def do_backup(user=Depends(require_admin)):
    result = run_backup("manual")
    if result["status"] != "ok":
        raise HTTPException(500, f"备份失败：{result['message']}")
    return result


@router.get("/status")
def status(user=Depends(current_user)):
    """给设置页看的运行状态。"""
    with readonly_db() as conn:
        n_loc = conn.execute("SELECT COUNT(*) AS n FROM locations").fetchone()["n"]
        n_item = conn.execute("SELECT COUNT(*) AS n FROM items").fetchone()["n"]
        n_photo = conn.execute("SELECT COUNT(*) AS n FROM items WHERE image_path IS NOT NULL").fetchone()["n"]
        last = conn.execute(
            "SELECT * FROM backups WHERE status='ok' ORDER BY id DESC LIMIT 1"
        ).fetchone()
    return {
        "locations": n_loc,
        "items": n_item,
        "photos": n_photo,
        "lastBackup": {
            "filename": last["filename"],
            "size": last["size"],
            "createdAt": last["created_at"],
        } if last else None,
    }


class PurgeBody(BaseModel):
    confirm: str


@router.post("/admin/purge")
def purge_data(body: PurgeBody, admin=Depends(require_admin)):
    """清空所有位置和物品，保留账号。

    演示数据看完想从零开始时用。要求手打确认词，避免手滑。
    删之前强制备份一份，删错了还能捞回来。
    """
    if body.confirm.strip() != "清空全部数据":
        raise HTTPException(400, "确认词不对，什么都没删")

    snap = run_backup("before-purge")

    with get_db() as conn:
        photos = [r["image_path"] for r in conn.execute(
            "SELECT image_path FROM items WHERE image_path IS NOT NULL"
        ).fetchall()]
        conn.execute("DELETE FROM items")
        conn.execute("DELETE FROM locations")

    from ..images import delete_photo
    for p in photos:
        delete_photo(p)

    return {"ok": True, "backup": snap["filename"]}
