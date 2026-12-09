import math

from app.catalog import Catalog
from app.scoring import MAX_DISTANCE, affinity, calc_axes, clarity, distance, match, rank

from .conftest import CHALLENGE, LOW, MIDDLE, STABLE


def fake(**scores: tuple[float, float]) -> list[dict]:
    return [{"id": k, "name": k, "stability": s, "growth": g, "stabilityN": 10, "growthN": 10} for k, (s, g) in scores.items()]


def test_axes_average_per_axis_with_reverse_items():
    assert calc_axes(STABLE) == {"stability": 5, "growth": 2}
    assert calc_axes(CHALLENGE) == {"stability": 2, "growth": 5}
    assert calc_axes(MIDDLE) == {"stability": 3, "growth": 3}
    assert calc_axes(LOW) == {"stability": 1, "growth": 1}
    # 逆向きの質問は 6 - 回答 で数える：安定4問が 5,5,5,5 → 5、うち逆向きだけ 5 と答えると (5+5+5+1)/4=4
    assert calc_axes([5, 3, 5, 3, 5, 3, 5, 3])["stability"] == 4
    # 未回答は数えず、全部未回答の軸は3
    assert calc_axes([None] * 8) == {"stability": 3, "growth": 3}
    assert calc_axes([5, None, 5, None, 5, None, 1, None]) == {"stability": 5, "growth": 3}


def test_affinity_uses_fixed_denominator():
    assert MAX_DISTANCE == 3.5
    assert affinity(0) == 100
    assert affinity(MAX_DISTANCE) == 0
    assert affinity(MAX_DISTANCE * 2) == 0  # 0%未満にはしない
    # 安定5・成長2 でゲーム（4.14, 2.44付近）は72%（分母5.657のときは83%）
    assert affinity(distance({"stability": 4.14, "growth": 2.44}, {"stability": 5, "growth": 2})) == 72


def test_distance_not_weighted_sum(cat: Catalog):
    # 全部5と答えた人に、スコアの高い業界ばかりが並ぶ加算方式にはなっていない（近さで決まる）
    inds = fake(a=(4.5, 4.5), b=(2.5, 2.5))
    assert rank(inds, {"stability": 1, "growth": 1}, cat)["rows"][0]["industry"]["id"] == "b"


def test_tie_when_distances_are_close(cat: Catalog):
    # README：安定2・成長5 でITコンサル（距離1.41）と通信（1.43）は0.02差 → 同着
    inds = fake(consulting=(3.32, 4.47), infra=(2.97, 3.97), game=(4.14, 2.44))
    r = rank(inds, {"stability": 2, "growth": 5}, cat)
    top = r["rows"][:2]
    assert {x["industry"]["id"] for x in top} >= {"consulting"}
    assert r["rows"][0]["rank"] == 1 and all(x["rank"] >= 1 for x in r["rows"])
    near = fake(x=(3.0, 3.0), y=(3.0, 3.03), z=(5.0, 5.0))
    rr = rank(near, {"stability": 3, "growth": 3}, cat)["rows"]
    assert [(x["rank"], x["tie"]) for x in rr] == [(1, True), (1, True), (3, False)]


def test_no_match_when_everything_is_far(cat: Catalog):
    inds = fake(a=(4.14, 2.44), b=(2.97, 3.97), c=(3.32, 4.47))
    assert rank(inds, {"stability": 1, "growth": 1}, cat)["noMatch"] is True  # 最高でも40%未満
    assert rank(inds, {"stability": 4, "growth": 3}, cat)["noMatch"] is False


def test_low_contrast_in_the_middle(cat: Catalog):
    inds = fake(a=(3.73, 3.44), b=(3.64, 3.64), c=(3.32, 4.47))
    assert rank(inds, {"stability": 3, "growth": 3}, cat)["lowContrast"] is True


def test_clarity():
    assert clarity(MIDDLE)["level"] == "low"
    assert clarity(STABLE)["level"] == "clear"


def test_match_reason_and_axes(cat: Catalog):
    ind = cat.get("game")
    m = match(ind, {"stability": 5, "growth": 2}, cat)
    assert 0 <= m["score"] <= 100 and [a["axis"] for a in m["axes"]] == ["stability", "growth"]
    assert m["reason"]


def test_ranking_changes_with_answers(cat: Catalog):
    def top(a):
        return rank(cat.industries(), {"stability": a[0], "growth": a[1]}, cat)["rows"][0]["industry"]["id"]
    assert top(STABLE) != top(CHALLENGE)
    assert top(LOW) is not None


def test_industry_data_is_complete(cat: Catalog):
    inds = cat.industries()
    assert sorted(i["id"] for i in inds) == sorted(["it_consulting", "it_web_saas", "it_infra", "it_sier", "entertainment", "game"])
    for i in inds:
        assert 1 <= i["stability"] <= 5 and 1 <= i["growth"] <= 5
        assert i["feature"] and i["fit"] and i["caution"]
    assert cat.mode() == "provisional"
