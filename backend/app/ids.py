"""短 ID 生成。

位置和物品的 id 会出现在 URL 里（/loc/L7f3a2），也会被二维码编码，
所以用 6 位小写 base32：长度短、肉眼不刺眼、碰撞概率足够低
（32^6 ≈ 10 亿，家庭几万条数据下几乎不可能撞）。
"""
import secrets

ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # 去掉 i l o 0 1，避免看错
_LEN = 6


def new_id(prefix: str = "") -> str:
    body = "".join(secrets.choice(ALPHABET) for _ in range(_LEN))
    return prefix + body


def new_loc_id() -> str:
    return new_id("L")


def new_item_id() -> str:
    return new_id("I")


def new_qr_token() -> str:
    return new_id("")


def new_session_token() -> str:
    return secrets.token_urlsafe(32)
