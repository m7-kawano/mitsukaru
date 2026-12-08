"""DBにつながるか・中身が想定どおりかを確かめる（接続文字列は表示しない）。

  cd backend && .venv/bin/python scripts/check_db.py          # Windows: .venv\\Scripts\\python scripts\\check_db.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import db_source  # noqa: E402  （.env を読み込む）


def main() -> int:
    if not db_source.database_url():
        print("NG: DATABASE_URL が設定されていません。backend/.env に DATABASE_URL=... を書いてください。")
        return 1
    try:
        import psycopg

        with psycopg.connect(db_source.database_url(), connect_timeout=db_source.CONNECT_TIMEOUT) as conn:
            ds = db_source.fetch_dataset(conn)
    except Exception as e:
        print(f"NG: DBから読めませんでした（{type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}）")
        return 1
    print(f"OK: {len(ds['industries'])}業界を読みました")
    for i in ds["industries"]:
        trend_years = sorted({p["fy"] for pts in i["trend"].values() for p in pts})
        print(f"  {i['id']:<14} {i['name']:<12} 安定{i['stability']:.2f}(n={i['stabilityN']}) 成長{i['growth']:.2f}(n={i['growthN']})"
              f" 指標{len(i['metrics'])}件 推移{trend_years[:1]}〜{trend_years[-1:]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
