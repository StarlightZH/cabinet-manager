"""图片处理：方向修正、压缩、生成缩略图。

手机直出的照片动辄 4-6MB，柜体视图一屏要放二三十张，
所以每张图存两档：
  主图  <id>.jpg   长边 1600，详情页用
  缩略  <id>@s.jpg 长边 420，格子和列表用
"""
from __future__ import annotations

import io
from datetime import date
from pathlib import Path

from PIL import Image, ImageOps

from .db import UPLOAD_DIR

MAIN_MAX = 1600
THUMB_MAX = 420
QUALITY = 82


def _encode(img: Image.Image, max_side: int) -> bytes:
    img = img.copy()
    img.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=QUALITY, optimize=True, progressive=True)
    return buf.getvalue()


def save_photo(data: bytes, stem: str) -> str:
    """存一张图，返回相对路径（如 2026/12/Iabc123.jpg）。

    抛 ValueError 表示不是有效图片，由路由层转成 400。
    """
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as exc:  # noqa: BLE001
        raise ValueError("这个文件不是能识别的图片") from exc

    # 手机照片的旋转信息存在 EXIF 里，不修正的话在网页上是躺着的
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")

    today = date.today()
    rel_dir = Path(f"{today:%Y}/{today:%m}")
    abs_dir = UPLOAD_DIR / rel_dir
    abs_dir.mkdir(parents=True, exist_ok=True)

    main_path = abs_dir / f"{stem}.jpg"
    thumb_path = abs_dir / f"{stem}@s.jpg"
    main_path.write_bytes(_encode(img, MAIN_MAX))
    thumb_path.write_bytes(_encode(img, THUMB_MAX))

    return f"{rel_dir.as_posix()}/{stem}.jpg"


def delete_photo(rel_path: str | None) -> None:
    """删主图和对应的缩略图，找不到就算了。"""
    if not rel_path:
        return
    try:
        main = (UPLOAD_DIR / rel_path).resolve()
        if not str(main).startswith(str(UPLOAD_DIR)):
            return  # 防目录穿越
        if main.exists():
            main.unlink()
        thumb = main.with_name(main.stem + "@s.jpg")
        if thumb.exists():
            thumb.unlink()
    except OSError:
        pass


def thumb_path_of(rel_path: str | None) -> str | None:
    if not rel_path:
        return None
    p = Path(rel_path)
    return f"{p.parent.as_posix()}/{p.stem}@s.jpg"
