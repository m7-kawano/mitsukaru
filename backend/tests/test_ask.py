"""「業界にAIで質問」のテスト。実際のAPIにはつながない（urlopen を差し替える）。"""

import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import ask, config
from app.catalog import Catalog
from app.main import create_app
from app.store import Store
from tests.conftest import HEADERS, diagnose


@pytest.fixture
def snap_client(tmp_path: Path, monkeypatch) -> TestClient:
    """控え（本物の数字）で動かす"""
    for f in ("meta.json", "industries.json", "db_snapshot.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with TestClient(create_app(store=Store(tmp_path / "t.db"), cat=Catalog(data_dir=tmp_path, use_db=False))) as c:
        yield c


def ask_it(c: TestClient, q: str, industry: str = "game", **extra):
    return c.post(f"/api/industries/{industry}/ask", json={"question": q, **extra}, headers=HEADERS)


def test_rule_mode_without_key_answers_with_numbers_and_source(snap_client):
    diagnose(snap_client)
    r = ask_it(snap_client, "なんでゲーム業界は縮んでるの？")
    j = r.json()
    assert r.status_code == 200 and j["mode"] == "rule" and j["fellBack"] is False
    assert "出典: 金融庁 EDINET" in j["answer"]
    assert "中央値" in j["answer"] and "37社" in j["answer"] and "6.6%" in j["answer"]
    assert "平均" not in j["answer"].replace("年平均", "")


def test_honest_when_data_cannot_answer(snap_client):
    diagnose(snap_client)
    a = ask_it(snap_client, "社風やブラックかどうか教えて").json()["answer"]
    assert "分かりません" in a and "出典: 金融庁 EDINET" in a


def test_salary_is_not_compared(snap_client):
    diagnose(snap_client)
    a = ask_it(snap_client, "年収が高い業界はどこ？").json()["answer"]
    assert "比較にも相性にも使っていません" in a and "万円" not in a


def test_detail_reports_mode_and_starters(snap_client):
    diagnose(snap_client)
    d = snap_client.get("/api/industries/game").json()
    assert d["ask"]["mode"] == "rule" and len(d["ask"]["starters"]) == 3


def test_requires_session_and_valid_industry(snap_client):
    assert ask_it(snap_client, "こんにちは").status_code == 401
    diagnose(snap_client)
    assert ask_it(snap_client, "こんにちは", industry="nothing").status_code == 404
    assert ask_it(snap_client, "").status_code == 422
    assert ask_it(snap_client, "あ" * 201).status_code == 422


def test_rate_limit(snap_client, monkeypatch):
    diagnose(snap_client)
    monkeypatch.setattr(config, "ASK_PER_HOUR", 2)
    assert [ask_it(snap_client, "安定してる？").status_code for _ in range(3)] == [200, 200, 429]


def test_daily_limit_is_server_wide(snap_client, monkeypatch):
    diagnose(snap_client)
    monkeypatch.setattr(config, "ASK_PER_DAY", 2)
    assert [ask_it(snap_client, "安定してる？").status_code for _ in range(3)] == [200, 200, 429]


class FakeResp:
    def __init__(self, text: str):
        self.body = json.dumps({"content": [{"type": "text", "text": text}]}).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return self.body


def test_ai_mode_sends_only_industry_data_and_labels_mode(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    seen = {}

    def fake(req, timeout=0):
        seen["body"] = json.loads(req.data)
        seen["key"] = req.get_header("X-api-key")
        return FakeResp("縮んでいます。")

    monkeypatch.setattr(ask.urllib.request, "urlopen", fake)
    diagnose(snap_client)
    j = ask_it(snap_client, "なんで？", history=[{"role": "user", "content": "前の質問"}, {"role": "assistant", "content": "前の答え"}]).json()
    assert j["mode"] == "ai" and j["answer"].endswith("出典: 金融庁 EDINET")
    b = seen["body"]
    assert seen["key"] == "test-key" and "avg_salary" not in b["system"] and "平均年収" not in b["system"]
    data = b["system"].split("【データ】\n", 1)[1]
    assert "ゲーム" in data and "2026" not in data
    assert [m["role"] for m in b["messages"]] == ["user", "assistant", "user"]


def test_ai_failure_falls_back_to_rule(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")

    def boom(req, timeout=0):
        raise OSError("offline")

    monkeypatch.setattr(ask.urllib.request, "urlopen", boom)
    diagnose(snap_client)
    j = ask_it(snap_client, "伸びてる？").json()
    assert j["mode"] == "rule" and j["fellBack"] is True and "出典: 金融庁 EDINET" in j["answer"]


# ---------------------------------------------------------------- 診断の受け渡しと数字の照合
def _capture(monkeypatch, text):
    seen = {}

    def fake(req, timeout=0):
        seen["body"] = json.loads(req.data)
        return FakeResp(text)

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(ask.urllib.request, "urlopen", fake)
    return seen


def test_ai_receives_diagnosis_scores_only(snap_client, monkeypatch):
    seen = _capture(monkeypatch, "結論：合っています。\n・安定性は希望に近いです。\n\n出典: 金融庁 EDINET")
    diagnose(snap_client)
    j = ask_it(snap_client, "私に向いてる？").json()
    sysmsg = seen["body"]["system"]
    assert "【ユーザーの診断" in sysmsg and "あなたの希望：安定性" in sysmsg and "この業界との相性：" in sysmsg
    assert j["mode"] == "ai" and j["withDiagnosis"] is True


def test_numbers_not_in_data_fall_back_to_rule(snap_client, monkeypatch):
    _capture(monkeypatch, "結論：伸びています。\n・売上は年平均+99.9%で成長（12345社）\n\n出典: 金融庁 EDINET")
    diagnose(snap_client)
    j = ask_it(snap_client, "伸びてる？").json()
    assert j["mode"] == "rule" and j["fellBack"] is True and j["unverified"] is True
    assert "99.9" not in j["answer"]


def test_numbers_in_data_pass(snap_client, monkeypatch):
    _capture(monkeypatch, "結論：集計した37社の中央値では、利益率は6.6%です。\n\n出典: 金融庁 EDINET")
    diagnose(snap_client)
    j = ask_it(snap_client, "利益率は？").json()
    assert j["mode"] == "ai" and j["numbersChecked"] is True


def test_retry_once_on_overload_and_not_counted_when_failed(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(ask, "RETRY_WAIT", 0)
    calls = {"n": 0}

    def flaky(req, timeout=0):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ask.urllib.error.HTTPError("u", 529, "overloaded", {}, None)
        return FakeResp("結論：はい。\n\n出典: 金融庁 EDINET")

    monkeypatch.setattr(ask.urllib.request, "urlopen", flaky)
    diagnose(snap_client)
    j = ask_it(snap_client, "安定してる？").json()
    assert calls["n"] == 2 and j["mode"] == "ai"

    def dead(req, timeout=0):
        raise OSError("offline")

    monkeypatch.setattr(ask.urllib.request, "urlopen", dead)
    monkeypatch.setattr(config, "ASK_PER_HOUR", 2)
    assert [ask_it(snap_client, "安定してる？").status_code for _ in range(4)] == [200, 200, 200, 200]


# ---------------------------------------------------------------- ストリーミング（SSE）とWeb検索
def sse(*events: dict) -> list[bytes]:
    out: list[bytes] = []
    for ev in events:
        out.append(f"event: {ev['type']}\n".encode())
        out.append(f"data: {json.dumps(ev, ensure_ascii=False)}\n".encode())
        out.append(b"\n")
    return out


class FakeStream:
    def __init__(self, lines: list[bytes]):
        self.lines, self.closed = lines, False

    def __iter__(self):
        return iter(self.lines)

    def close(self):
        self.closed = True


def delta(i: int, text: str) -> dict:
    return {"type": "content_block_delta", "index": i, "delta": {"type": "text_delta", "text": text}}


def stream_events(c: TestClient, q: str, industry: str = "game", **extra):
    r = c.post(f"/api/industries/{industry}/ask/stream", json={"question": q, **extra}, headers=HEADERS)
    evs = [json.loads(l[5:]) for l in r.text.splitlines() if l.startswith("data:")]
    return r, evs


def test_stream_rule_mode_without_key(snap_client):
    diagnose(snap_client)
    r, evs = stream_events(snap_client, "社風は？")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    assert r.headers["cache-control"] == "no-cache, no-transform" and r.headers["x-accel-buffering"] == "no"
    assert [e["type"] for e in evs] == ["replace", "done"] and evs[-1]["mode"] == "rule" and evs[-1]["fellBack"] is False
    assert "分かりません" in evs[0]["answer"]


def test_stream_ai_with_web_search_and_citations(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    seen = {}
    cite = {"type": "web_search_result_location", "url": "https://example.com/a", "title": "記事A", "cited_text": "ゲーム市場は2024年に1.2兆円"}
    lines = sse(
        {"type": "message_start", "message": {}},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "server_tool_use", "name": "web_search", "id": "s1"}},
        {"type": "content_block_start", "index": 1, "content_block": {"type": "web_search_tool_result", "content": []}},
        {"type": "content_block_start", "index": 2, "content_block": {"type": "text", "text": ""}},
        delta(2, "結論：最近は新作が増えています。\n"),
        {"type": "content_block_delta", "index": 2, "delta": {"type": "citations_delta", "citation": cite}},
        {"type": "content_block_delta", "index": 2, "delta": {"type": "citations_delta", "citation": cite}},  # 重複
        delta(2, "・ネット上の情報では、市場は2024年に1.2兆円です。"),
        {"type": "message_stop"},
    )

    def fake(req, timeout=0):
        seen["body"] = json.loads(req.data)
        return FakeStream(lines)

    monkeypatch.setattr(ask.urllib.request, "urlopen", fake)
    diagnose(snap_client)
    r, evs = stream_events(snap_client, "最近のゲーム業界のニュースは？")
    kinds = [e["type"] for e in evs]
    assert kinds[0] == "status" and evs[0]["status"] == "searching" and "text" in kinds and kinds.count("citation") == 1
    assert evs[-1]["type"] == "done" and evs[-1]["mode"] == "ai" and evs[-1]["webSearched"] is True
    assert "".join(e["text"] for e in evs if e["type"] == "text").endswith("出典: 金融庁 EDINET")
    b = seen["body"]
    assert b["stream"] is True
    tool = b["tools"][0]
    assert tool["name"] == "web_search" and tool["type"] == "web_search_20250305" and tool["max_uses"] == 2
    assert tool["user_location"] == {"type": "approximate", "country": "JP", "timezone": "Asia/Tokyo"}
    assert "Web検索について" in b["system"]


def test_stream_unverified_numbers_are_replaced(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    lines = sse(delta(0, "結論：伸びています。\n・売上は年平均+99.9%です。"), {"type": "message_stop"})
    monkeypatch.setattr(ask.urllib.request, "urlopen", lambda req, timeout=0: FakeStream(lines))
    diagnose(snap_client)
    _, evs = stream_events(snap_client, "伸びてる？")
    assert [e["type"] for e in evs][-2:] == ["replace", "done"] and evs[-1]["unverified"] is True and evs[-1]["fellBack"] is True
    assert "99.9" not in evs[-2]["answer"]


def test_stream_retries_without_web_search_on_400(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    bodies = []

    def fake(req, timeout=0):
        b = json.loads(req.data)
        bodies.append(b)
        if "tools" in b:
            raise ask.urllib.error.HTTPError("u", 400, "bad tool", {}, None)
        return FakeStream(sse(delta(0, "結論：はい。"), {"type": "message_stop"}))

    monkeypatch.setattr(ask.urllib.request, "urlopen", fake)
    diagnose(snap_client)
    _, evs = stream_events(snap_client, "安定してる？")
    assert len(bodies) == 2 and "tools" not in bodies[1] and evs[-1]["mode"] == "ai" and evs[-1]["webSearched"] is False


def test_stream_search_error_continues_and_failure_not_counted(snap_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    err = {"type": "web_search_tool_result_error", "error_code": "max_uses_exceeded"}
    lines = sse({"type": "content_block_start", "index": 0, "content_block": {"type": "web_search_tool_result", "content": err}},
                delta(1, "結論：データの範囲では安定しています。"), {"type": "message_stop"})
    monkeypatch.setattr(ask.urllib.request, "urlopen", lambda req, timeout=0: FakeStream(lines))
    diagnose(snap_client)
    _, evs = stream_events(snap_client, "安定してる？")
    assert evs[-1]["mode"] == "ai"

    def dead(req, timeout=0):
        raise OSError("offline")

    monkeypatch.setattr(ask.urllib.request, "urlopen", dead)
    monkeypatch.setattr(ask, "RETRY_WAIT", 0)
    monkeypatch.setattr(config, "ASK_PER_HOUR", 2)
    outs = [stream_events(snap_client, "安定してる？")[0].status_code for _ in range(4)]
    assert outs == [200, 200, 200, 200]


def test_fit_reason_question_uses_diagnosis_in_rule_mode(snap_client):
    """「私にこの業界が合う理由と注意点は？」：無関係なテンプレに落ちず、希望×数字で合う点・ズレる点を返す"""
    diagnose(snap_client)
    for ind in ("it_consulting", "game"):
        r = ask_it(snap_client, "私にこの業界が合う理由と注意点は？", industry=ind)
        a = r.json()["answer"]
        assert r.status_code == 200 and r.json()["mode"] == "rule"
        assert "安定性：希望" in a and "成長性：希望" in a and "自己資本比率" in a and "規模感" in a
        assert "出典: 金融庁 EDINET" in a and "分かりません" in a  # 社風などは言えないと正直に
