"""位置（房间 / 柜体 / 格子 / 收纳盒）与柜体布局。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import current_user
from ..db import get_db, now_iso, readonly_db
from ..ids import new_loc_id, new_qr_token
from ..serializers import item_out, loc_out

router = APIRouter(prefix="/api", tags=["locations"], dependencies=[Depends(current_user)])

KINDS = {"room", "cabinet", "furniture", "shelf", "container"}

# 内置电器（与前端 fixtures.js 一致）。后端只做白名单校验，
# 具体渲染完全由前端决定，加电器时两边同步一下即可。
FIXTURES = {
    "tv", "monitor", "speaker", "console", "router", "printer",
    "fridge", "microwave", "oven", "water",
    "washer", "aircon", "purifier", "fan",
    "aquarium", "safe", "other",
}


class LocCreate(BaseModel):
    parentId: str | None = None
    name: str = Field(min_length=1, max_length=60)
    kind: str = "shelf"
    note: str = ""
    rows: int | None = Field(default=None, ge=1, le=20)
    cols: int | None = Field(default=None, ge=1, le=20)
    cellRow: int | None = None
    cellCol: int | None = None
    rowSpan: int = Field(default=1, ge=1, le=20)
    colSpan: int = Field(default=1, ge=1, le=20)
    fixture: str | None = None


class LocPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    note: str | None = None
    sort: int | None = None
    parentId: str | None = None
    rows: int | None = Field(default=None, ge=1, le=20)
    cols: int | None = Field(default=None, ge=1, le=20)
    cellRow: int | None = None
    cellCol: int | None = None
    rowSpan: int | None = Field(default=None, ge=1, le=20)
    colSpan: int | None = Field(default=None, ge=1, le=20)
    fixture: str | None = None
    cellCover: str | None = None
    coverImage: str | None = None


class CellIn(BaseModel):
    id: str | None = None          # None 或 tmp_ 前缀 = 新建
    name: str = Field(min_length=1, max_length=60)
    # 允许为 null：合并时被并掉的格子要退回"未布局"，位置记录得留着
    cellRow: int | None = Field(default=None, ge=1, le=20)
    cellCol: int | None = Field(default=None, ge=1, le=20)
    rowSpan: int = Field(default=1, ge=1, le=20)
    colSpan: int = Field(default=1, ge=1, le=20)
    fixture: str | None = None
    # 合并时被吃进来的格子 id：它们的物品要转到这一格上。
    # 不转移的话，被并掉的格子退回未布局，里面的东西就从柜体视图里消失了。
    absorb: list[str] = Field(default_factory=list)


class LayoutBody(BaseModel):
    rows: int = Field(ge=1, le=20)
    cols: int = Field(ge=1, le=20)
    cells: list[CellIn] = Field(default_factory=list)
    deleted: list[str] = Field(default_factory=list)


@router.get("/locations")
def list_locations():
    with readonly_db() as conn:
        rows = conn.execute("SELECT * FROM locations ORDER BY sort_order, id").fetchall()
    return [loc_out(r) for r in rows]


@router.get("/locations/{loc_id}")
def get_location(loc_id: str):
    with readonly_db() as conn:
        row = conn.execute("SELECT * FROM locations WHERE id=?", (loc_id,)).fetchone()
        if not row:
            raise HTTPException(404, "位置不存在")
        items = conn.execute(
            "SELECT * FROM items WHERE location_id=? ORDER BY created_at DESC", (loc_id,)
        ).fetchall()
    out = loc_out(row)
    out["items"] = [item_out(i) for i in items]
    return out


def _next_sort(conn, parent_id: str | None) -> int:
    if parent_id:
        row = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) AS m FROM locations WHERE parent_id=?", (parent_id,)
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) AS m FROM locations WHERE parent_id IS NULL"
        ).fetchone()
    return row["m"] + 1


def _check_fixture(fixture: str | None) -> None:
    if fixture and fixture not in FIXTURES:
        raise HTTPException(400, f"不认识的电器类型：{fixture}")


def _overlaps(conn, parent_id: str, row: int, col: int, rs: int, cs: int, skip_id: str | None) -> list[str]:
    """找出与给定矩形重叠的兄弟格子，返回它们的名字。"""
    others = conn.execute(
        "SELECT id, name, cell_row, cell_col, row_span, col_span FROM locations "
        "WHERE parent_id=? AND cell_row IS NOT NULL AND id IS NOT ?",
        (parent_id, skip_id),
    ).fetchall()
    hits = []
    for o in others:
        o_r2 = o["cell_row"] + (o["row_span"] or 1) - 1
        o_c2 = o["cell_col"] + (o["col_span"] or 1) - 1
        if row <= o_r2 and o["cell_row"] <= row + rs - 1 and col <= o_c2 and o["cell_col"] <= col + cs - 1:
            hits.append(o["name"])
    return hits


@router.post("/locations")
def create_location(body: LocCreate):
    if body.kind not in KINDS:
        raise HTTPException(400, f"不认识的位置类型：{body.kind}")
    _check_fixture(body.fixture)

    with get_db() as conn:
        parent = None
        if body.parentId:
            parent = conn.execute("SELECT * FROM locations WHERE id=?", (body.parentId,)).fetchone()
            if not parent:
                raise HTTPException(404, "上级位置不存在")

        # 房间只能挂在根上；柜体只能挂在房间下（保持"房间 → 柜子 → 格子"的直觉）
        if body.kind == "room" and body.parentId:
            raise HTTPException(400, "房间必须建在最外层")
        if body.kind == "cabinet" and parent and parent["kind"] != "room":
            raise HTTPException(400, "柜子要建在房间下面")

        if body.cellRow is not None and body.cellCol is not None:
            if not parent or parent["kind"] != "cabinet":
                raise HTTPException(400, "只有柜子里的格子才有坐标")
            clash = _overlaps(conn, parent["id"], body.cellRow, body.cellCol,
                              body.rowSpan, body.colSpan, None)
            if clash:
                raise HTTPException(409, f"这个位置被「{clash[0]}」占了")

        lid = new_loc_id()
        # 房间和电器位不需要二维码；其余位置扫码直达清单
        token = None if body.kind == "room" or body.fixture else new_qr_token()
        ts = now_iso()
        conn.execute(
            "INSERT INTO locations(id, parent_id, name, kind, sort_order, qr_token, note,"
            " grid_rows, grid_cols, cell_row, cell_col, row_span, col_span, fixture,"
            " created_at, updated_at)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (lid, body.parentId, body.name.strip(), body.kind, _next_sort(conn, body.parentId),
             token, body.note, body.rows, body.cols, body.cellRow, body.cellCol,
             body.rowSpan, body.colSpan, body.fixture, ts, ts),
        )
        row = conn.execute("SELECT * FROM locations WHERE id=?", (lid,)).fetchone()
    return loc_out(row)


@router.patch("/locations/{loc_id}")
def patch_location(loc_id: str, body: LocPatch):
    _check_fixture(body.fixture)

    with get_db() as conn:
        cur = conn.execute("SELECT * FROM locations WHERE id=?", (loc_id,)).fetchone()
        if not cur:
            raise HTTPException(404, "位置不存在")

        # 改成电器位前必须清空物品 —— 电器不收纳东西
        if body.fixture and body.fixture != cur["fixture"]:
            n = conn.execute("SELECT COUNT(*) AS n FROM items WHERE location_id=?", (loc_id,)).fetchone()["n"]
            if n:
                raise HTTPException(409, f"这一格还有 {n} 件物品，先移走再改成电器位")

        fields, params = [], []
        simple = {
            "name": "name", "note": "note", "sort": "sort_order",
            "rows": "grid_rows", "cols": "grid_cols",
            "cellRow": "cell_row", "cellCol": "cell_col",
            "rowSpan": "row_span", "colSpan": "col_span",
            "cellCover": "cell_cover", "coverImage": "cover_image",
        }
        for key, col in simple.items():
            val = getattr(body, key)
            if val is not None:
                fields.append(f"{col}=?")
                params.append(val.strip() if key == "name" else val)

        # fixture 允许显式置空（电器位改回收纳格）
        if "fixture" in body.model_fields_set:
            fields.append("fixture=?")
            params.append(body.fixture or None)

        if "parentId" in body.model_fields_set:
            if body.parentId == loc_id:
                raise HTTPException(400, "不能把自己挂到自己下面")
            if body.parentId:
                child = conn.execute(
                    "WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT l.id FROM locations l JOIN sub ON l.parent_id=sub.id)"
                    " SELECT 1 FROM sub WHERE id=?",
                    (loc_id, body.parentId),
                ).fetchone()
                if child:
                    raise HTTPException(400, "不能挂到自己的子孙下面")
            fields.append("parent_id=?")
            params.append(body.parentId)
            fields.append("sort_order=?")
            params.append(_next_sort(conn, body.parentId))

        if not fields:
            raise HTTPException(400, "没有要改的内容")

        fields.append("updated_at=?")
        params.append(now_iso())
        params.append(loc_id)
        conn.execute(f"UPDATE locations SET {', '.join(fields)} WHERE id=?", params)

        row = conn.execute("SELECT * FROM locations WHERE id=?", (loc_id,)).fetchone()
    return loc_out(row)


@router.delete("/locations/{loc_id}")
def delete_location(loc_id: str):
    """删位置，连带子孙位置和里面的物品。

    先数一遍规模返回给前端做提示（对话框上写"含 N 格 M 件"）。
    """
    with get_db() as conn:
        root = conn.execute("SELECT * FROM locations WHERE id=?", (loc_id,)).fetchone()
        if not root:
            raise HTTPException(404, "位置不存在")
        if root["kind"] == "room":
            # 房间里有东西时也允许删，但要如实告知（前端做二次确认）
            pass

        ids = [r["id"] for r in conn.execute(
            "WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT l.id FROM locations l JOIN sub ON l.parent_id=sub.id)"
            " SELECT id FROM sub", (loc_id,)
        ).fetchall()]
        marks = ",".join("?" * len(ids))
        n_items = conn.execute(
            f"SELECT COUNT(*) AS n FROM items WHERE location_id IN ({marks})", ids
        ).fetchone()["n"]
        n_cells = len(ids) - 1

        # 逐层删，避免依赖外键级联的递归顺序
        conn.execute(f"DELETE FROM items WHERE location_id IN ({marks})", ids)
        conn.execute(f"DELETE FROM locations WHERE id IN ({marks})", ids)

    return {"ok": True, "locations": len(ids), "cells": n_cells, "items": n_items}


@router.put("/cabinets/{cab_id}/layout")
def save_layout(cab_id: str, body: LayoutBody):
    """一次性保存柜体布局。

    编辑器的所有改动都在前端草稿里，点保存才发这一个请求 ——
    所以这里必须是原子的：要么全成，要么全不动。
    """
    with get_db() as conn:
        cab = conn.execute("SELECT * FROM locations WHERE id=?", (cab_id,)).fetchone()
        if not cab:
            raise HTTPException(404, "柜子不存在")
        if cab["kind"] != "cabinet":
            raise HTTPException(400, "这个位置不是柜子")

        # 1) 越界与重叠检查（未布局的格子跳过）
        occupied: dict[tuple[int, int], str] = {}
        for c in body.cells:
            if c.cellRow is None or c.cellCol is None:
                continue
            if c.cellRow + c.rowSpan - 1 > body.rows or c.cellCol + c.colSpan - 1 > body.cols:
                raise HTTPException(400, f"「{c.name}」超出了 {body.rows}×{body.cols} 的范围")
            for r in range(c.cellRow, c.cellRow + c.rowSpan):
                for col in range(c.cellCol, c.cellCol + c.colSpan):
                    if (r, col) in occupied:
                        raise HTTPException(409, f"「{c.name}」和「{occupied[(r, col)]}」压在同一个格子上")
                    occupied[(r, col)] = c.name

        # 2) 删掉明确要求删除的。
        # 被 absorb 的格子不能当删除处理 —— 它的物品要先转移给宿主，
        # 顺序错了物品会被 CASCADE 一起带走。
        absorbed = {s for c in body.cells for s in c.absorb}
        for did in body.deleted:
            if did in {c.id for c in body.cells if c.id} or did in absorbed:
                continue
            conn.execute("DELETE FROM locations WHERE id=? AND parent_id=?", (did, cab_id))

        # 3) 落库。记下标 → 最终 id 的映射，新建的格子要在第 4 步才拿得到 id。
        ts = now_iso()
        final_ids: dict[int, str] = {}
        for idx, c in enumerate(body.cells):
            fx = c.fixture or None
            _check_fixture(fx)
            if c.id and not c.id.startswith("tmp_"):
                exists = conn.execute("SELECT 1 FROM locations WHERE id=? AND parent_id=?", (c.id, cab_id)).fetchone()
                if exists:
                    conn.execute(
                        "UPDATE locations SET name=?, cell_row=?, cell_col=?, row_span=?, col_span=?,"
                        " fixture=?, updated_at=? WHERE id=?",
                        (c.name.strip(), c.cellRow, c.cellCol, c.rowSpan, c.colSpan, fx, ts, c.id),
                    )
                    final_ids[idx] = c.id
                    continue
            # 新建
            lid = new_loc_id()
            conn.execute(
                "INSERT INTO locations(id, parent_id, name, kind, sort_order, qr_token, note,"
                " cell_row, cell_col, row_span, col_span, fixture, created_at, updated_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (lid, cab_id, c.name.strip(), "shelf", _next_sort(conn, cab_id),
                 None if fx else new_qr_token(), "", c.cellRow, c.cellCol,
                 c.rowSpan, c.colSpan, fx, ts, ts),
            )
            final_ids[idx] = lid

        # 4) 合并的实质：把被吃掉格子里的物品转到宿主身上。
        # 不这么做的话，格子退回未布局、物品跟着走，柜体视图里就"少东西"了。
        # 只允许在本柜子范围内搬，防止构造请求把别处的物品挪过来。
        for idx, c in enumerate(body.cells):
            host = final_ids.get(idx)
            if not host or not c.absorb:
                continue
            src = [s for s in c.absorb if s and s != host and not s.startswith("tmp_")]
            if not src:
                continue
            marks = ",".join("?" * len(src))
            conn.execute(
                f"UPDATE items SET location_id=?, updated_at=? WHERE location_id IN ({marks})"
                f" AND location_id IN (SELECT id FROM locations WHERE parent_id=?)",
                [host, ts, *src, cab_id],
            )

        # 5) 柜体尺寸
        conn.execute(
            "UPDATE locations SET grid_rows=?, grid_cols=?, updated_at=? WHERE id=?",
            (body.rows, body.cols, ts, cab_id),
        )

        locs = conn.execute("SELECT * FROM locations ORDER BY sort_order, id").fetchall()
        items = conn.execute("SELECT * FROM items").fetchall()

    return {
        "locations": [loc_out(r) for r in locs],
        "items": [item_out(r) for r in items],
    }


@router.post("/cabinets/{cab_id}/autofill")
def autofill(cab_id: str):
    """把未布局的子位置按顺序填进空格子。"""
    with get_db() as conn:
        cab = conn.execute("SELECT * FROM locations WHERE id=?", (cab_id,)).fetchone()
        if not cab:
            raise HTTPException(404, "柜子不存在")
        rows, cols = cab["grid_rows"] or 3, cab["grid_cols"] or 3

        kids = conn.execute(
            "SELECT * FROM locations WHERE parent_id=? ORDER BY sort_order, id", (cab_id,)
        ).fetchall()
        placed = [k for k in kids if k["cell_row"] is not None]
        queue = [k for k in kids if k["cell_row"] is None]

        occ = set()
        for k in placed:
            for r in range(k["cell_row"], k["cell_row"] + (k["row_span"] or 1)):
                for c in range(k["cell_col"], k["cell_col"] + (k["col_span"] or 1)):
                    occ.add((r, c))
        holes = [(r, c) for r in range(1, rows + 1) for c in range(1, cols + 1) if (r, c) not in occ]

        ts = now_iso()
        n = 0
        for k, (r, c) in zip(queue, holes):
            conn.execute(
                "UPDATE locations SET cell_row=?, cell_col=?, row_span=1, col_span=1, updated_at=? WHERE id=?",
                (r, c, ts, k["id"]),
            )
            n += 1

        locs = conn.execute("SELECT * FROM locations ORDER BY sort_order, id").fetchall()
        items = conn.execute("SELECT * FROM items").fetchall()

    return {"filled": n, "locations": [loc_out(r) for r in locs], "items": [item_out(r) for r in items]}
