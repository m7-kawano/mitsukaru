"""
診断と、業界との相性。

マッチングに使う軸は2つだけ：安定性・成長性（DBの industry_axes と同じ尺度 1.0〜5.0）。
  診断は軸ごとに4問（うち1問は逆向き）。軸ごとに平均して1〜5にする。
  - ユーザーの回答（1〜5）と業界のスコアの「距離」（ユークリッド距離）が近いほど相性が高い。
  - 重み付け加算にはしない（「安定志向が低い＝不安定な業界が合う」ではないため）。
  - 待遇（年収）は軸にしない（業界間の差が業界内のばらつきより小さく、順位に効かないため）。

相性% = max(0, round(100 * (1 - 距離 / 3.5)))   ※3.5 = 固定の分母（6業界のスコアが収まる範囲に合わせた目安）。
        以前は 1〜5の2軸で取り得る最大距離 sqrt(32)=5.657 を分母にしていたが、6業界のスコアが近い範囲に集まるため
        相性%が72〜91%に固まり差が見えなかった。分母を3.5にして差を広げた（距離の順位は変わらない）。
        6業界の中での相対値にはしない（必ず1位が100%になり、実際より強く見えてしまうため）。

画面側で扱う3つの場合（README「UI側で3つ対処が必要」）
  1. 同着      … 距離の差が TIE_EPS 以下の業界は順位を断言せず同着にする
  2. 差が小さい … 真ん中（3・3）に答えた人は6業界が近い相性%になる。順位より軸の差を見るよう促す
  3. 近い業界なし … 1位でも相性%が NO_MATCH_BELOW 未満なら「志向に近い業界が見つかりませんでした」
"""

import json
import math
from functools import lru_cache
from typing import Any

from . import config
from .catalog import Catalog, Industry
from .schemas import AXIS_KEYS

MAX_DISTANCE = 3.5  # 相性%の固定の分母。以前は sqrt(32)=5.657（差が見えにくかった）
TIE_EPS = 0.05  # 距離の差がこれ以下なら同着（「2・5」でITコンサル1.41と通信1.43は0.02差）
NO_MATCH_BELOW = 19  # 1位の相性%がこれ未満なら「近い業界なし」（距離2.83以上＝分母5.657のときの50%と同じ。「1・1」は最高でも2%）
LOW_CONTRAST_SPREAD = 24  # 1位と最下位の相性%の差がこれ以下なら「差が小さい」（分母5.657のときの15%を換算。「3・3」は1位76%・差19）


# 質問ごとの軸と向き（data/meta.json の questions と同じ並び）。逆向きの質問は 6 - 回答 に直して数える
@lru_cache(maxsize=1)
def _questions() -> list[dict[str, Any]]:
    return json.loads((config.DATA_DIR / "meta.json").read_text(encoding="utf-8"))["questions"]


def calc_axes(answers: list[int | None], questions: list[dict[str, Any]] | None = None) -> dict[str, int]:
    """質問の回答（1〜5、未回答は数えない）を軸ごとに平均して、1〜5の整数（四捨五入）にする。全部未回答の軸は3。"""
    qs = questions if questions is not None else _questions()
    out: dict[str, int] = {}
    for k in AXIS_KEYS:
        vals = [(6 - a if q.get("reverse") else a) for q, a in zip(qs, answers) if q["axis"] == k and a is not None]
        out[k] = int(math.floor(sum(vals) / len(vals) + 0.5)) if vals else 3
    return out


def distance(ind: Industry, axes: dict[str, int]) -> float:
    return math.sqrt(sum((ind[k] - axes[k]) ** 2 for k in AXIS_KEYS))


def affinity(dist: float) -> int:
    return max(0, round(100 * (1 - dist / MAX_DISTANCE)))


def clarity(answers: list[int | None]) -> dict[str, str]:
    """真ん中ばかり答えると、業界の差が出にくい。結果を過信させないための目安。"""
    axes = calc_axes(answers)
    if any(a is not None for a in answers) and all(v == 3 for v in axes.values()):
        return {"level": "low", "message": "安定性も成長性も「どちらともいえない」寄りなので、業界ごとの差が出にくくなります。気になる方を少し動かして見比べてみてください。"}
    return {"level": "clear", "message": ""}


def gap_text(ind: Industry, axes: dict[str, int], catalog: Catalog) -> list[dict[str, Any]]:
    """軸ごとの「あなたの希望」と「業界のスコア」。どれだけ離れているかを見せる。"""
    return [{
        "axis": k, "label": catalog.axis_label(k), "you": axes[k], "industry": round(ind[k], 2),
        "diff": round(ind[k] - axes[k], 2), "n": ind.get(f"{k}N"),
    } for k in AXIS_KEYS]


def match(ind: Industry, axes: dict[str, int], catalog: Catalog) -> dict[str, Any]:
    d = distance(ind, axes)
    rows = gap_text(ind, axes, catalog)
    close = [r["label"] for r in rows if abs(r["diff"]) <= 0.5]
    far = sorted([r for r in rows if abs(r["diff"]) > 0.5], key=lambda r: -abs(r["diff"]))
    if far:
        r = far[0]
        reason = f"{r['label']}が、あなたの希望より{'高め' if r['diff'] > 0 else '低め'}（希望{r['you']}／業界{r['industry']}）"
        if close:
            reason = f"{'・'.join(close)}はあなたの希望に近く、" + reason
    else:
        reason = "安定性・成長性のどちらも、あなたの希望に近い業界です"
    return {"score": affinity(d), "distance": round(d, 3), "reason": reason, "axes": rows}


def rank(industries: list[Industry], axes: dict[str, int], catalog: Catalog) -> dict[str, Any]:
    """近い順に並べ、同着と「近い業界なし」「差が小さい」を判定する。"""
    out = sorted(({"industry": i, "match": match(i, axes, catalog)} for i in industries), key=lambda r: r["match"]["distance"])
    start = 0
    for idx, r in enumerate(out):
        if idx > 0 and r["match"]["distance"] - out[start]["match"]["distance"] > TIE_EPS:
            start = idx
        r["rank"] = start + 1
    for r in out:
        r["tie"] = sum(1 for x in out if x["rank"] == r["rank"]) > 1
    scores = [r["match"]["score"] for r in out]
    return {
        "rows": out,
        "noMatch": bool(out) and scores[0] < NO_MATCH_BELOW,
        "lowContrast": len(out) > 1 and scores[0] - scores[-1] <= LOW_CONTRAST_SPREAD,
    }
