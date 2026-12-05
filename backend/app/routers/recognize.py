"""拍照识别。

只做「图 → 文字 → 表单草稿」，不写库。用户还要自己确认一遍才保存，
所以这里没有副作用，失败也不影响手动录入。
"""
from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from ..auth import current_user
from ..recognize import engines, parse

router = APIRouter(prefix="/api", tags=["recognize"])

MAX_RECOGNIZE_BYTES = 12 * 1024 * 1024  # 识别不必留原始大图，12MB 够了
TIMEOUT_SECONDS = 25  # 4 核 CPU 上偶尔会到 2 秒，给足余量但别让人干等


@router.post("/recognize")
async def recognize(file: UploadFile = File(...), user=Depends(current_user)):
    data = await file.read()
    if not data:
        raise HTTPException(400, "没有收到图片")
    if len(data) > MAX_RECOGNIZE_BYTES:
        raise HTTPException(413, "图片太大了，识别前先压一下")

    try:
        # OCR 是纯 CPU 活，丢线程池，别卡住其他请求（onnxruntime 会释放 GIL）
        result = await asyncio.wait_for(
            asyncio.to_thread(engines.run, data),
            timeout=TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        raise HTTPException(504, "识别超时了，可能是这台机器正忙") from None
    except engines.EngineUnavailable as exc:
        raise HTTPException(400, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    return {
        "engine": result.engine,
        "ms": result.ms,
        # 首次请求要先把模型载进内存，那段时间不该算进「识别耗时」，
        # 但也不能瞒着——前端会单独显示「首次另加 X 秒加载」
        "loadMs": result.load_ms,
        "texts": result.texts,
        "fields": parse.parse(result.texts),
    }
