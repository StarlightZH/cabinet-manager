"""DB 行 → 前端 JSON。

前端沿用原型期的字段名（camelCase、rows/cols、locId、qty），
这样页面组件一行不用改，数据层换掉就行。
"""
from __future__ import annotations

import sqlite3

from .images import thumb_path_of


def loc_out(r: sqlite3.Row) -> dict:
    return {
        "id": r["id"],
        "parentId": r["parent_id"],
        "name": r["name"],
        "kind": r["kind"],
        "sort": r["sort_order"],
        "note": r["note"] or "",
        "rows": r["grid_rows"],
        "cols": r["grid_cols"],
        "gap": r["grid_gap"],
        "cellRow": r["cell_row"],
        "cellCol": r["cell_col"],
        "rowSpan": r["row_span"] or 1,
        "colSpan": r["col_span"] or 1,
        "cellCover": r["cell_cover"],
        "coverImage": r["cover_image"],
        "qr": r["qr_token"],
        "fixture": r["fixture"],
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }


def item_out(r: sqlite3.Row) -> dict:
    return {
        "id": r["id"],
        "locId": r["location_id"],
        "name": r["name"],
        "category": r["category"],
        "qty": r["quantity"],
        "unit": r["unit"],
        "tint": r["tint"],
        "note": r["note"] or "",
        "isMedicine": bool(r["is_medicine"]),
        "producedOn": r["produced_on"],
        "expireOn": r["expire_on"],
        "openedOn": r["opened_on"],
        "shelfLifeDays": r["shelf_life_days"],
        "form": r["dosage_form"],
        "spec": r["spec"],
        "image": r["image_path"],
        "thumb": thumb_path_of(r["image_path"]),
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }
