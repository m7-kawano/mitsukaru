import sqlite3

from fastapi.testclient import TestClient

from app import config

from .conftest import CHALLENGE, HEADERS, STABLE, diagnose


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


def test_meta_has_no_scoring_internals(client: TestClient):
    m = client.get("/api/meta").json()
    assert len(m["questions"]) == 8 and all(isinstance(q, str) for q in m["questions"])


def test_six_industries_ranked(client: TestClient):
    diagnose(client)
    items = client.get("/api/industries").json()["items"]
    assert len(items) == 6
    assert sum(i["companyCount"] for i in items) == 698
    scores = [i["score"] for i in items]
    assert scores == sorted(scores, reverse=True)


def test_ranking_follows_values(client: TestClient):
    diagnose(client, STABLE)
    stable_top = client.get("/api/industries").json()["items"][0]["id"]
    diagnose(client, CHALLENGE)
    challenge_top = client.get("/api/industries").json()["items"][0]["id"]
    assert stable_top in ("telecom-infra", "sier")
    assert challenge_top in ("it-consulting", "web-saas", "game")


def test_detail_has_reference_numbers_pending(client: TestClient):
    diagnose(client)
    d = client.get("/api/industries/it-consulting").json()
    assert d["numbers"]["revenueCagr"] == 17.8 and d["numbers"]["avgSalary"] is None
    assert d["match"]["axes"] and "referenceNote" in d
    assert client.get("/api/industries/nope").status_code == 404


def test_industries_require_diagnosis(client: TestClient):
    client.patch("/api/me", json={}, headers=HEADERS)
    assert client.get("/api/industries").status_code == 401


def test_adjusted_axes_change_scores(client: TestClient):
    diagnose(client, STABLE)
    before = {i["id"]: i["score"] for i in client.get("/api/industries").json()["items"]}
    axes = {k: 90 if k == "challenge" else 10 for k in ("stability", "challenge", "expertise", "teamwork", "results", "freedom")}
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
    # あとから診断すると、スコアつきの並びに変わる
    diagnose(client)
    assert all(i["score"] is not None for i in client.get("/api/industries").json()["items"])
