"""密码哈希、会话、FastAPI 依赖。"""
from __future__ import annotations

from datetime import datetime, timedelta

import bcrypt
from fastapi import Cookie, Depends, HTTPException, status

from .db import get_db, now_iso, readonly_db
from .ids import new_session_token

COOKIE_NAME = "cb_session"
SESSION_DAYS = 7


def hash_password(password: str) -> str:
    # bcrypt 只认前 72 字节，中文密码按 utf-8 可能超，先截断再做
    raw = password.encode("utf-8")[:72]
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=11)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], hashed.encode())
    except (ValueError, TypeError):
        return False


def create_session(user_id: int) -> str:
    token = new_session_token()
    expires = (datetime.now().astimezone() + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds")
    with get_db() as conn:
        conn.execute(
            "INSERT INTO sessions(token, user_id, created_at, expires_at) VALUES(?,?,?,?)",
            (token, user_id, now_iso(), expires),
        )
        # 顺手清掉过期会话，免得表无限长
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now_iso(),))
    return token


def drop_session(token: str) -> None:
    with get_db() as conn:
        conn.execute("DELETE FROM sessions WHERE token=?", (token,))


def user_from_token(token: str | None):
    if not token:
        return None
    with readonly_db() as conn:
        row = conn.execute(
            "SELECT u.id, u.username, u.display_name, u.role, u.is_active, s.expires_at "
            "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token=?",
            (token,),
        ).fetchone()
    if not row:
        return None
    if row["expires_at"] < now_iso():
        return None
    if not row["is_active"]:
        return None
    return row


def current_user(cb_session: str | None = Cookie(default=None)):
    user = user_from_token(cb_session)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="请先登录")
    return user


def require_admin(user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有管理员能做这个操作")
    return user


def user_payload(row) -> dict:
    return {
        "id": row["id"],
        "username": row["username"],
        "displayName": row["display_name"],
        "role": row["role"],
        "isActive": bool(row["is_active"]),
    }
