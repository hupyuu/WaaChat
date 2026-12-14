#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
APP_NAME="app-waachat"
IMAGE="app-waachat:latest"
NETWORK="app-network"
PORT="${PORT:-3003}"

echo "▸ 1/3 Typecheck & Next.js build..."
pnpm typecheck
pnpm build

echo "▸ 2/3 Docker build ($IMAGE)..."
docker build -t "$IMAGE" .

echo "▸ 3/3 Start container $APP_NAME on :$PORT..."
# data 目录挂到容器 /app/data：上传文件在 data/uploads，安装向导的配置在 data/install.json
mkdir -p data/uploads
chmod 777 data 2>/dev/null || true
chmod 777 data/uploads 2>/dev/null || true
docker rm -f "$APP_NAME" >/dev/null 2>&1 || true

docker run -d \
  --name "$APP_NAME" \
  --network "$NETWORK" \
  --restart always \
  -e TZ=Asia/Shanghai \
  -p "0.0.0.0:${PORT}:3003" \
  --env-file "$(pwd)/.env.local" \
  -v "$(pwd)/data:/app/data" \
  "$IMAGE" >/dev/null

sleep 3
# 子路径部署时，健康检查要带 basePath（Next 只在 basePath 下挂路由）
BASE_PATH="$(grep -E '^NEXT_PUBLIC_BASE_PATH=' "$(pwd)/.env.local" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
BASE_PATH="${BASE_PATH%/}"
for i in $(seq 1 10); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}${BASE_PATH}/api/health" || echo 000)
  if [[ "$code" == "200" ]]; then
    echo "✓ $APP_NAME is healthy → http://127.0.0.1:${PORT}${BASE_PATH}"
    exit 0
  fi
  echo "  waiting for health (${code})..."
  sleep 2
done
echo "✗ Health check failed"
docker logs --tail 40 "$APP_NAME"
exit 1
