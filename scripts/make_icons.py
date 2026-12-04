"""生成 App 图标（主屏 / maskable / apple-touch）。

设计：品牌色圆角方块 + 奶油色柜体剖面（三格 + 两件物品）。
用 4 倍超采样再缩小，边缘才不毛糙。

    ./backend/.venv/bin/python scripts/make_icons.py
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public"

BRAND = (176, 96, 58)      # #b0603a
CREAM = (246, 243, 237)    # #f6f3ed
SS = 4                     # 超采样倍数


def rounded(draw, box, radius, fill=None, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def draw_mark(img: Image.Image, size: int, pad_ratio: float) -> None:
    """在给定画布上画柜体标记。pad_ratio 是四周留白占边长的比例。"""
    d = ImageDraw.Draw(img)
    s = size
    pad = int(s * pad_ratio)
    w = s - pad * 2

    # 柜体外框
    stroke = max(2, int(w * 0.075))
    d.rounded_rectangle(
        (pad, pad + int(w * 0.02), s - pad, s - pad),
        radius=int(w * 0.12), outline=CREAM, width=stroke,
    )

    top = pad + int(w * 0.02)
    bottom = s - pad
    inner_l, inner_r = pad + stroke, s - pad - stroke

    # 两条横隔板，把柜子分成三格
    for i in (1, 2):
        y = top + (bottom - top) * i / 3
        d.rectangle((inner_l, y - stroke / 2, inner_r, y + stroke / 2), fill=CREAM)

    # 三格里放东西：上层空、中层一件、下层两件
    cell_h = (bottom - top) / 3
    def block(cx_ratio, cy_cell, cw_ratio, ch_ratio):
        cy = top + cell_h * cy_cell + cell_h / 2
        cw = w * cw_ratio
        ch = cell_h * ch_ratio
        x = inner_l + (inner_r - inner_l) * cx_ratio - cw / 2
        d.rounded_rectangle(
            (x, cy - ch / 2, x + cw, cy + ch / 2),
            radius=int(min(cw, ch) * 0.28), fill=CREAM,
        )

    block(0.30, 1, 0.34, 0.46)   # 中层：一格抽屉
    block(0.26, 2, 0.26, 0.44)   # 下层左
    block(0.68, 2, 0.26, 0.44)   # 下层右


def make(size: int, pad_ratio: float, radius_ratio: float):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 背景：圆角）或满铺（maskable 传 radius_ratio=0）
    if radius_ratio:
        d.rounded_rectangle((0, 0, big - 1, big - 1),
                            radius=int(big * radius_ratio), fill=BRAND)
    else:
        d.rectangle((0, 0, big - 1, big - 1), fill=BRAND)

    draw_mark(img, big, pad_ratio)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    # 普通图标：圆角 22%，内容留白 18%
    make(192, 0.18, 0.22).save(OUT / "icon-192.png")
    make(512, 0.18, 0.22).save(OUT / "icon-512.png")

    # maskable：满铺背景，内容收进中心安全区（留白 26%）
    make(512, 0.26, 0).save(OUT / "icon-maskable-512.png")

    # apple-touch-icon：iOS 自己加圆角，所以满铺、不透明
    make(180, 0.18, 0).convert("RGB").save(OUT / "apple-touch-icon.png")

    # 浏览器标签页图标
    make(64, 0.18, 0.22).save(OUT / "favicon.png")

    # 浏览器默认还会去要 /favicon.ico，没有的话 SPA 回落会返回 HTML，
    # 控制台就多一条解码失败的报错。顺手给一个。
    ico = make(64, 0.18, 0.22)
    ico.save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

    for p in sorted(OUT.iterdir()):
        print(f"{p.name}  {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
