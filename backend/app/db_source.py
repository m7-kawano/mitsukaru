"""
Neon PostgreSQL から業界データを読む（読み取り専用）。

使うのは次のビュー／テーブルだけ（アプリ用ロール app は読むだけ）。
  industry_axes … マッチングに使う2軸（安定性・成長性）を1業界1行にしたもの
  sub_industries … 業界の定義文・就活生向けの解説文
  sub_industry_metrics（kind='raw'） … 業界の指標（中央値・四分位・何社から出したか）
  industry_trend … 母数が揃った年度だけの推移（2026年度は含まれない。欠けた年度は0にしない）

接続文字列は環境変数 DATABASE_URL（無ければ APP_DATABASE_URL）。backend/.env か、リポジトリ直下の .env に書く。
★接続文字列をコードやGitHubに置かないこと。ログにも出さない。
"""

import logging
import os
from datetime import datetime, timezone
from typing import Any, Optional

from . import config

log = logging.getLogger("mitsukaru.db")

CONNECT_TIMEOUT = 5  # 秒。会場でつながらないときに待たされすぎないように

# 画面に出す指標の名前と単位（DBは円・人・%で入っている）
METRIC_INFO: dict[str, dict[str, str]] = {
    "revenue": {"label": "売上", "unit": "yen"},
    "employee_count": {"label": "従業員数", "unit": "people"},
    "equity_ratio": {"label": "自己資本比率", "unit": "pct"},
    "profit_margin": {"label": "経常利益率", "unit": "pct"},
    "rev_per_emp": {"label": "従業員1人あたり売上", "unit": "yen"},
    "rev_yoy": {"label": "売上の前年比", "unit": "pct"},
    "emp_yoy": {"label": "従業員数の前年比", "unit": "pct"},
    "cagr": {"label": "売上の年平均成長率", "unit": "pct"},
    "emp_cagr": {"label": "従業員数の年平均成長率", "unit": "pct"},
    "profit_per_emp": {"label": "従業員1人あたり利益", "unit": "yen"},
    "rd_ratio": {"label": "研究開発費率", "unit": "pct"},
}
# 業界の数字として出さない指標。平均年収は業界間の差より業界内のばらつきのほうが大きく、
# 「この業界は年収が高い」と読ませてしまうため（README「4. 読むときの注意」）
HIDDEN_METRICS = {"avg_salary"}
METRIC_ORDER = ["revenue", "employee_count", "cagr", "emp_cagr", "equity_ratio", "profit_margin", "rev_per_emp", "profit_per_emp", "rd_ratio"]


def database_url() -> Optional[str]:
    return os.environ.get("DATABASE_URL") or os.environ.get("APP_DATABASE_URL") or None


def _num(v: Any) -> Optional[float]:
    return None if v is None else float(v)  # Decimal → float（NULL は None のまま）


def fetch_dataset(conn: Any) -> dict[str, Any]:
    """接続（conn.execute(sql, params).fetchall() が使えるもの）から6業界ぶんを読む。"""
    axes = conn.execute(
        "SELECT a.code, a.name, a.stability_score, a.growth_score, a.stability_n, a.growth_n "
        "FROM industry_axes a ORDER BY a.code"
    ).fetchall()
    texts = {r[0]: (r[1], r[2]) for r in conn.execute("SELECT code, definition, plain_summary FROM sub_industries").fetchall()}
    counts = {r[0]: r[1] for r in conn.execute(
        "SELECT sub_industry, count(*) FROM companies WHERE sub_industry IS NOT NULL GROUP BY sub_industry").fetchall()}
    metrics: dict[str, list] = {}
    for code, metric, median, p25, p75, n in conn.execute(
        "SELECT sub_industry, metric, median, p25, p75, company_count FROM sub_industry_metrics WHERE kind = 'raw'"
    ).fetchall():
        metrics.setdefault(code, []).append((metric, median, p25, p75, n))
    trend: dict[str, dict[str, list]] = {}
    for code, metric, fy, median, p25, p75, n in conn.execute(
        "SELECT sub_industry, metric, fiscal_year, median, p25, p75, company_count FROM industry_trend "
        "ORDER BY sub_industry, metric, fiscal_year"
    ).fetchall():
        trend.setdefault(code, {}).setdefault(metric, []).append(
            {"fy": int(fy), "median": _num(median), "p25": _num(p25), "p75": _num(p75), "n": n})

    industries = []
    for code, name, stab, grow, stab_n, grow_n in axes:
        definition, summary = texts.get(code, (None, None))
        ms = []
        for metric, median, p25, p75, n in sorted(metrics.get(code, []), key=lambda m: METRIC_ORDER.index(m[0]) if m[0] in METRIC_ORDER else 99):
            info = METRIC_INFO.get(metric, {"label": metric, "unit": "raw"})
            ms.append({"key": metric, "label": info["label"], "unit": info["unit"],
                       "median": _num(median), "p25": _num(p25), "p75": _num(p75), "n": n})
        industries.append({
            "id": code, "name": name, "companyCount": counts.get(code),
            "definition": definition, "summary": summary,
            "stability": _num(stab), "growth": _num(grow), "stabilityN": stab_n, "growthN": grow_n,
            "metrics": ms, "trend": trend.get(code, {}),
        })
    return {"industries": industries, "mode": "db", "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def load_from_db() -> Optional[dict[str, Any]]:
    """DBから読む。接続文字列が無い・つながらない・形が想定外のときは None（呼び出し側が控えに切り替える）。"""
    url = database_url()
    if not url:
        return None
    try:
        import psycopg  # 遅延 import：DBを使わない環境（テストなど）で入っていなくてもよい

        with psycopg.connect(url, connect_timeout=CONNECT_TIMEOUT) as conn:
            conn.read_only = True
            ds = fetch_dataset(conn)
        if len(ds["industries"]) < 1 or any(i["stability"] is None or i["growth"] is None for i in ds["industries"]):
            log.warning("industry_axes の中身が想定と違うため、DBの値は使いません")
            return None
        return ds
    except Exception as e:  # 接続文字列が混ざらないよう、種類だけ記録する
        log.warning("DBに接続できません（%s）。保存済みの控えを使います", type(e).__name__)
        return None
