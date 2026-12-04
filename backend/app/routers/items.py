"""物品增删改查与拍照上传。"""
from __future__ import annotations

import re
from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from ..auth import current_user
from ..db import get_db, now_iso, readonly_db
from ..ids import new_item_id
from ..images import delete_photo, save_photo
from ..serializers import item_out

router = APIRouter(prefix="/api", tags=["items"], dependencies=[Depends(current_user)])

TINTS = ["#e9dfcd", "#dfe8dc", "#e2dff0", "#f0dedb", "#dde5ef", "#efe6d3"]
CATEGORIES = {"药品", "日用品", "食品", "工具", "文具", "电子", "衣物", "其他"}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_UPLOAD = 25 * 1024 * 1024  # 25MB，手机原图够用了


def _tint_for(item_id: str) -> str:
    return TINTS[sum(map(ord, item_id)) % len(TINTS)]


def _date_or_none(value: str | None, field: str) -> str | None:
    if not value or not value.strip():
        return None
    v = value.strip()
    if not DATE_RE.match(v):
        raise HTTPException(400, f"{field}要写成 2026-12-31 这种格式")
    try:
        date.fromisoformat(v)
    except ValueError:
        raise HTTPException(400, f"{field}不是个有效日期") from None
    return v


def _ensure_storable(conn, loc_id: str) -> None:
    loc = conn.execute("SELECT * FROM locations WHERE id=?", (loc_id,)).fetchone()
    if not loc:
        raise HTTPException(404, "位置不存在")
    if loc["fixture"]:
        raise HTTPException(400, "这是电器位，不能放物品")
    if loc["kind"] == "room":
        raise HTTPException(400, "要选到具体的柜子或格子，不能直接放到房间")


@router.get("/items")
def list_items(q: str | None = None, category: str | None = None):
    sql = "SELECT * FROM items"
    where, params = [], []
    if q:
        # 名称 / 备注 / 所在位置名字，三处模糊匹配
        where.append(
            "(i.name LIKE ? OR i.note LIKE ? OR i.location_id IN "
            "(SELECT id FROM locations WHERE name LIKE ?))"
        )
        like = f"%{q.strip()}%"
        params += [like, like, like]
    if category and category != "全部":
        where.append("i.category = ?")
        params.append(category)
    if where:
        sql = "SELECT i.* FROM items i WHERE " + " AND ".join(where)
    sql += " ORDER BY i.created_at DESC"

    with readonly_db() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [item_out(r) for r in rows]


@router.get("/items/{item_id}")
def get_item(item_id: str):
    with readonly_db() as conn:
        row = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
    if not row:
        raise HTTPException(404, "物品不存在")
    return item_out(row)


async def _read_upload(file: UploadFile | None) -> bytes | None:
    if file is None:
        return None
    data = await file.read()
    if not data:
        return None
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "图片太大了，超过 25MB")
    return data


@router.post("/items", status_code=201)
async def create_item(
    name: str = Form(...),
    locationId: str = Form(...),
    category: str = Form("其他"),
    quantity: float = Form(1),
    unit: str = Form("件"),
    note: str = Form(""),
    isMedicine: bool = Form(False),
    producedOn: str = Form(""),
    expireOn: str = Form(""),
    openedOn: str = Form(""),
    shelfLifeDays: str = Form(""),
    dosageForm: str = Form(""),
    spec: str = Form(""),
    tint: str = Form(""),
    file: UploadFile | None = File(None),
    user=Depends(current_user),
):
    if not name.strip():
        raise HTTPException(400, "名称不能为空")
    if category not in CATEGORIES:
        category = "其他"

    data = await _read_upload(file)
    iid = new_item_id()

    image_path = None
    if data:
        try:
            image_path = save_photo(data, iid)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None

    shelf = None
    if shelfLifeDays.strip():
        if not shelfLifeDays.strip().isdigit():
            raise HTTPException(400, "开封后可用天数要填数字")
        shelf = int(shelfLifeDays.strip())

    ts = now_iso()
    with get_db() as conn:
        _ensure_storable(conn, locationId)
        conn.execute(
            "INSERT INTO items(id, location_id, name, category, quantity, unit, image_path, tint, note,"
            " is_medicine, produced_on, expire_on, opened_on, shelf_life_days, dosage_form, spec,"
            " created_by, created_at, updated_at)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                iid, locationId, name.strip(), category, quantity, unit.strip() or "件",
                image_path, tint.strip() or _tint_for(iid), note,
                1 if isMedicine else 0,
                _date_or_none(producedOn, "生产日期"),
                _date_or_none(expireOn, "到期日"),
                _date_or_none(openedOn, "开封日"),
                shelf, dosageForm.strip(), spec.strip(),
                user["id"], ts, ts,
            ),
        )
        row = conn.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
    return item_out(row)


@router.patch("/items/{item_id}")
async def update_item(
    item_id: str,
    name: str | None = Form(None),
    locationId: str | None = Form(None),
    category: str | None = Form(None),
    quantity: float | None = Form(None),
    unit: str | None = Form(None),
    note: str | None = Form(None),
    isMedicine: bool | None = Form(None),
    producedOn: str | None = Form(None),
    expireOn: str | None = Form(None),
    openedOn: str | None = Form(None),
    shelfLifeDays: str | None = Form(None),
    dosageForm: str | None = Form(None),
    spec: str | None = Form(None),
    removePhoto: bool = Form(False),
    file: UploadFile | None = File(None),
):
    with get_db() as conn:
        cur = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        if not cur:
            raise HTTPException(404, "物品不存在")

        if locationId and locationId != cur["location_id"]:
            _ensure_storable(conn, locationId)

        fields, params = [], []

        def put(col, val):
            fields.append(f"{col}=?")
            params.append(val)

        if name is not None:
            if not name.strip():
                raise HTTPException(400, "名称不能为空")
            put("name", name.strip())
        if locationId is not None:
            put("location_id", locationId)
        if category is not None:
            put("category", category if category in CATEGORIES else "其他")
        if quantity is not None:
            put("quantity", quantity)
        if unit is not None:
            put("unit", unit.strip() or "件")
        if note is not None:
            put("note", note)
        if isMedicine is not None:
            put("is_medicine", 1 if isMedicine else 0)
        if producedOn is not None:
            put("produced_on", _date_or_none(producedOn, "生产日期"))
        if expireOn is not None:
            put("expire_on", _date_or_none(expireOn, "到期日"))
        if openedOn is not None:
            put("opened_on", _date_or_none(openedOn, "开封日"))
        if shelfLifeDays is not None:
            v = shelfLifeDays.strip()
            if v and not v.isdigit():
                raise HTTPException(400, "开封后可用天数要填数字")
            put("shelf_life_days", int(v) if v else None)
        if dosageForm is not None:
            put("dosage_form", dosageForm.strip())
        if spec is not None:
            put("spec", spec.strip())

        data = await _read_upload(file)
        old_photo = cur["image_path"]
        if data:
            try:
                new_path = save_photo(data, item_id)
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from None
            put("image_path", new_path)
            old_photo = cur["image_path"]
        elif removePhoto:
            put("image_path", None)

        if not fields:
            raise HTTPException(400, "没有要改的内容")

        put("updated_at", now_iso())
        params.append(item_id)
        conn.execute(f"UPDATE items SET {', '.join(fields)} WHERE id=?", params)

        # 换图或删图后，把旧文件清掉（在新图已经落盘之后，失败也不影响数据）
        if (data or removePhoto) and old_photo:
            delete_photo(old_photo)

        row = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
    return item_out(row)


@router.delete("/items/{item_id}")
def delete_item(item_id: str):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        if not row:
            raise HTTPException(404, "物品不存在")
        conn.execute("DELETE FROM items WHERE id=?", (item_id,))
    delete_photo(row["image_path"])
    return {"ok": True}


@router.post("/items/{item_id}/move")
def move_item(item_id: str, locationId: str = Form(...)):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        if not row:
            raise HTTPException(404, "物品不存在")
        _ensure_storable(conn, locationId)
        conn.execute(
            "UPDATE items SET location_id=?, updated_at=? WHERE id=?",
            (locationId, now_iso(), item_id),
        )
        out = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
    return item_out(out)
