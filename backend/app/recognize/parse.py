"""把 OCR 出来的文字行，解析成能填进表单的字段。

OCR 只回答「图上有哪些字」，不回答「这是什么」。中间隔着的这一步靠规则：
药盒有强制的印刷标签（通用名称、规格、有效期至、国药准字），
所以按标签找 + 按版式猜，比让模型自由发挥可靠。

原则：**解析不出来就留空**。药名填错比空着危险，让人手填是更安全的默认。
"""
from __future__ import annotations

import re
from datetime import date, timedelta

# --------------------------------------------------------------------------
# 文本归一
# --------------------------------------------------------------------------

_FULL2HALF = str.maketrans(
    "０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ"
    "ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ：（）【】",
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz:()[]",
)


def norm(text: str) -> str:
    """全角转半角、收掉 OCR 常见的奇怪空格。"""
    t = text.translate(_FULL2HALF)
    t = t.replace("\u3000", " ").replace("，", ",").replace("。", ".")
    t = re.sub(r"[ \t]+", " ", t)
    return t.strip()


# --------------------------------------------------------------------------
# 剂型
# --------------------------------------------------------------------------

# 名称往往以剂型结尾，这是判断「这是药」最省事的信号。
# 长的放前面，否则「缓释片」会被「片」先匹配掉一半。
FORM_RULES: list[tuple[str, str]] = [
    ("缓释胶囊", "胶囊"), ("肠溶胶囊", "胶囊"), ("软胶囊", "胶囊"), ("胶囊", "胶囊"),
    ("缓释片", "片剂"), ("肠溶片", "片剂"), ("分散片", "片剂"), ("咀嚼片", "片剂"),
    ("泡腾片", "片剂"), ("薄膜衣片", "片剂"), ("含片", "片剂"), ("片", "片剂"),
    ("颗粒", "颗粒"), ("口服液", "口服液"), ("口服溶液", "口服液"), ("糖浆", "糖浆"),
    ("混悬液", "混悬液"), ("滴剂", "滴剂"), ("软膏", "软膏"), ("乳膏", "乳膏"),
    ("凝胶", "凝胶"), ("喷雾剂", "喷雾剂"), ("气雾剂", "气雾剂"),
    ("滴眼液", "滴眼液"), ("滴耳液", "滴耳液"), ("滴鼻液", "滴鼻液"),
    ("注射液", "注射液"), ("栓", "栓剂"), ("丸", "丸剂"), ("散", "散剂"),
    ("贴剂", "贴剂"), ("贴", "贴剂"), ("洗剂", "洗剂"), ("酊", "酊剂"),
]

# 这些行一定不是名称，先排除，能少掉一大半误判
NAME_BLOCKLIST = (
    "规格", "有效期", "生产日期", "生产批号", "批准文号", "贮藏", "储存", "用法",
    "用量", "注意", "禁忌", "适应症", "功能主治", "成份", "成分", "性状", "包装",
    "说明书", "请仔细", "不良反应", "药物相互", "孕妇", "儿童", "国药准字",
    "执行标准", "生产企业", "地址", "电话", "网址", "条形码", "追溯",
)

# 判定「这是药」只看强信号。「有效期」「成份」「贮藏」这类食品和日用品也会印，
# 拿它们当依据会把充电器认成药——这类误判会直接污染分类，比漏判更麻烦。
MEDICINE_HINTS = (
    "国药准字", "OTC", "适应症", "功能主治", "用法用量", "不良反应", "禁忌",
    "药品名称", "通用名称", "批准文号",
)


def dosage_form(name: str) -> str:
    for suffix, form in FORM_RULES:
        if name.endswith(suffix):
            return form
    # 名称里带剂型也算，比如「布洛芬缓释胶囊(缓释胶囊)」
    for suffix, form in FORM_RULES:
        if suffix in name:
            return form
    return ""


# --------------------------------------------------------------------------
# 日期
# --------------------------------------------------------------------------

# OCR 会把 2027.08 认成 2027,08 / 2027。08 / 2027-08-31 等等，都收一下
_DATE = r"(\d{4})\s*[年./\-,，]\s*(\d{1,2})(?:\s*[月./\-,，]\s*(\d{1,2}))?"

EXPIRY_LABELS = ("有效期至", "有效期止", "失效期", "到期", "效期至")
PRODUCE_LABELS = ("生产日期", "生产日 期", "制造日期", "分装日期")


def _search_date(text: str, labels: tuple[str, ...]) -> str:
    """在标签后面找日期，返回 ISO 日期。找不到返回空串。"""
    for label in labels:
        # 标签和日期之间可能夹着冒号或空格
        m = re.search(label + r"\s*[:：]?\s*" + _DATE, text)
        if not m:
            continue
        year, month, day = int(m.group(1)), int(m.group(2)), m.group(3)
        if not (1900 <= year <= 2100 and 1 <= month <= 12):
            continue
        if day is None:
            return f"{year:04d}-{month:02d}-01"
        d = int(day)
        if not (1 <= d <= 31):
            return f"{year:04d}-{month:02d}-01"
        return f"{year:04d}-{month:02d}-{d:02d}"
    return ""


def _shelf_life_months(text: str) -> int:
    """「有效期 24 个月」「保质期 6 个月」写的是时长不是日期。"""
    m = re.search(r"(?:有效期|保质期)\s*[:：]?\s*(\d{1,3})\s*个?月", text)
    if m:
        n = int(m.group(1))
        if 1 <= n <= 120:
            return n
    return 0


def _add_months(d: date, months: int) -> date:
    """按月加，月末溢出时退到当月最后一天（2/31 这种不存在）。"""
    y, m = divmod(d.month - 1 + months, 12)
    y, m = d.year + y, m + 1
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m, day)
        except ValueError:
            continue
    return d


# --------------------------------------------------------------------------
# 规格 / 批准文号
# --------------------------------------------------------------------------

_STRENGTH = r"\d+(?:\.\d+)?\s*(?:mg|MG|g|G|ml|mL|ML|μg|ug|IU|万单位|单位)"
_QTY = r"\d+\s*(?:片|粒|袋|支|丸|枚|贴|毫升|盒|瓶|包|罐)"

SPEC_PATTERNS = (
    # 0.3g×20粒 / 0.3g*20粒 / 0.3g x 20 粒
    _STRENGTH + r"\s*[×xX*✕·]\s*" + _QTY,
    # 20粒×0.3g
    _QTY + r"\s*[×xX*✕·]\s*" + _STRENGTH,
    # 每片0.3g
    r"每(?:片|粒|袋|支|丸)\s*" + _STRENGTH,
    # 单写一个含量（弱信号，放在最后当兜底）
    _STRENGTH,
)

APPROVAL = re.compile(r"国药准字\s*([A-Za-z])?\s*(\d{6,8})")


def _clean_spec(s: str) -> str:
    s = re.sub(r"\s+", "", s)
    return s.replace("*", "×").replace("x", "×").replace("X", "×")


# --------------------------------------------------------------------------
# 名称
# --------------------------------------------------------------------------

_NAME_LABEL = re.compile(r"(?:通用名称|药品名称|商品名称|品名|产品名称)\s*[:：]?\s*(.{2,40})")


def _looks_like_name(line: str) -> bool:
    if not (2 <= len(line) <= 24):
        return False
    if any(bad in line for bad in NAME_BLOCKLIST):
        return False
    if not re.search(r"[\u4e00-\u9fa5]", line):
        return False  # 纯英文/纯数字多半是批号
    if re.fullmatch(r"[\d\W]+", line):
        return False
    if re.search(r"\d{6,}", line):
        return False  # 长数字串是批号/文号
    return True


def _pick_name(lines: list[str]) -> str:
    # 1) 有明确标签，直接用标签后的内容
    for line in lines:
        m = _NAME_LABEL.search(line)
        if m:
            cand = re.sub(r"[（(].*?[)）]", "", m.group(1)).strip()
            cand = re.sub(r"^(?:OTC|甲类|乙类)\s*", "", cand).strip()
            if 2 <= len(cand) <= 30:
                return cand

    # 2) 以剂型结尾、且不在黑名单里的行。真实药盒上通用名就是最大那行。
    #    字号信息 OCR 不给（除非用版面分析），所以退化用「靠前 + 够长」来排。
    cands: list[tuple[int, int, str]] = []
    for idx, line in enumerate(lines):
        if not _looks_like_name(line):
            continue
        if not dosage_form(line):
            continue
        # 去掉包装上常见的修饰前缀
        clean = re.sub(r"^(?:OTC|甲类|乙类|Rx)\s*", "", line).strip()
        cands.append((0 if idx < 6 else 1, -len(clean), clean))
    if cands:
        cands.sort()
        return cands[0][2]

    # 这一批文字里出现了剂型词，说明确实是药盒，但没有任何一行同时满足
    # 「像名称 + 以剂型结尾」——那多半是 OCR 把字认坏了。
    # 这时留空让人手填，塞一行乱码进去只会更难改。
    if any(dosage_form(line) for line in lines):
        return ""

    # 兜底：日用品没有剂型。要求空格不多——OCR 认坏的行常常是
    # 「洛 上世姑 程 六吉」这种被切碎的碎片。
    for line in lines[:8]:
        if _looks_like_name(line) and line.count(" ") <= 2:
            return line
    return ""


# --------------------------------------------------------------------------
# 入口
# --------------------------------------------------------------------------


def parse(texts: list[str]) -> dict:
    """OCR 文本行 → 表单字段。没解析出来的字段是空串，不是瞎猜的值。"""
    lines = [norm(t) for t in texts if t and norm(t)]
    joined = "\n".join(lines)

    name = _pick_name(lines)
    is_medicine = any(h in joined for h in MEDICINE_HINTS)

    # 有剂型后缀的文字几乎必然是药，这比关键词更硬
    if name and dosage_form(name):
        is_medicine = True

    expire_on = _search_date(joined, EXPIRY_LABELS)
    produced_on = _search_date(joined, PRODUCE_LABELS)

    # 「有效期 24 个月」+ 生产日期 → 自己算到期日
    if not expire_on and produced_on:
        months = _shelf_life_months(joined)
        if months:
            expire_on = _add_months(date.fromisoformat(produced_on), months).isoformat()

    spec = ""
    for pat in SPEC_PATTERNS:
        m = re.search(pat, joined)
        if m:
            spec = _clean_spec(m.group(0))
            break

    approval = ""
    m = APPROVAL.search(joined)
    if m:
        approval = "国药准字" + (m.group(1) or "") + m.group(2)

    return {
        "name": name,
        "spec": spec,
        "dosageForm": dosage_form(name) if name else "",
        "expireOn": expire_on,
        "producedOn": produced_on,
        "isMedicine": is_medicine,
        "approval": approval,
    }


__all__ = ["parse", "norm", "dosage_form"]
