"""拍照识别用的 OCR 引擎：RapidOCR。

为什么是它：PaddleOCR 的模型转成 ONNX，onnxruntime 跑，中文印刷体比 Tesseract
强一档，而体积和依赖又可控（不需要 paddlepaddle 那套 700MB 的运行时）。
这台机器是 4 vCPU 的虚拟机，实测 1200×800 的图热态 0.7 秒左右，
所以拍照后给个 loading 就够用，不必往手机上塞 WASM 模型。

懒加载 + 串行：模型只在第一次识别时载入（约 1 秒），之后常驻；
识别时几乎吃满 CPU，并发跑只会互相拖慢，还让网页请求一起卡住。
"""
from __future__ import annotations

import io
import threading
import time
from dataclasses import dataclass

from PIL import Image, ImageOps

# 一次只让一个识别在跑。家庭场景不会撞，但防的是「连点几下」。
_lock = threading.Semaphore(1)

_engine = None
_error = ""
_tried = False
_guard = threading.Lock()

# 只有「本次请求刚好把模型加载起来」才非 0。首次要一秒多，之后几十毫秒，
# 两个数混在一起报会让人以为每次都很慢，所以单独上报，由前端注明「首次」。
_pending_load_ms = 0


@dataclass
class OcrResult:
    engine: str
    texts: list[str]
    ms: int
    load_ms: int = 0


def _take_load_ms() -> int:
    global _pending_load_ms
    val = _pending_load_ms
    _pending_load_ms = 0
    return val


class EngineUnavailable(RuntimeError):
    """引擎没装或加载失败，路由层转成 400 并带上原因。"""


def _get_engine():
    global _engine, _error, _tried, _pending_load_ms
    with _guard:
        if _tried:
            if _engine is None:
                raise EngineUnavailable(_error)
            return _engine

        _tried = True
        t0 = time.perf_counter()
        try:
            # rapidocr 自带 small 模型（PP-OCRv6 det/rec），首次调用不需要联网下载
            from rapidocr import RapidOCR

            _engine = RapidOCR()
            _pending_load_ms = int((time.perf_counter() - t0) * 1000)
            print("[ocr] RapidOCR 已加载", flush=True)
        except Exception as exc:  # noqa: BLE001 - 装没装、版本对不对，都归到这里
            _error = f"RapidOCR 不可用：{exc}"
            raise EngineUnavailable(_error) from exc
        return _engine


def _texts_of(out) -> list[str]:
    """rapidocr 各版本返回结构不同，能取到文字就行。"""
    for attr in ("txts", "texts"):
        val = getattr(out, attr, None)
        if val is not None:
            return [str(t) for t in val if str(t).strip()]
    if isinstance(out, tuple) and len(out) >= 2:
        rows = out[0] or []
        return [str(r[1]) for r in rows if len(r) > 1 and str(r[1]).strip()]
    return []


def run(data: bytes) -> OcrResult:
    """给原始字节，返回识别结果。图片解析失败抛 ValueError。"""
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as exc:  # noqa: BLE001
        raise ValueError("这个文件不是能识别的图片") from exc

    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")

    # 服务端再兜一层缩放：前端已经压到 1280，但接口是公开的，
    # 别让谁传张 8000px 的图来把 4 个核占满十几秒。
    w, h = img.size
    if max(w, h) > 2000:
        s = 2000 / max(w, h)
        img = img.resize((int(w * s), int(h * s)), Image.LANCZOS)

    engine = _get_engine()

    import numpy as np

    # rapidocr 内部按 OpenCV 的习惯吃 BGR，颜色顺序错了不影响灰度化，但保持一致更省心
    arr = np.asarray(img)[:, :, ::-1] if img.mode == "RGB" else np.asarray(img)

    t0 = time.perf_counter()
    with _lock:
        out = engine(arr)
    ms = int((time.perf_counter() - t0) * 1000)

    return OcrResult("rapidocr", _texts_of(out), ms, _take_load_ms())
