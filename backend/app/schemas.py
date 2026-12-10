"""API とデータベースで使うデータの形（画面側の src/api.ts と対応）。"""

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

AxisKey = Literal["stability", "growth"]
AXIS_KEYS: tuple[str, ...] = ("stability", "growth")
N_QUESTIONS = 8  # 診断の質問数（安定性4・成長性4。data/meta.json の questions と同じ数）
FeatureId = Literal["match", "retake"]
SizePref = Literal["small", "mid", "large", "any"]  # 会社の規模の希望（any＝こだわらない）


class Axes(BaseModel):
    """ユーザーの希望（1〜5の整数。DBの user_assessments と同じ尺度）"""

    stability: int = Field(ge=1, le=5)
    growth: int = Field(ge=1, le=5)


class HomeItem(BaseModel):
    id: FeatureId
    visible: bool


DEFAULT_HOME = [HomeItem(id=i, visible=True) for i in ("match", "retake")]


class UserState(BaseModel):
    """1人分の保存データ（個人を特定する情報は持たない）"""

    answers: list[Optional[int]] = Field(default_factory=lambda: [None] * N_QUESTIONS)
    adjusted: Optional[Axes] = None
    feedback: Optional[Literal["fit", "adjust"]] = None
    diagnosed: bool = False  # 診断を終えた、またはスキップした
    skipped: bool = False  # 診断をスキップした（相性スコアは出さない）
    home: list[HomeItem] = Field(default_factory=lambda: [h.model_copy() for h in DEFAULT_HOME])
    sizePref: Optional[SizePref] = None  # 規模感の希望。順位には使わず、業界の中の会社の幅を見せるために使う

    @model_validator(mode="before")
    @classmethod
    def _legacy(cls, v: Any) -> Any:
        """質問数や軸が今と違う頃の保存データ（2問・6軸の版など）は、診断をやり直してもらう（スキップ済みの人はそのまま）"""
        if isinstance(v, dict) and (len(v.get("answers") or []) not in (0, N_QUESTIONS) or "challenge" in (v.get("adjusted") or {})):
            v = {**v, "answers": [None] * N_QUESTIONS, "adjusted": None, "feedback": None, "diagnosed": bool(v.get("skipped"))}
        return v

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
    answers: list[int] = Field(min_length=N_QUESTIONS, max_length=N_QUESTIONS)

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
    sizePref: Optional[SizePref] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=1500)


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=200)
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)
