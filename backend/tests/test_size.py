import json

from app import config
from app.size import band_of, share_of_band, size_info, BANDS

from .conftest import HEADERS, diagnose


def _ind(p25, med, p75):
    mk = lambda key, a, b, c: {"key": key, "median": b, "p25": a, "p75": c, "n": 10}
    return {"metrics": [mk("employee_count", p25, med, p75), mk("revenue", 1e9, 5e9, 2e10)]}


def test_band_boundaries():
    assert band_of(299)["key"] == "small" and band_of(300)["key"] == "mid"
    assert band_of(999)["key"] == "mid" and band_of(1000)["key"] == "large"


def test_share_bounds_from_quartiles():
    m = {"p25": 208, "median": 689, "p75": 1514}  # エンタメ（スナップショットの値）
    small, mid, large = BANDS
    assert share_of_band(m, small) == (25, 50)  # 300人は25%点208と中央値689のあいだ → 小規模は25〜50%
    assert share_of_band(m, large) == (25, 50)  # 1,000人以上：中央値より上、75%点より下に1,000がある
    assert share_of_band(m, mid) == (0, 50)


def test_size_info_and_fit_wording():
    info = size_info(_ind(100, 185, 374))  # 自社Web・SaaSのような小さめの業界
    assert info["band"] == "small" and info["bandLabel"] == "小規模"
    by = {b["key"]: b for b in info["bands"]}
    assert (by["small"]["level"], by["small"]["share"]) == ("many", "半数以上")
    assert by["large"]["level"] == "few" and by["large"]["share"] == "4社に1社以下"


def test_no_employee_metric_returns_none():
    assert size_info({"metrics": []}) is None
    assert size_info({"metrics": [{"key": "employee_count", "median": None, "p25": None, "p75": None, "n": 0}]}) is None


def test_size_pref_saved_and_validated(client):
    diagnose(client)
    assert client.get("/api/me").json()["state"]["sizePref"] is None
    r = client.patch("/api/me", json={"sizePref": "large"}, headers=HEADERS)
    assert r.status_code == 200 and r.json()["state"]["sizePref"] == "large"
    assert client.patch("/api/me", json={"sizePref": "huge"}, headers=HEADERS).status_code == 422
    assert client.patch("/api/me", json={"sizePref": None}, headers=HEADERS).json()["state"]["sizePref"] is None


def test_api_size_is_null_without_data_and_present_with_snapshot(client, tmp_path):
    diagnose(client)
    assert all(i["size"] is None for i in client.get("/api/industries").json()["items"])  # 概算値には従業員数が無い
    from fastapi.testclient import TestClient
    from app.catalog import Catalog
    from app.main import create_app
    from app.store import Store
    import shutil
    for f in ("meta.json", "industries.json", "db_snapshot.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    with TestClient(create_app(store=Store(tmp_path / "s.db"), cat=Catalog(data_dir=tmp_path, use_db=False))) as c:
        diagnose(c)
        items = c.get("/api/industries").json()["items"]
        assert all(i["size"] and len(i["size"]["bands"]) == 3 for i in items)
        d = c.get("/api/industries/it_web_saas").json()
        assert d["size"]["bandLabel"] == "小規模" and d["size"]["employees"]["median"] == 185
