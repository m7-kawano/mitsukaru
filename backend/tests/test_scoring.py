from app.catalog import catalog
from app.scoring import calc_axes, clarity, match, rank

from .conftest import CHALLENGE, STABLE


def test_axes_range_and_direction():
    hi = calc_axes([5] * 8, catalog)
    lo = calc_axes([1] * 8, catalog)
    assert all(0 <= v <= 100 for v in hi.values())
    assert all(hi[k] >= lo[k] for k in ("expertise", "teamwork", "results", "freedom"))
    stable = calc_axes(STABLE, catalog)
    challenge = calc_axes(CHALLENGE, catalog)
    assert stable["stability"] > challenge["stability"]
    assert challenge["challenge"] > stable["challenge"]


def test_reverse_keyed_weight():
    # 「安定」を強く望むほど「挑戦」は少し下がる（逆向きの重み）
    a = calc_axes([5, 3, 3, 3, 3, 3, 3, 3], catalog)
    b = calc_axes([1, 3, 3, 3, 3, 3, 3, 3], catalog)
    assert a["challenge"] < b["challenge"]


def test_clarity():
    assert clarity([3, 3, 3, 3, 3, 3, 3, 4])["level"] == "low"
    assert clarity(STABLE)["level"] == "clear"


def test_match_and_ranking_changes_with_answers():
    m = match(catalog.get("sier"), calc_axes(STABLE, catalog), catalog)
    assert 0 <= m["score"] <= 100 and len(m["axes"]) == 6
    assert m["reason"].endswith("と合いそうです")

    def top(answers):
        return rank(catalog.industries(), calc_axes(answers, catalog), catalog)[0]["industry"]["id"]
    assert top(STABLE) != top(CHALLENGE)


def test_industry_data_is_complete():
    inds = catalog.industries()
    assert [i["id"] for i in inds] == ["it-consulting", "web-saas", "telecom-infra", "sier", "entertainment", "game"]
    for i in inds:
        assert set(i["traits"]) == {a["key"] for a in catalog.meta["axes"]}
        assert set(i["reasons"]) <= set(i["traits"])
        assert i["feature"] and i["fit"] and i["caution"]
