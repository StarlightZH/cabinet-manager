"""认证与账号管理。"""
from __future__ import annotations

import time
from collections import defaultdict

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..auth import (
    COOKIE_NAME,
    SESSION_DAYS,
    create_session,
    current_user,
    drop_session,
    hash_password,
    require_admin,
    user_payload,
    verify_password,
)
from ..db import get_db, is_initialized, now_iso, readonly_db

router = APIRouter(prefix="/api", tags=["auth"])

# 登录失败限速：同一 IP 10 分钟内失败 8 次，锁 10 分钟。
# 内网环境也值得做 —— 家里有人乱试密码同样烦。
_FAILS: dict[str, list[float]] = defaultdict(list)
_WINDOW = 600
_LIMIT = 8


def _check_rate(ip: str) -> None:
    now = time.time()
    hits = [t for t in _FAILS[ip] if now - t < _WINDOW]
    _FAILS[ip] = hits
    if len(hits) >= _LIMIT:
        wait = int((_WINDOW - (now - hits[0])) / 60) + 1
        raise HTTPException(429, f"密码错太多次了，{wait} 分钟后再试")


def _note_fail(ip: str) -> None:
    _FAILS[ip].append(time.time())


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=200)


class SetupBody(BaseModel):
    username: str = Field(min_length=2, max_length=32)
    password: str = Field(min_length=6, max_length=200)
    displayName: str = Field(default="", max_length=64)


class NewUser(BaseModel):
    username: str = Field(min_length=2, max_length=32)
    password: str = Field(min_length=6, max_length=200)
    displayName: str = Field(default="", max_length=64)
    role: str = Field(default="member", pattern="^(admin|member)$")


class UserPatch(BaseModel):
    displayName: str | None = Field(default=None, max_length=64)
    password: str | None = Field(default=None, min_length=6, max_length=200)
    role: str | None = Field(default=None, pattern="^(admin|member)$")
    isActive: bool | None = None


@router.get("/bootstrap")
def bootstrap():
    """前端启动先问这个：要不要引导建管理员、当前有没有登录。"""
    return {"initialized": is_initialized()}


@router.post("/setup")
def setup(body: SetupBody, response: Response):
    if is_initialized():
        raise HTTPException(400, "已经初始化过了，直接登录即可")
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO users(username, password_hash, display_name, role, is_active, created_at) "
            "VALUES(?,?,?,?,1,?)",
            (body.username.strip(), hash_password(body.password),
             (body.displayName or body.username).strip(), "admin", now_iso()),
        )
        uid = cur.lastrowid
    token = create_session(uid)
    _set_cookie(response, token)
    return {"ok": True, "user": {"id": uid, "username": body.username, "displayName": body.displayName or body.username, "role": "admin", "isActive": True}}


@router.post("/login")
def login(body: Credentials, request: Request, response: Response):
    ip = request.client.host if request.client else "?"
    _check_rate(ip)

    with readonly_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username=?", (body.username.strip(),)).fetchone()

    if not row or not verify_password(body.password, row["password_hash"]):
        _note_fail(ip)
        raise HTTPException(401, "用户名或密码不对")
    if not row["is_active"]:
        raise HTTPException(403, "这个账号已被停用，找管理员开一下")

    _FAILS.pop(ip, None)
    token = create_session(row["id"])
    _set_cookie(response, token)
    return {"ok": True, "user": user_payload(row)}


@router.post("/logout")
def logout(response: Response, cb_session: str | None = Cookie(default=None)):
    if cb_session:
        drop_session(cb_session)
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me")
def me(user=Depends(current_user)):
    return user_payload(user)


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=SESSION_DAYS * 24 * 3600,
        httponly=True,
        samesite="lax",
        path="/",
    )


# ---------------- 账号管理（管理员） ----------------

@router.get("/users")
def list_users(admin=Depends(require_admin)):
    with readonly_db() as conn:
        rows = conn.execute(
            "SELECT * FROM users ORDER BY role='member', id"
        ).fetchall()
    return [user_payload(r) for r in rows]


@router.post("/users")
def create_user(body: NewUser, admin=Depends(require_admin)):
    with get_db() as conn:
        exists = conn.execute("SELECT 1 FROM users WHERE username=?", (body.username.strip(),)).fetchone()
        if exists:
            raise HTTPException(400, "这个用户名已经有了")
        cur = conn.execute(
            "INSERT INTO users(username, password_hash, display_name, role, is_active, created_at) "
            "VALUES(?,?,?,?,1,?)",
            (body.username.strip(), hash_password(body.password),
             body.displayName or body.username, body.role, now_iso()),
        )
        uid = cur.lastrowid
        row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    return user_payload(row)


@router.patch("/users/{uid}")
def patch_user(uid: int, body: UserPatch, admin=Depends(require_admin)):
    fields, params = [], []
    if body.displayName is not None:
        fields.append("display_name=?")
        params.append(body.displayName)
    if body.password is not None:
        fields.append("password_hash=?")
        params.append(hash_password(body.password))
    if body.role is not None:
        # 不许把最后一个管理员降级，否则没人能管账了
        if body.role != "admin":
            with readonly_db() as conn:
                n = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1").fetchone()["n"]
            if n <= 1:
                raise HTTPException(400, "至少要留一个管理员")
        fields.append("role=?")
        params.append(body.role)
    if body.isActive is not None:
        if body.isActive is False:
            with readonly_db() as conn:
                n = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1").fetchone()["n"]
                target = conn.execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()
            if target and target["role"] == "admin" and n <= 1:
                raise HTTPException(400, "不能停用唯一的管理员")
        fields.append("is_active=?")
        params.append(1 if body.isActive else 0)

    if not fields:
        raise HTTPException(400, "没有要改的内容")

    with get_db() as conn:
        params.append(uid)
        conn.execute(f"UPDATE users SET {', '.join(fields)} WHERE id=?", params)
        if body.isActive is False or body.password is not None:
            # 改密码或停用后，把该用户的会话全部踢掉
            conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not row:
        raise HTTPException(404, "用户不存在")
    return user_payload(row)


@router.delete("/users/{uid}")
def delete_user(uid: int, admin=Depends(require_admin)):
    if uid == admin["id"]:
        raise HTTPException(400, "不能删自己")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not row:
            raise HTTPException(404, "用户不存在")
        if row["role"] == "admin":
            n = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role='admin'").fetchone()["n"]
            if n <= 1:
                raise HTTPException(400, "至少要留一个管理员")
        conn.execute("DELETE FROM users WHERE id=?", (uid,))
    return {"ok": True}
