"""設定値。環境変数で上書きできる（backend/.env.example 参照）。"""

import os
from pathlib import Path
from zoneinfo import ZoneInfo

BASE_DIR = Path(__file__).resolve().parent

# .env を読む（backend/.env → リポジトリ直下の .env の順。すでに設定済みの環境変数は上書きしない）。
# DATABASE_URL（Neonの接続文字列）はここに置く。.env は .gitignore 済みで、GitHubには上がらない。
try:
    from dotenv import load_dotenv

    for _env in (BASE_DIR.parent / ".env", BASE_DIR.parent.parent / ".env"):
        load_dotenv(_env, override=False)
except ImportError:  # python-dotenv が無くても、環境変数で渡せば動く
    pass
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

# 「業界にAIで質問」：1人が1時間に送れる質問の数（APIの使いすぎ防止）。キーは環境変数 ANTHROPIC_API_KEY（ここには書かない）
ASK_PER_HOUR = int(os.environ.get("MITSUKARU_ASK_PER_HOUR", "30"))
# サーバー全体の1日の上限（日本時間で日付が変わると戻る）。Cookieを消して回数を戻す使い方でも、APIの費用が増え続けないようにする
ASK_PER_DAY = int(os.environ.get("MITSUKARU_ASK_PER_DAY", "300"))
