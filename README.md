# ミツカル（仮称）

エントリー前の就活生が「自分に合う業界」を短時間で判断するためのWebアプリです。
8問の価値観診断の結果と、EDINET（有価証券報告書）から集計した6業界（計698社）の特徴を掛け合わせて、相性の高い順に紹介します。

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

## 業界データの差し替え方

`backend/app/data/industries.json` を書き換えるだけで、画面とスコアに反映されます。

| 項目 | 内容 |
|---|---|
| `traits` | 6軸（安定志向・挑戦志向・専門性・協調性・成果志向・自由度）の特徴 0〜100。**暫定値**。相性スコアの計算に使う |
| `numbers` | 売上の伸び・従業員数の伸び・自己資本比率・平均年収・営業利益率。`null` なら画面に「準備中」と出る |
| `feature` / `fit` / `caution` | 業界の特徴・向いている人・注意点の文章 |
| `highlights` | 6業界の比較で目立つ点（タグで表示） |

平均年収と営業利益率は業界内のばらつきが大きいため、相性スコアには使わず「参考情報（ばらつきが大きい）」として表示します。

## しくみ

### 相性スコア（`backend/app/scoring.py`）

6軸ごとに、希望より業界が足りない分はそのまま、強すぎる分は半分だけ差し引く。高く付けた軸ほど重く数える。

