"""
ミツカル API（FastAPI）

起動：
    cd backend && source .venv/bin/activate
    uvicorn app.main:app --reload --port 8000 --env-file .env   # .env は任意
    → http://localhost:8000/docs で API の仕様を確認できます

主な役割
  - 診断と、6業界との相性スコア（scoring.py）
  - 業界データの提供（catalog.py → db_source.py：Neon PostgreSQL。つながらないときは data/db_snapshot.json）
  - 利用者データの保存（store.py：匿名ID + SQLite、90日で自動削除）
"""

import json
import logging
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from . import ask as ai, config
from .catalog import Catalog, Industry, catalog as default_catalog
from .schemas import AskIn, DiagnosisIn, MePatch, UserState
from .scoring import calc_axes, clarity, match, rank
from .size import size_info
from .store import Store, hash_token

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("mitsukaru")


@dataclass
class Ctx:
    uid: str
    state: UserState
    created: str
    updated: str


def error(status: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def create_app(store: Optional[Store] = None, cat: Catalog = default_catalog) -> FastAPI:
    store = store or Store(config.DB_PATH)
    last_purge = {"t": 0.0}
    asks: dict[str, list[float]] = {}  # 利用者ごとの質問時刻（APIの使いすぎ防止。再起動で消える）
    daily = {"day": "", "n": 0}  # サーバー全体の今日の質問数（再起動で消える）

    def purge_if_due() -> None:
        if time.monotonic() - last_purge["t"] > 3600:
            n = store.purge_expired(config.RETENTION_DAYS)
            last_purge["t"] = time.monotonic()
            if n:
                log.info("purged %d expired users", n)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        purge_if_due()
        cat.dataset()  # 起動時にDBへつないで、使うデータ（DB／控え／概算値）をログに出す
        yield

    app = FastAPI(title="Mitsukaru API", version="3.0.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def require_client_header(request: Request, call_next):
        # 状態を変えるリクエストには専用ヘッダーを必須にする（他サイトからの送信を防ぐ補助。Cookie は SameSite=Lax）
        if request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get(config.CLIENT_HEADER) != "web":
                return JSONResponse({"detail": {"code": "forbidden", "message": "不正なリクエストです"}}, status_code=403)
        return await call_next(request)

    # ---------------------------------------------------------------- セッション
    def current(request: Request) -> Optional[Ctx]:
        token = request.cookies.get(config.COOKIE_NAME)
        if not token:
            return None
        uid = hash_token(token)
        row = store.load(uid)
        if not row:
            return None
        return Ctx(uid, *row)

    def require(request: Request) -> Ctx:
        ctx = current(request)
        if not ctx:
            raise error(401, "no_session", "データが見つかりません。診断からはじめてください。")
        return ctx

    def require_diagnosed(request: Request) -> Ctx:
        ctx = require(request)
        if not ctx.state.diagnosed:
            raise error(409, "not_diagnosed", "先に診断を完了してください。")
        return ctx

    def require_from(uid: str) -> Ctx:
        return Ctx(uid, *store.load(uid))  # type: ignore[misc]

    def set_cookie(response: Response, token: str) -> None:
        response.set_cookie(config.COOKIE_NAME, token, max_age=config.RETENTION_DAYS * 86400,
                            httponly=True, samesite="lax", secure=config.COOKIE_SECURE, path="/")

    def axes_of(state: UserState) -> dict[str, int]:
        return state.adjusted.model_dump() if state.adjusted else calc_axes(state.answers)

    def build_me(ctx: Ctx) -> dict[str, Any]:
        s = ctx.state
        updated = datetime.fromisoformat(ctx.updated).astimezone(config.TZ)
        expires = updated + timedelta(days=config.RETENTION_DAYS)
        return {
            "exists": True,
            "state": s.model_dump(),
            "axes": axes_of(s),
            "computedAxes": calc_axes(s.answers),
            "skipped": s.skipped,
            "clarity": clarity(s.answers),
            "storage": {
                "retentionDays": config.RETENTION_DAYS,
                "expiresOn": f"{expires.year}年{expires.month}月{expires.day}日",
            },
        }

    def get_industry(industry_id: str) -> Industry:
        i = cat.get(industry_id)
        if not i:
            raise error(404, "not_found", "業界が見つかりません。")
        return i

    # ---------------------------------------------------------------- 基本
    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "dataMode": cat.mode(), "aiMode": ai.mode()}

    @app.get("/api/meta")
    def meta() -> dict[str, Any]:
        return {**cat.public_meta(), "retentionDays": config.RETENTION_DAYS}

    # ---------------------------------------------------------------- 利用者データ
    @app.get("/api/me")
    def get_me(request: Request) -> dict[str, Any]:
        purge_if_due()
        ctx = current(request)
        return build_me(ctx) if ctx else {"exists": False}

    @app.put("/api/me/diagnosis")
    def put_diagnosis(body: DiagnosisIn, request: Request, response: Response) -> dict[str, Any]:
        ctx = current(request)
        if ctx is None:
            token, uid = store.create_user(UserState())
            set_cookie(response, token)
            ctx = require_from(uid)
        s = ctx.state
        s.answers = list(body.answers)
        s.adjusted, s.feedback, s.diagnosed, s.skipped = None, None, True, False
        store.save(ctx.uid, s)
        return build_me(require_from(ctx.uid))

    @app.put("/api/me/skip")
    def skip_diagnosis(request: Request, response: Response) -> dict[str, Any]:
        """診断をスキップして業界一覧を見る（相性スコアは出さず、業界を決まった順に並べる）"""
        ctx = current(request)
        if ctx is None:
            token, uid = store.create_user(UserState())
            set_cookie(response, token)
            ctx = require_from(uid)
        s = ctx.state
        s.adjusted, s.feedback, s.diagnosed, s.skipped = None, None, True, True
        store.save(ctx.uid, s)
        return build_me(require_from(ctx.uid))

    @app.patch("/api/me")
    def patch_me(body: MePatch, request: Request) -> dict[str, Any]:
        ctx = require(request)
        s = ctx.state
        fields = body.model_fields_set
        if "adjusted" in fields:
            s.adjusted = body.adjusted
        if "feedback" in fields:
            s.feedback = body.feedback
        if "sizePref" in fields:
            s.sizePref = body.sizePref
        if "home" in fields and body.home is not None:
            if sorted(h.id for h in body.home) != sorted(["match", "retake"]):
                raise error(400, "invalid_home", "ホームの設定が正しくありません。")
            s.home = body.home
        store.save(ctx.uid, s)
        return build_me(require_from(ctx.uid))

    @app.delete("/api/me", status_code=204)
    def delete_me(request: Request, response: Response) -> Response:
        ctx = current(request)
        if ctx:
            store.delete(ctx.uid)
        response.delete_cookie(config.COOKIE_NAME, path="/")
        response.status_code = 204
        return response

    # ---------------------------------------------------------------- 業界
    @app.get("/api/industries")
    def list_industries(request: Request) -> dict[str, Any]:
        """6業界を相性の高い順に返す（同着・近い業界なし・差が小さい、の判定つき）"""
        ctx = require_diagnosed(request)
        inds = cat.industries()
        extra: dict[str, Any] = {"noMatch": False, "lowContrast": False}
        if ctx.state.skipped:  # 診断なし：決まった順に並べ、スコアは出さない
            rows = [{"industry": i, "match": None, "rank": None, "tie": False} for i in inds]
        else:
            ranked = rank(inds, axes_of(ctx.state), cat)
            rows, extra = ranked["rows"], {"noMatch": ranked["noMatch"], "lowContrast": ranked["lowContrast"]}
        return {"items": [{
            "id": r["industry"]["id"], "name": r["industry"]["name"], "companyCount": r["industry"]["companyCount"],
            "tags": r["industry"]["tags"], "feature": r["industry"]["feature"],
            "stability": r["industry"]["stability"], "growth": r["industry"]["growth"],
            "rank": r["rank"], "tie": r["tie"],
            "size": size_info(r["industry"]),
            "score": r["match"]["score"] if r["match"] else None, "reason": r["match"]["reason"] if r["match"] else None,
        } for r in rows], **extra, **cat.source()}

    @app.get("/api/industries/{industry_id}")
    def industry_detail(industry_id: str, request: Request) -> dict[str, Any]:
        ctx = require_diagnosed(request)
        i = get_industry(industry_id)
        return {
            "id": i["id"], "name": i["name"], "companyCount": i["companyCount"], "tags": i["tags"],
            "definition": i["definition"], "summary": i["summary"] or i["feature"],
            "fit": i["fit"], "caution": i["caution"],
            "stability": i["stability"], "growth": i["growth"], "stabilityN": i["stabilityN"], "growthN": i["growthN"],
            "metrics": i["metrics"], "trend": i["trend"],
            "size": size_info(i),
            "match": None if ctx.state.skipped else match(i, axes_of(ctx.state), cat),
            "ask": {"mode": ai.mode(), "starters": ai.starters(i)},
            **cat.source(),
        }

    def prepare_ask(industry_id: str, body: AskIn, request: Request):
        """質問の前処理（ログイン確認・回数制限・診断結果の用意）。AIへ渡すのはスコアだけ（名前などは送らない）"""
        ctx = require_diagnosed(request)
        i = get_industry(industry_id)
        q = ai.clean_question(body.question)
        if not q:
            raise error(400, "empty_question", "質問を入力してください。")
        now = time.monotonic()
        recent = [t for t in asks.get(ctx.uid, []) if now - t < 3600]
        if len(recent) >= config.ASK_PER_HOUR:
            raise error(429, "too_many_asks", "質問が多すぎます。少し時間をおいてから、もう一度お試しください。")
        today = datetime.now(config.TZ).date().isoformat()
        if daily["day"] != today:
            daily["day"], daily["n"] = today, 0
        if daily["n"] >= config.ASK_PER_DAY:
            raise error(429, "too_many_asks", "本日の質問の受付は上限に達しました。明日またお試しください。")
        asks[ctx.uid] = recent + [now]
        daily["n"] += 1
        me = None
        if not ctx.state.skipped:
            axes = axes_of(ctx.state)
            m = match(i, axes, cat)
            top = rank(cat.industries(), axes, cat)["rows"][0]
            me = {"stability": axes["stability"], "growth": axes["growth"], "score": m["score"], "reason": m["reason"],
                  "top": {"name": top["industry"]["name"], "score": top["match"]["score"]}}
        return ctx, i, q, me, recent

    @app.post("/api/industries/{industry_id}/ask")
    def ask_industry(industry_id: str, body: AskIn, request: Request) -> dict[str, Any]:
        """この業界のデータだけを根拠に質問へ答える（AI。使えないときはルールベース。どちらかを返す）"""
        ctx, i, q, me, recent = prepare_ask(industry_id, body, request)
        r = ai.answer(i, q, [t.model_dump() for t in body.history], me)
        if r["fellBack"]:  # AIの失敗は利用回数に数えない
            asks[ctx.uid] = recent
            daily["n"] = max(0, daily["n"] - 1)
        return {**r, "source": ai.SOURCE, "dataMode": cat.mode()}

    @app.post("/api/industries/{industry_id}/ask/stream")
    def ask_industry_stream(industry_id: str, body: AskIn, request: Request) -> StreamingResponse:
        """同じ質問を、回答ができたところから順に送る（Server-Sent Events）。回数は開始時に数え、AIが失敗してルール回答になったときは戻す"""
        ctx, i, q, me, recent = prepare_ask(industry_id, body, request)
        history = [t.model_dump() for t in body.history]

        def events():
            try:
                for ev in ai.stream_answer(i, q, history, me):
                    if ev["type"] == "done":
                        if ev.get("fellBack"):
                            asks[ctx.uid] = recent
                            daily["n"] = max(0, daily["n"] - 1)
                        ev = {**ev, "source": ai.SOURCE, "dataMode": cat.mode()}
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
            except GeneratorExit:
                return

        return StreamingResponse(events(), media_type="text/event-stream; charset=utf-8", headers={
            "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no",
        })

    return app


app = create_app()

# 公開用：組み立て済みの画面があれば一緒に配信する（開発中は何もしない）
from .static import mount_frontend  # noqa: E402

mount_frontend(app)
