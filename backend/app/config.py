"""設定値。環境変数で上書きできる（backend/.env.example 参照）。"""

import os
from pathlib import Path
from zoneinfo import ZoneInfo

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

# ---- 保存（SQLite） ----
DB_PATH = Path(os.environ.get("MITSUKARU_DB", BASE_DIR.parent / "var" / "mitsukaru.db"))
# 最終利用からこの日数が過ぎたデータは自動で削除する
RETENTION_DAYS = int(os.environ.get("MITSUKARU_RETENTION_DAYS", "90"))
COOKIE_NAME = "mk_sid"
# 本番（HTTPS）では 1 にする
COOKIE_SECURE = os.environ.get("MITSUKARU_COOKIE_SECURE", "0") == "1"
# 状態を変更するリクエストに必須のヘッダー（CSRF 対策の補助）
CLIENT_HEADER = "X-Mitsukaru-Client"

TZ = ZoneInfo("Asia/Tokyo")
