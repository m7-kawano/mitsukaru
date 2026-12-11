"""
会社の規模感（従業員数・売上）。

業界ごとの従業員数・売上の分布（中央値・25%点・75%点）から、
  - 業界の規模の目安（小規模／中規模／大規模のどのあたりが中心か）
  - 規模帯ごとの会社が、その業界にどれくらいいそうか（希望との照らし合わせは画面側。希望は絞り込みにも順位にも使わない）
を出す。マッチング（安定性・成長性の距離）には混ぜず、「業界の中の会社の幅」を見せるために使う。

注意
  - 使うのは中央値と四分位だけ。会社ごとの値は持たないので、割合は「4社に1社以上」のような幅でしか言わない。
  - 資本金は規模の指標として当てにならないため使わない。
  - EDINET（上場会社）が対象。非上場の会社は入っていない。
"""

from typing import Any, Optional

# 従業員数での区切り（人）。小規模 < SMALL_MAX ≤ 中規模 < LARGE_MIN ≤ 大規模
SMALL_MAX = 300
LARGE_MIN = 1000

BANDS: list[dict[str, Any]] = [
    {"key": "small", "label": "小規模", "range": "〜299人", "from": 0, "to": SMALL_MAX},
    {"key": "mid", "label": "中規模", "range": "300〜999人", "from": SMALL_MAX, "to": LARGE_MIN},
    {"key": "large", "label": "大規模", "range": "1,000人〜", "from": LARGE_MIN, "to": None},
]


def band_of(employees: float) -> dict[str, Any]:
    return next(b for b in BANDS if b["to"] is None or employees < b["to"])


def _metric(ind: dict[str, Any], key: str) -> Optional[dict[str, Any]]:
    m = next((x for x in ind.get("metrics", []) if x["key"] == key), None)
    if m and m.get("median") is not None and m.get("p25") is not None and m.get("p75") is not None:
        return m
    return None


def _cdf_bounds(m: dict[str, Any], x: Optional[float]) -> tuple[int, int]:
    """x 人未満の会社が全体の何%か、の下限と上限（四分位から言える範囲）。x が None（上限なし）なら100%。"""
    if x is None:
        return 100, 100
    if x <= m["p25"]:
        return 0, 25
    if x <= m["median"]:
        return 25, 50
    if x <= m["p75"]:
        return 50, 75
    return 75, 100


def share_of_band(m: dict[str, Any], band: dict[str, Any]) -> tuple[int, int]:
    """その規模帯の会社が全体の何%か、の下限と上限"""
    end = _cdf_bounds(m, band["to"])  # 帯の上端より小さい会社の割合
    start = _cdf_bounds(m, band["from"]) if band["from"] else (0, 0)  # 帯の下端より小さい会社の割合
    return max(0, end[0] - start[1]), min(100, end[1] - start[0])


def _share_words(lo: int, hi: int) -> tuple[str, str]:
    """(多さ, ことば)。四分位でしか言えない範囲を、言い過ぎない表現にする"""
    if lo >= 50:
        return "many", "半数以上"
    if lo >= 25:
        return "many", "4社に1社以上"
    if hi <= 25:
        return "few", "4社に1社以下"
    if hi <= 50:
        return "few", "2社に1社以下"
    return "some", "割合ははっきりしません"


def size_info(ind: dict[str, Any]) -> Optional[dict[str, Any]]:
    """業界の規模感。従業員数が取れないとき（概算値のときなど）は None。"""
    emp = _metric(ind, "employee_count")
    if emp is None:
        return None
    rev = _metric(ind, "revenue")
    band = band_of(emp["median"])
    shares = {b["key"]: _share_words(*share_of_band(emp, b)) for b in BANDS}
    out: dict[str, Any] = {
        "employees": {k: emp[k] for k in ("p25", "median", "p75", "n")},
        "revenue": {k: rev[k] for k in ("p25", "median", "p75", "n")} if rev else None,
        "band": band["key"], "bandLabel": band["label"],
        "bands": [{"key": b["key"], "label": b["label"], "range": b["range"], "from": b["from"], "to": b["to"],
                   "level": shares[b["key"]][0], "share": shares[b["key"]][1]} for b in BANDS],
    }
    return out
