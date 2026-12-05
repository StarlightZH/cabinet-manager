"""应用入口。

一份进程同时干两件事：提供 /api 接口，以及把打包好的前端当静态站发出去。
家庭内网单容器，不需要 nginx。
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import time
from contextlib import asynccontextmanager
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .backup import run_backup
from .db import UPLOAD_DIR, init_db, is_initialized
from .routers import auth, items, locations, misc, recognize

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("cabinet")

STATIC_DIR = Path(os.environ.get("CABINET_STATIC_DIR", "./static")).resolve()
BACKUP_HOUR = int(os.environ.get("CABINET_BACKUP_HOUR", "3"))

scheduler = BackgroundScheduler(timezone=os.environ.get("TZ", "Asia/Shanghai"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    log.info("数据库就绪：%s", os.environ.get("CABINET_DATA_DIR", "./data"))

    if os.environ.get("CABINET_SEED") == "1":
        from .seed import seed_if_empty
        n = seed_if_empty()
        if n:
            log.info("已导入 %s 条演示位置", n)

    scheduler.add_job(
        lambda: run_backup("daily"),
        "cron", hour=BACKUP_HOUR, minute=0, id="daily-backup",
        replace_existing=True, misfire_grace_time=3600,
    )
    scheduler.start()
    log.info("每日备份已排期：%02d:00", BACKUP_HOUR)

    yield

    scheduler.shutdown(wait=False)


app = FastAPI(title="收纳管家", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None)

app.include_router(auth.router)
app.include_router(locations.router)
app.include_router(items.router)
app.include_router(misc.router)
app.include_router(recognize.router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "same-origin"

    # 装成桌面/主屏 app 之后没有地址栏、没有刷新按钮，重新打开也不一定拿到新版：
    # 浏览器默认会按启发式缓存 index.html，于是它一直指向已经不存在的旧 bundle。
    # 所以 HTML 一律不许直接用缓存里的，必须回服务端问一次（没变化就是 304，很便宜）。
    ctype = response.headers.get("content-type", "")
    path = request.url.path
    if path == "/api/version":
        # 这个接口的全部意义就是「现在磁盘上是什么」，被缓存了就毫无用处
        response.headers["Cache-Control"] = "no-store"
    elif ctype.startswith("text/html") or path.endswith(".webmanifest"):
        response.headers["Cache-Control"] = "no-cache"
    elif path.startswith("/assets/"):
        # 文件名带内容哈希，内容变了名字就变了，可以放心长缓存
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=getattr(exc, "headers", None),
    )


# 上传的图片：/media/2026/12/xxxx.jpg（缩略图是同目录的 xxxx@s.jpg）
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=UPLOAD_DIR), name="media")


@app.get("/healthz", include_in_schema=False)
def healthz():
    return {"ok": True, "initialized": is_initialized()}


_build_cache: tuple[float, dict] | None = None


def build_info() -> dict:
    """当前镜像里那份前端产物的身份。

    装成桌面 / 主屏 app 之后没有地址栏也没有刷新按钮，用户没法主动去拿新版。
    前端拿这里的 js/css 文件名跟手上正在跑的那份比：不一样就说明有新版，
    顶栏提示一句「点此更新」——不然新功能要等他哪天重启 app 才会出现。

    版本号直接用 index.html 的内容哈希：页面里引用的 bundle 名变了，它必变；
    只改样式也算新版。
    """
    global _build_cache
    index = STATIC_DIR / "index.html"
    if not index.exists():
        return {"version": "", "js": "", "css": "", "builtAt": ""}

    mtime = index.stat().st_mtime
    if _build_cache and _build_cache[0] == mtime:
        return _build_cache[1]

    html = index.read_text(encoding="utf-8", errors="replace")
    js = re.search(r"/assets/(index-[A-Za-z0-9_-]+\.js)", html)
    css = re.search(r"/assets/(index-[A-Za-z0-9_-]+\.css)", html)
    info = {
        "version": hashlib.sha256(html.encode()).hexdigest()[:12],
        "js": js.group(1) if js else "",
        "css": css.group(1) if css else "",
        "builtAt": time.strftime("%Y-%m-%d %H:%M", time.localtime(mtime)),
    }
    _build_cache = (mtime, info)
    return info


@app.get("/api/version", include_in_schema=False)
def version():
    """不用登录也能问：登录页也可能停在旧版本上。"""
    return build_info()


# SPA 回落：/cabinet/xxx、/loc/xxx 这些前端路由都要给 index.html，
# 否则刷新页面就 404 了。必须在所有 API 路由之后注册。
if STATIC_DIR.exists():
    assets = STATIC_DIR / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith(("api/", "media/")):
            raise HTTPException(404, "not found")
        target = (STATIC_DIR / full_path).resolve()
        if full_path and str(target).startswith(str(STATIC_DIR)) and target.is_file():
            return FileResponse(target)
        return FileResponse(STATIC_DIR / "index.html")
else:
    log.warning("没找到前端构建产物（%s），只提供 /api", STATIC_DIR)
