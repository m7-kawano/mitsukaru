"""
診断スコアと、業界との相性スコア。

相性スコア（0〜100）＝ 価値観の近さ
  6軸ごとに「あなたの希望」と「業界の特徴」の差を見る。
  希望より業界が足りない分（不足）はそのまま減点、希望より強すぎる分（過剰）は半分だけ減点。
  あなたが高く付けた軸ほど重く数える。
※ 年収・利益率は業界内のばらつきが大きいため、相性スコアには使わない（参考情報として別に表示）。
"""

from statistics import pstdev
from typing import Any

from .catalog import Catalog, Industry
from .schemas import AXIS_KEYS

# ---------------------------------------------------------------- 診断
def calc_axes(answers: list[int | None], catalog: Catalog) -> dict[str, int]:
    """8問の回答（1〜5、未回答は3として扱う）から6軸のスコア（0〜100）を計算する。
    重みが負の項目は逆向き（例：「安定」を強く望むほど「挑戦」は少し下がる）として扱う。"""
    sums = {k: 0.0 for k in AXIS_KEYS}
    wsums = {k: 0.0 for k in AXIS_KEYS}
    for q, a in zip(catalog.meta["questions"], answers):
        x = ((a if a is not None else 3) - 1) / 4  # 0..1
        for axis, w in q["weights"].items():
            if w >= 0:
                sums[axis] += w * x
                wsums[axis] += w
            else:
                sums[axis] += -w * (1 - x)
                wsums[axis] += -w
    return {k: round(100 * sums[k] / wsums[k]) for k in AXIS_KEYS}


def clarity(answers: list[int | None]) -> dict[str, str]:
    """回答の差が小さいと傾向ははっきり出ない。結果を過信させないための目安。"""
    vals = [a for a in answers if a is not None]
    if len(vals) >= 4 and pstdev(vals) < 0.6:
        return {
            "level": "low",
            "message": "回答の差が小さいため、傾向ははっきり出ていません。気になる軸は「少し違う」から自分で調整できます。",
        }
    return {"level": "clear", "message": ""}


# ---------------------------------------------------------------- 相性
def match(ind: Industry, axes: dict[str, int], catalog: Catalog) -> dict[str, Any]:
    t = ind["traits"]
    rows = []
    for k in AXIS_KEYS:
        w = 0.4 + 0.6 * axes[k] / 100
        short = max(0, axes[k] - t[k])
        excess = max(0, t[k] - axes[k])
        fit = 1 - (short + 0.5 * excess) / 100
        rows.append({"axis": k, "label": catalog.axis_label(k), "you": axes[k], "industry": t[k], "weight": w, "fit": fit, "short": short})
    score = sum(r["weight"] * r["fit"] for r in rows) / sum(r["weight"] for r in rows)

    strengths = sorted([r for r in rows if r["you"] >= 55 and r["industry"] >= 55 and r["short"] < 20],
                       key=lambda r: r["weight"] * min(r["you"], r["industry"]), reverse=True)[:2]
    gaps = sorted([r for r in rows if r["short"] >= 20], key=lambda r: r["short"], reverse=True)[:2]
    best = best_match_axis(ind, axes)
    return {
        "score": round(score * 100),
        "reason": f"{ind['reasons'][best]}が、あなたの{catalog.axis_label(best)}と合いそうです",
        "bestAxis": best,
        "axes": [{k: r[k] for k in ("axis", "label", "you", "industry")} for r in rows],
        "strengths": [r["axis"] for r in strengths],
        "gaps": [r["axis"] for r in gaps],
    }


def best_match_axis(ind: Industry, axes: dict[str, int]) -> str:
    """あなたと業界の両方が高い軸（業界の説明フレーズがある軸の中から）"""
    return max(ind["reasons"].keys(), key=lambda k: axes[k] * ind["traits"][k])


def rank(industries: list[Industry], axes: dict[str, int], catalog: Catalog) -> list[dict[str, Any]]:
    out = [{"industry": i, "match": match(i, axes, catalog)} for i in industries]
    return sorted(out, key=lambda r: r["match"]["score"], reverse=True)
