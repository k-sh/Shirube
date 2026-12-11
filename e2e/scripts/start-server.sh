#!/usr/bin/env bash
# E2E 用にサンプルナレッジ・空のデータディレクトリを用意してバックエンドを起動する
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WORK="$HERE/.work"
rm -rf "$WORK"
mkdir -p "$WORK"
cd "$ROOT/backend"
npx tsx scripts/generate-samples.ts "$WORK/samples" >/dev/null
# ルート外を指すシンボリックリンク(セキュリティテスト用)
ln -s "$ROOT" "$WORK/samples/knowledge/escape-link"
ln -s "$ROOT/backend/package.json" "$WORK/samples/knowledge/manual/escape.md"
if [ ! -f "$ROOT/frontend/dist/frontend/browser/index.html" ] || [ "${E2E_REBUILD:-0}" = "1" ]; then
  (cd "$ROOT/frontend" && npx ng build >/dev/null)
fi
export PORT="${E2E_PORT:-3100}"
export HOST=127.0.0.1
export DATA_DIR="$WORK/data"
export KNOWLEDGE_DIR="$WORK/samples/knowledge"
export ORIGINALS_DIR="$WORK/samples/originals"
export FRONTEND_DIST="$ROOT/frontend/dist/frontend/browser"
export ALLOW_MOCK_AGENT=1
export AGENT_RUNNER=mock
export INITIAL_ADMIN_USERNAME=admin
export INITIAL_ADMIN_PASSWORD="${E2E_ADMIN_PASSWORD:-AdminPass123}"
export LOGIN_RATE_LIMIT=1000
export JWT_SECRET=e2e-secret-e2e-secret-e2e-secret-e2e
exec npx tsx src/index.ts
