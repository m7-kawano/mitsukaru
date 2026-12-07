"""
業界データの読み込み。

★ここを先輩のEDINET集計DBに差し替える（データファイルを入れ替えるだけで済む形にしてある）
  - app/data/industries.json … 6業界の紹介文・6軸の特徴（traits）・数字（numbers）
  - app/data/meta.json      … 診断の軸・質問・回答の段階
numbers の値が null の項目は、画面で「準備中」と表示される。
"""

import json
from functools import cached_property
from pathlib import Path
from typing import Any

from .config import DATA_DIR

Industry = dict[str, Any]


class Catalog:
    def __init__(self, data_dir: Path = DATA_DIR):
        self._data_dir = data_dir

    @cached_property
    def meta(self) -> dict[str, Any]:
        return json.loads((self._data_dir / "meta.json").read_text(encoding="utf-8"))

    @cached_property
    def _data(self) -> dict[str, Any]:
        return json.loads((self._data_dir / "industries.json").read_text(encoding="utf-8"))

    def industries(self) -> list[Industry]:
        return self._data["industries"]

    def get(self, industry_id: str) -> Industry | None:
        return next((i for i in self.industries() if i["id"] == industry_id), None)

    def source(self) -> dict[str, str]:
        return {"source": self._data["source"], "referenceNote": self._data["referenceNote"]}

    def axis_label(self, key: str) -> str:
        return next(a["label"] for a in self.meta["axes"] if a["key"] == key)

    def public_meta(self) -> dict[str, Any]:
        """画面に渡すマスターデータ（質問の重みなど採点の内部情報は渡さない）"""
        m = self.meta
        return {
            "axes": [{"key": a["key"], "label": a["label"]} for a in m["axes"]],
            "questions": [q["text"] for q in m["questions"]],
            "scale": m["scale"],
            **self.source(),
        }


catalog = Catalog()
