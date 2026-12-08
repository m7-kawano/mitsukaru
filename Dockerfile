# 公開用（Render など）。画面を組み立てて、FastAPI から一緒に配信する。

# 1段目：画面（React）を組み立てる
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2段目：サーバー（FastAPI）
FROM python:3.12-slim
WORKDIR /app/backend
COPY backend/requirements.txt ./
# tzdata：Asia/Tokyo の時刻を扱うため（slim イメージには入っていないことがある）
RUN pip install --no-cache-dir -r requirements.txt tzdata
COPY backend/ ./
COPY --from=frontend /app/frontend/dist /app/frontend/dist

ENV MITSUKARU_COOKIE_SECURE=1
# Render は PORT という環境変数で待ち受けポートを指定してくる
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers --forwarded-allow-ips='*'"]
