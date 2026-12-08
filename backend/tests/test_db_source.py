"""DBの読み取り処理を、偽の接続で確かめる（本物のDBにはつながない）。"""
from decimal import Decimal

from app import db_source
from app.catalog import Catalog


class FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def fetchall(self):
        return self._rows


class FakeConn:
    """SQLの中身を見て、README記載の列どおりの行を返す"""

    def __init__(self):
        self.sqls: list[str] = []

    def execute(self, sql, params=None):
        self.sqls.append(sql)
        if "FROM industry_axes" in sql:
            return FakeResult([("game", "ゲーム", Decimal("4.14"), Decimal("2.44"), 37, 36),
                               ("it_sier", "SIer・受託開発", Decimal("3.64"), Decimal("3.64"), 183, 180)])
        if "FROM sub_industries" in sql:
            return FakeResult([("game", "ゲームを作る会社", "ゲーム業界の解説です。")])
        if "FROM companies" in sql:
            return FakeResult([("game", 37), ("it_sier", 183)])
        if "FROM sub_industry_metrics" in sql:
            assert "kind = 'raw'" in sql
            return FakeResult([("game", "equity_ratio", Decimal("72.1"), Decimal("55.0"), Decimal("80.2"), 37),
                               ("game", "revenue", Decimal("30000000000"), None, None, 37)])
        if "FROM industry_trend" in sql:
            return FakeResult([("game", "revenue", 2022, Decimal("1.0"), None, None, 30),
                               ("game", "revenue", 2024, None, None, None, 30)])  # 2023は無い／2024は値なし
        raise AssertionError(sql)


def test_fetch_dataset_shapes_rows():
    ds = db_source.fetch_dataset(FakeConn())
    game = next(i for i in ds["industries"] if i["id"] == "game")
    assert game["stability"] == 4.14 and isinstance(game["growth"], float)
    assert game["summary"] == "ゲーム業界の解説です。" and game["companyCount"] == 37
    assert [m["key"] for m in game["metrics"]] == ["revenue", "equity_ratio"]  # 表示順に並ぶ
    assert game["metrics"][1]["p25"] == 55.0 and game["metrics"][1]["n"] == 37
    # 欠けた年度は0で埋めない：存在する年度だけ、値が無ければ None
    assert [(p["fy"], p["median"]) for p in game["trend"]["revenue"]] == [(2022, 1.0), (2024, None)]


def test_catalog_prefers_db_then_falls_back(tmp_path):
    db = Catalog(loader=lambda: db_source.fetch_dataset(FakeConn()) | {"mode": "db"})
    assert db.mode() == "db" and db.get("game")["stability"] == 4.14
    assert db.get("game")["fit"]  # 人が書いた紹介文が重なる

    import shutil
    from app import config
    for f in ("meta.json", "industries.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    down = Catalog(data_dir=tmp_path, loader=lambda: None)  # DBにも控えにもつながらない
    assert down.mode() == "provisional"
    assert len(down.industries()) == 6


def test_catalog_uses_snapshot_when_db_is_down(tmp_path):
    import json
    import shutil
    from app import config
    for f in ("meta.json", "industries.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    snap = db_source.fetch_dataset(FakeConn())
    (tmp_path / "db_snapshot.json").write_text(json.dumps({"fetchedAt": snap["fetchedAt"], "industries": snap["industries"]}), encoding="utf-8")
    c = Catalog(data_dir=tmp_path, loader=lambda: None)
    assert c.mode() == "snapshot" and len(c.industries()) == 2


def test_no_database_url_means_no_connection(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("APP_DATABASE_URL", raising=False)
    assert db_source.load_from_db() is None


def test_snapshot_labels_are_tidied_and_salary_hidden(tmp_path):
    import json
    import shutil
    from app import config
    for f in ("meta.json", "industries.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    raw = lambda k: {"key": k, "label": k, "unit": "raw", "median": 1.0, "p25": 0.5, "p75": 2.0, "n": 10}
    ind = {"id": "game", "name": "ゲーム", "companyCount": 37, "definition": None, "summary": "s", "stability": 4.0, "growth": 2.4,
           "stabilityN": 37, "growthN": 37, "metrics": [raw("avg_salary"), raw("cagr"), raw("revenue")], "trend": {}}
    (tmp_path / "db_snapshot.json").write_text(json.dumps({"fetchedAt": "x", "industries": [ind]}), encoding="utf-8")
    m = Catalog(data_dir=tmp_path, loader=lambda: None).get("game")["metrics"]
    assert [x["key"] for x in m] == ["revenue", "cagr"]  # 平均年収は出さない
    assert m[1]["label"] == "売上の年平均成長率" and m[1]["unit"] == "pct"
