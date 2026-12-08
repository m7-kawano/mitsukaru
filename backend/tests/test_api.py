import sqlite3

from fastapi.testclient import TestClient

from app import config

from .conftest import CHALLENGE, HEADERS, LOW, MIDDLE, STABLE, diagnose


def test_new_user_has_no_data(client: TestClient):
    assert client.get("/api/me").json() == {"exists": False}
    assert client.get("/api/industries").status_code == 401


def test_write_requires_client_header(client: TestClient):
    assert client.put("/api/me/diagnosis", json={"answers": [3] * 8}).status_code == 403


def test_session_cookie_is_anonymous_and_hashed(client: TestClient, store):
    r = client.put("/api/me/diagnosis", json={"answers": [3] * 8}, headers=HEADERS)
    assert "HttpOnly" in r.headers["set-cookie"]
    token = client.cookies.get(config.COOKIE_NAME)
    with sqlite3.connect(store.path) as db:
        ids = [row[0] for row in db.execute("SELECT id FROM users")]
    assert token not in ids and len(ids) == 1


def test_data_survives_reload(client: TestClient):
    diagnose(client)
    other = TestClient(client.app, cookies={config.COOKIE_NAME: client.cookies.get(config.COOKIE_NAME)})
    assert other.get("/api/me").json()["state"]["diagnosed"] is True


def test_meta_has_eight_questions_and_source(client: TestClient):
    m = client.get("/api/meta").json()
    qs = m["questions"]
    assert len(qs) == 8 and sum(q["axis"] == "stability" for q in qs) == 4 and any(q["reverse"] for q in qs)
    assert [a["key"] for a in m["axes"]] == ["stability", "growth"]
    assert m["source"] == "出典: 金融庁 EDINET"


def test_six_industries_ranked(client: TestClient):
    diagnose(client)
    r = client.get("/api/industries").json()
    items = r["items"]
    assert len(items) == 6 and r["source"] == "出典: 金融庁 EDINET" and r["dataMode"] == "provisional"
    scores = [i["score"] for i in items]
    assert scores == sorted(scores, reverse=True)
    assert all(1 <= i["stability"] <= 5 and i["rank"] >= 1 for i in items)


def test_ranking_follows_values(client: TestClient):
    diagnose(client, STABLE)
    stable_top = client.get("/api/industries").json()["items"][0]["id"]
    diagnose(client, CHALLENGE)
    challenge_top = client.get("/api/industries").json()["items"][0]["id"]
    assert stable_top != challenge_top


def test_no_match_flag_for_extreme_answers(client: TestClient):
    diagnose(client, LOW)
    r = client.get("/api/industries").json()
    assert r["noMatch"] is True
    diagnose(client, MIDDLE)
    r = client.get("/api/industries").json()
    assert r["noMatch"] is False and r["lowContrast"] is True


def test_detail_has_scores_metrics_and_source(client: TestClient):
    diagnose(client)
    d = client.get("/api/industries/it_consulting").json()
    assert d["stability"] and d["growth"] and d["summary"] and d["source"] == "出典: 金融庁 EDINET"
    assert d["metrics"] == [] and d["trend"] == {}  # 概算値モードでは「準備中」
    assert d["match"]["axes"] and "referenceNote" in d
    assert client.get("/api/industries/nope").status_code == 404


def test_legacy_six_axis_state_is_reset(client: TestClient, store):
    """6軸・8問の頃に保存されたデータでも落ちず、診断のやり直しになる"""
    import json
    import sqlite3
    token, uid = store.create_user(__import__("app.schemas", fromlist=["UserState"]).UserState())
    legacy = {"answers": [3] * 8, "adjusted": {"stability": 50, "challenge": 50, "expertise": 50, "teamwork": 50, "results": 50, "freedom": 50},
              "feedback": "adjust", "diagnosed": True, "skipped": False, "home": []}
    with sqlite3.connect(store.path) as db:
        db.execute("UPDATE users SET state = ? WHERE id = ?", (json.dumps(legacy), uid))
    client.cookies.set(config.COOKIE_NAME, token)
    me = client.get("/api/me").json()
    assert me["state"]["diagnosed"] is False and me["state"]["answers"] == [None] * 8


def test_industries_require_diagnosis(client: TestClient):
    client.patch("/api/me", json={}, headers=HEADERS)
    assert client.get("/api/industries").status_code == 401


def test_adjusted_axes_change_scores(client: TestClient):
    diagnose(client, STABLE)
    before = {i["id"]: i["score"] for i in client.get("/api/industries").json()["items"]}
    axes = {"stability": 1, "growth": 5}
    client.patch("/api/me", json={"adjusted": axes, "feedback": "adjust"}, headers=HEADERS)
    after = {i["id"]: i["score"] for i in client.get("/api/industries").json()["items"]}
    assert before != after


def test_home_ignores_old_items(client: TestClient):
    diagnose(client)
    r = client.patch("/api/me", json={"home": [{"id": "karte", "visible": True}]}, headers=HEADERS)
    assert r.status_code == 422 or r.status_code == 400


def test_delete_all(client: TestClient):
    diagnose(client)
    assert client.delete("/api/me", headers=HEADERS).status_code == 204
    assert client.get("/api/me").json() == {"exists": False}


def test_skip_shows_industries_without_scores(client: TestClient):
    r = client.put("/api/me/skip", headers=HEADERS)
    assert r.status_code == 200 and r.json()["state"]["skipped"] is True
    items = client.get("/api/industries").json()["items"]
    assert len(items) == 6 and all(i["score"] is None for i in items)
    assert client.get("/api/industries/game").json()["match"] is None
    assert all(i["rank"] is None for i in items)
    # あとから診断すると、スコアつきの並びに変わる
    diagnose(client)
    assert all(i["score"] is not None for i in client.get("/api/industries").json()["items"])
