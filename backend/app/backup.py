"""数据库备份：每日快照 + 保留最近 N 份。"""
from __future__ import annotations

import os
import sqlite3
from datetime import datetime
from pathlib import Path

from .db import DB_PATH, get_db, now_iso, readonly_db

BACKUP_DIR = Path(os.environ.get("CABINET_BACKUP_DIR", "./backups")).resolve()
KEEP = int(os.environ.get("CABINET_BACKUP_KEEP", "30"))


def run_backup(reason: str = "manual") -> dict:
    """用 SQLite 的在线备份 API 拿一份一致性快照。

    直接 copy 文件在 WAL 模式下可能拷到半截状态，backup() 会处理好。
    """
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = BACKUP_DIR / f"cabinet-{stamp}.db"

    n = 1
    while target.exists():
        target = BACKUP_DIR / f"cabinet-{stamp}-{n}.db"
        n += 1

    try:
        src = sqlite3.connect(DB_PATH)
        dst = sqlite3.connect(target)
        with dst:
            src.backup(dst)
        dst.close()
        src.close()
        size = target.stat().st_size
        status, message = "ok", reason
    except Exception as exc:  # noqa: BLE001
        size = 0
        status, message = "error", str(exc)[:300]

    with get_db() as conn:
        conn.execute(
            "INSERT INTO backups(filename, size, status, message, created_at) VALUES(?,?,?,?,?)",
            (target.name, size, status, message, now_iso()),
        )

    if status == "ok":
        _prune()

    return {"filename": target.name, "size": size, "status": status, "message": message}


def _prune() -> None:
    """只留最近 KEEP 份，多的删掉。"""
    files = sorted(BACKUP_DIR.glob("cabinet-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in files[KEEP:]:
        try:
            old.unlink()
        except OSError:
            pass


def list_backups(limit: int = 20) -> list[dict]:
    with readonly_db() as conn:
        rows = conn.execute(
            "SELECT * FROM backups ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [
        {
            "id": r["id"],
            "filename": r["filename"],
            "size": r["size"],
            "status": r["status"],
            "message": r["message"],
            "createdAt": r["created_at"],
        }
        for r in rows
    ]
