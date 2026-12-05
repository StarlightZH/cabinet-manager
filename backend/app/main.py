"""应用入口。

一份进程同时干两件事：提供 /api 接口，以及把打包好的前端当静态站发出去。
家庭内网单容器，不需要 nginx。
"""
from __future__ import annotations

import logging
import os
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
