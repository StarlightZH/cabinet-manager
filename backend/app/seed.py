"""首次部署导入演示数据。

数据来自原型（frontend/src/mock/data.js 导出），让新装的应用一打开
就有内容可看、可以点。设置页有「清空数据」可以抹掉重来。
"""
from __future__ import annotations

import json
from pathlib import Path

from .db import get_db, get_setting, now_iso, readonly_db, set_setting
from .ids import new_qr_token

SEED_FILE = Path(__file__).with_name("seed_data.json")


def seed_if_empty() -> int:
    """只在"从来没导过"时导入。

    不能只看 locations 是否为空 —— 用户清空数据（purge）之后重启容器，
    位置表又是空的，演示数据就会复活，等于清了也白清。
    所以用 settings 里的 seed_done 做一次性闸门。
    """
    if get_setting("seed_done"):
        return 0
    with readonly_db() as conn:
        n = conn.execute("SELECT COUNT(*) AS n FROM locations").fetchone()["n"]
    if n:
        # 已有真实数据（比如导过种子后手工录入了），补个标记免得以后误判
        set_setting("seed_done", "1")
        return 0
    return _load()


def reset_and_seed() -> int:
    with get_db() as conn:
        conn.execute("DELETE FROM items")
        conn.execute("DELETE FROM locations")
    return _load()


def _load() -> int:
    if not SEED_FILE.exists():
        return 0
    data = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    ts = now_iso()

    with get_db() as conn:
        for loc in data["locations"]:
            kind = loc.get("kind", "shelf")
            fx = loc.get("fixture")
            conn.execute(
                "INSERT INTO locations(id, parent_id, name, kind, sort_order, qr_token, note,"
                " grid_rows, grid_cols, grid_gap, cell_row, cell_col, row_span, col_span,"
                " fixture, created_at, updated_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    loc["id"], loc.get("parentId"), loc["name"], kind,
                    loc.get("sort", 1),
                    None if kind == "room" or fx else new_qr_token(),
                    loc.get("note", ""),
                    loc.get("rows"), loc.get("cols"), 6,
                    loc.get("cellRow"), loc.get("cellCol"),
                    loc.get("rowSpan", 1), loc.get("colSpan", 1),
                    fx, ts, ts,
                ),
            )

        for it in data["items"]:
            conn.execute(
                "INSERT INTO items(id, location_id, name, category, quantity, unit, tint, note,"
                " is_medicine, expire_on, opened_on, shelf_life_days, dosage_form, spec,"
                " created_at, updated_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    it["id"], it["locId"], it["name"], it.get("category", "其他"),
                    it.get("qty", 1), it.get("unit", "件"),
                    it.get("tint", "#e9dfcd"), it.get("note", ""),
                    1 if it.get("isMedicine") else 0,
                    it.get("expireOn"), it.get("openedOn"), it.get("shelfLifeDays"),
                    it.get("form", ""), it.get("spec", ""),
                    ts, ts,
                ),
            )

    set_setting("seed_done", "1")
    return len(data["locations"])
