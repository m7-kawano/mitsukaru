"""
業界データの読み込み。

データの優先順位（上から試して、最初に取れたものを使う）
  1. DB   … Neon PostgreSQL（環境変数 DATABASE_URL）。industry_axes / sub_industries / sub_industry_metrics / industry_trend を読むだけ
  2. 保存済みの控え … app/data/db_snapshot.json（scripts/export_snapshot.py でDBから作る。会場にネットが無くても本物の数字で動く）
  3. 概算値 … app/data/industries.json の provisional（READMEの例から逆算した値。画面に「概算値」と出る）

app/data/industries.json の fit / caution / tags / feature は、人が書いた紹介文として DB の値に重ねて使う。
"""

import json
import logging
import time
from functools import cached_property
from pathlib import Path
from typing import Any, Callable, Optional

from . import config, db_source

log = logging.getLogger("mitsukaru.catalog")

Industry = dict[str, Any]
Dataset = dict[str, Any]  # {"industries": [...], "mode": "db" | "snapshot" | "provisional", "fetchedAt": str}

DB_CACHE_SECONDS = 600


class Catalog:
    def __init__(self, data_dir: Path = config.DATA_DIR, loader: Optional[Callable[[], Optional[Dataset]]] = None,
                 use_db: bool = True):
        self._data_dir = data_dir
        self._loader = loader  # テスト用：DBの代わりに呼ぶ関数
        self._use_db = use_db
        self._cache: Optional[Dataset] = None
        self._cache_t = 0.0

    # ---- ファイル ----
    @cached_property
    def meta(self) -> dict[str, Any]:
        return json.loads((self._data_dir / "meta.json").read_text(encoding="utf-8"))

    @cached_property
    def _editorial(self) -> dict[str, Any]:
        return json.loads((self._data_dir / "industries.json").read_text(encoding="utf-8"))

    def _snapshot(self) -> Optional[Dataset]:
        p = self._data_dir / "db_snapshot.json"
        if not p.exists():
            return None
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            return {"industries": d["industries"], "mode": "snapshot", "fetchedAt": d.get("fetchedAt", "")}
        except Exception:  # 壊れていたら次の候補へ
            log.exception("db_snapshot.json を読めませんでした")
            return None

    def _provisional(self) -> Dataset:
        rows = []
        for e in self._editorial["industries"]:
            p = e["provisional"]
            rows.append({
                "id": e["id"], "name": e["name"], "companyCount": e["companyCount"],
                "definition": None, "summary": None,
                "stability": p["stability"], "growth": p["growth"], "stabilityN": None, "growthN": None,
                "metrics": [], "trend": {},
            })
        return {"industries": rows, "mode": "provisional", "fetchedAt": ""}

    # ---- 読み込み ----
    def _load(self) -> Dataset:
        if self._loader:
            got = self._loader()
        elif self._use_db:
            got = db_source.load_from_db()
        else:
            got = None
        if got is not None:
            return got
        if self._cache is not None:  # 一時的に切れただけなら、直前のDBの値を使い続ける
            return self._cache
        return self._snapshot() or self._provisional()

    def dataset(self) -> Dataset:
        if self._cache is None or time.monotonic() - self._cache_t > DB_CACHE_SECONDS:
            ds = self._load()
            if ds["mode"] != "db" and self._cache is not None and self._cache["mode"] == "db":
                ds = self._cache  # DBが一瞬落ちても、見えている数字を急に変えない
            self._cache, self._cache_t = ds, time.monotonic()
            log.info("業界データ: %s（%d業界）", ds["mode"], len(ds["industries"]))
        return self._cache  # type: ignore[return-value]

    def mode(self) -> str:
        return self.dataset()["mode"]

    def industries(self) -> list[Industry]:
        """DBの値に、人が書いた紹介文を重ねて返す"""
        ed = {e["id"]: e for e in self._editorial["industries"]}
        out = []
        for i in self.dataset()["industries"]:
            e = ed.get(i["id"], {})
            metrics = [
                {**m, **{k: db_source.METRIC_INFO[m["key"]][k] for k in ("label", "unit")}} if m["key"] in db_source.METRIC_INFO else m
                for m in i.get("metrics", []) if m["key"] not in db_source.HIDDEN_METRICS
            ]
            metrics.sort(key=lambda m: db_source.METRIC_ORDER.index(m["key"]) if m["key"] in db_source.METRIC_ORDER else 99)
            out.append({
                **i, "metrics": metrics,
                "tags": e.get("tags", []),
                "feature": e.get("feature") or (i.get("summary") or ""),
                "fit": e.get("fit", ""),
                "caution": e.get("caution", ""),
            })
        return out

    def get(self, industry_id: str) -> Industry | None:
        return next((i for i in self.industries() if i["id"] == industry_id), None)

    def source(self) -> dict[str, Any]:
        return {
            "source": "出典: 金融庁 EDINET",
            "referenceNote": self._editorial["referenceNote"],
            "dataMode": self.mode(),
        }

    def axis_label(self, key: str) -> str:
        return next(a["label"] for a in self.meta["axes"] if a["key"] == key)

    def public_meta(self) -> dict[str, Any]:
        m = self.meta
        return {
            "axes": [{"key": a["key"], "label": a["label"], "hint": a["hint"]} for a in m["axes"]],
            "questions": m["questions"],
            "scale": m["scale"],
            **self.source(),
        }


catalog = Catalog()
