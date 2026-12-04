"""SQLite 连接与表结构。

设计取舍：
- 不用 ORM。表就 6 张，手写 SQL 更短、更可控，容器启动也更快。
- 一次请求一个连接。SQLite 的连接建立成本极低（微秒级），
  换来的是完全没有连接池状态污染的问题，也让 FastAPI 的同步路由
  可以随便跑在线程池里。
- WAL 模式 + busy_timeout，读写不互斥，家庭规模的并发绰绰有余。
"""
from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

DATA_DIR = Path(os.environ.get("CABINET_DATA_DIR", "./data")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "cabinet.db"

SCHEMA_VERSION = 1


def now_iso() -> str:
    """本地时间，秒级。容器里 TZ=Asia/Shanghai 时就是北京时间。"""
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=8000")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


@contextmanager
def get_db():
    """请求级连接。正常退出提交，异常回滚。

    isolation_level=None 表示手动管理事务，这里显式 BEGIN，
    避免 sqlite3 模块隐式开启事务带来的意外锁。
    """
    conn = _connect()
    try:
        conn.execute("BEGIN")
        yield conn
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


@contextmanager
def readonly_db():
    """只读查询用的连接，不开事务，省掉 BEGIN/COMMIT 开销。"""
    conn = _connect()
    try:
        yield conn
    finally:
        conn.close()


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT 'member',   -- admin | member
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS locations (
    id          TEXT PRIMARY KEY,
    parent_id   TEXT REFERENCES locations(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'shelf',  -- room|cabinet|furniture|shelf|container
    sort_order  INTEGER NOT NULL DEFAULT 1,
    qr_token    TEXT UNIQUE,
    note        TEXT NOT NULL DEFAULT '',

    -- 柜体网格（仅 kind=cabinet 有意义）
    grid_rows   INTEGER,
    grid_cols   INTEGER,
    grid_gap    INTEGER NOT NULL DEFAULT 6,

    -- 格子坐标（父节点为柜体时使用；NULL = 未布局）
    cell_row    INTEGER,
    cell_col    INTEGER,
    row_span    INTEGER NOT NULL DEFAULT 1,
    col_span    INTEGER NOT NULL DEFAULT 1,

    cell_cover  TEXT,
    cover_image TEXT,
    fixture     TEXT,                            -- 电器位，NULL = 普通收纳格

    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loc_parent ON locations(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_loc_qr ON locations(qr_token);

CREATE TABLE IF NOT EXISTS items (
    id            TEXT PRIMARY KEY,
    location_id   TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    category      TEXT NOT NULL DEFAULT '其他',
    quantity      REAL NOT NULL DEFAULT 1,
    unit          TEXT NOT NULL DEFAULT '件',
    image_path    TEXT,
    tint          TEXT NOT NULL DEFAULT '#e9dfcd',
    note          TEXT NOT NULL DEFAULT '',

    is_medicine   INTEGER NOT NULL DEFAULT 0,
    produced_on   TEXT,
    expire_on     TEXT,
    opened_on     TEXT,
    shelf_life_days INTEGER,
    dosage_form   TEXT,
    spec          TEXT,

    created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_item_loc ON items(location_id);
CREATE INDEX IF NOT EXISTS idx_item_med ON items(is_medicine, expire_on);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    filename   TEXT NOT NULL,
    size       INTEGER NOT NULL DEFAULT 0,
    status     TEXT NOT NULL DEFAULT 'ok',
    message    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
"""


def init_db() -> None:
    """建目录、建表、记录 schema 版本。可重复执行。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    conn = _connect()
    try:
        conn.executescript(SCHEMA)
        cur = conn.execute("PRAGMA user_version")
        version = cur.fetchone()[0]
        if version < SCHEMA_VERSION:
            # 后续加字段时在这里按 version 顺序补 ALTER TABLE
            conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
    finally:
        conn.close()


def get_setting(key: str, default: str | None = None) -> str | None:
    with readonly_db() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(key: str, value: str) -> None:
    with get_db() as conn:
        conn.execute(
            "INSERT INTO settings(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )


def is_initialized() -> bool:
    """有没有管理员账号 —— 决定前端是走「首次部署」还是「登录」。"""
    with readonly_db() as conn:
        row = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role='admin'").fetchone()
    return row["n"] > 0
