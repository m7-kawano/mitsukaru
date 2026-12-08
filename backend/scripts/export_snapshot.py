"""DBの業界データを backend/app/data/db_snapshot.json に書き出す（会場にネットが無いときの控え）。

  cd backend && .venv/bin/python scripts/export_snapshot.py

入っているのは6業界の集計値と解説文だけ（EDINET由来の公開データ。個人情報・接続文字列は含まない）。
デモの前日までに1回実行して、できたファイルを持っていく（またはコミットする）。
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import config, db_source  # noqa: E402


def main() -> int:
    ds = db_source.load_from_db()
    if ds is None:
        print("NG: DBから読めませんでした。先に scripts/check_db.py を実行して原因を確認してください。")
        return 1
    out = config.DATA_DIR / "db_snapshot.json"
    out.write_text(json.dumps({"fetchedAt": ds["fetchedAt"], "industries": ds["industries"]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OK: {out} に書き出しました（{len(ds['industries'])}業界）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
