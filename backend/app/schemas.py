"""API とデータベースで使うデータの形（画面側の src/api.ts と対応）。"""

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

AxisKey = Literal["stability", "challenge", "expertise", "teamwork", "results", "freedom"]
AXIS_KEYS: tuple[str, ...] = ("stability", "challenge", "expertise", "teamwork", "results", "freedom")
FeatureId = Literal["match", "retake"]


class Axes(BaseModel):
    stability: int = Field(ge=0, le=100)
    challenge: int = Field(ge=0, le=100)
    expertise: int = Field(ge=0, le=100)
    teamwork: int = Field(ge=0, le=100)
    results: int = Field(ge=0, le=100)
    freedom: int = Field(ge=0, le=100)


class HomeItem(BaseModel):
    id: FeatureId
    visible: bool


DEFAULT_HOME = [HomeItem(id=i, visible=True) for i in ("match", "retake")]


class UserState(BaseModel):
    """1人分の保存データ（個人を特定する情報は持たない）"""

    answers: list[Optional[int]] = Field(default_factory=lambda: [None] * 8)
    adjusted: Optional[Axes] = None
    feedback: Optional[Literal["fit", "adjust"]] = None
    diagnosed: bool = False  # 診断を終えた、またはスキップした
    skipped: bool = False  # 診断をスキップした（相性スコアは出さない）
    home: list[HomeItem] = Field(default_factory=lambda: [h.model_copy() for h in DEFAULT_HOME])

    @field_validator("home", mode="before")
    @classmethod
    def _home(cls, v: list) -> list:
        """古い保存データ（企業カルテ・比較）の項目を取り除き、足りない項目を補う"""
        items = [h if isinstance(h, dict) else h.model_dump() for h in v]
        known = [h for h in items if h.get("id") in ("match", "retake")]
        have = {h["id"] for h in known}
        return known + [{"id": d.id, "visible": d.visible} for d in DEFAULT_HOME if d.id not in have]


# ---- リクエスト ----
class DiagnosisIn(BaseModel):
    answers: list[int] = Field(min_length=8, max_length=8)

    @field_validator("answers")
    @classmethod
    def _range(cls, v: list[int]) -> list[int]:
        if any(a < 1 or a > 5 for a in v):
            raise ValueError("answers must be 1..5")
        return v


class MePatch(BaseModel):
    """送られてきた項目だけを更新する（adjusted / feedback は null で解除できる）"""

    adjusted: Optional[Axes] = None
    feedback: Optional[Literal["fit", "adjust"]] = None
    home: Optional[list[HomeItem]] = None
