# ミツカル（仮称）

エントリー前の就活生が「自分に合う業界」を短時間で判断するためのWebアプリです。
2問（安定志向・成長志向）の診断の結果と、EDINET（有価証券報告書）から集計した6業界（計698社）の特徴を掛け合わせて、相性の高い順に紹介します。

> マッチングは**業界単位**です（企業単位の機能は今回は含みません）。業界の6軸の特徴は暫定値で、年収・利益率などの数字は集計データが届くまで「準備中」と表示されます。

```
.
├── dev.sh                  バックエンドとフロントエンドをまとめて起動
├── frontend/               React + TypeScript + Tailwind CSS + Recharts（Vite）
│   └── src/
│       ├── api.ts          サーバーとの通信と型
│       ├── ui.tsx          共通のUI部品
│       └── App.tsx         画面と状態管理
└── backend/                Python（FastAPI）
    ├── app/
    │   ├── main.py         API の入口
    │   ├── catalog.py      業界データの読み込み
    │   ├── scoring.py      診断・相性スコア
    │   ├── store.py        保存（SQLite・匿名ID・自動削除）
    │   ├── schemas.py      データの形
    │   └── data/           industries.json（6業界）/ meta.json（診断の軸・質問）
    ├── tests/              自動テスト（pytest）
    └── requirements.txt
```

## 起動方法

```bash
./dev.sh          # → http://localhost:5173 を開く（Ctrl+C で両方止まる）
```

### テスト

```bash
cd backend && .venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest
```

## 業界データ（Neon PostgreSQL）につなぐ

業界の数字・スコア・解説文は、先輩が作ったDB（Neon PostgreSQL）から**読むだけ**で取得します。

1. `backend/.env.example` を `backend/.env` にコピーし、`DATABASE_URL=...`（接続文字列）を書く。
   **接続文字列はGitHub・チャット・スクリーンショットに貼らない**（`.env` は `.gitignore` 済み）。
2. 確認：`cd backend && .venv/bin/python scripts/check_db.py`（Windows: `.venv\Scripts\python scripts\check_db.py`）
3. 起動すると、画面下・業界ページに「出典: 金融庁 EDINET」が出ます。

データの優先順位：**DB → `backend/app/data/db_snapshot.json`（保存済みの控え）→ 概算値**。
会場のネットが不安なときは、前日までにDBにつながる環境で `scripts/export_snapshot.py` を1回実行して控えを作り、そのPCに置いておけば、ネットなしで本物の数字で動きます。
どれを使っているかは `/api/health` の `dataMode`（`db` / `snapshot` / `provisional`）と、画面の出典表示でわかります。

`backend/app/data/industries.json` は、人が書いた紹介文（向いている人・注意点など）と、DBにも控えにもつながらないときの概算値です。

## しくみ

### 相性スコア（`backend/app/scoring.py`）

軸は**安定性・成長性の2つだけ**（DBの `industry_axes`）。あなたの希望（1〜5）と業界スコアの**ユークリッド距離**が近いほど相性が高い（重み付け加算はしない）。

```
相性% = max(0, round(100 × (1 − 距離 / 3.5)))      ※3.5 = 固定の分母（6業界のスコアが収まる範囲に合わせた目安。以前は √32 = 5.657 で、相性%が72〜91%に固まり差が見えなかったため変更。順位は変わらない。6業界内の相対値にはしない）
```

- 年収は軸にしない（業界間の差が業界内のばらつきより小さい）
- **同着**：距離の差が0.05以下なら順位を断言せず「同着」と表示
- **近い業界なし**：1位でも相性50%未満なら「志向に近い業界が見つかりませんでした」
- **差が小さい**：6業界の相性の幅が15ポイント以内なら、順位より軸の差を見るよう案内

※ 2026年12月8日：デモ公開版を更新しました
