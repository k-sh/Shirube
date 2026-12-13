#!/usr/bin/env bash
# E2E 用にサンプルナレッジ・空のデータディレクトリを用意してバックエンドを起動する
#   bash scripts/start-server.sh        単一のナレッジ(KNOWLEDGE_DIR)。ポート E2E_PORT(既定 3100)
#   bash scripts/start-server.sh multi  サンプルを 2 つのナレッジに分ける(KNOWLEDGE_DIRS)。ポート E2E_MULTI_PORT(既定 3101)
set -euo pipefail
MODE="${1:-single}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
DIST="$ROOT/frontend/dist/frontend/browser"
if [ "$MODE" = "multi" ]; then
  WORK="$HERE/.work-multi"
else
  WORK="$HERE/.work"
fi
rm -rf "$WORK"
mkdir -p "$WORK"
cd "$ROOT/backend"
npx tsx scripts/generate-samples.ts "$WORK/samples" >/dev/null
K="$WORK/samples/knowledge"

if [ "$MODE" = "multi" ]; then
  # ナレッジの外(別のナレッジ)を指す相対リンク(同じナレッジの中に収まることの確認用)
  printf '# 他のナレッジへ\n\n- [system1 の運用手順](../system1/運用手順.md)\n- [同じナレッジの FAQ](FAQ.md)\n' >"$K/system2/他のナレッジへ.md"
  # 画面のビルドは単一構成のサーバが行う(同時に 2 つ動かさない)。できるまで待つ
  until [ -f "$DIST/index.html" ]; do sleep 1; done
  export PORT="${E2E_MULTI_PORT:-3101}"
  export KNOWLEDGE_DIRS="system1=$K/system1,system2=$K/system2"
  # 原本のフロントマター(original: system1/…)は原本ディレクトリの直下からのパスなので、system1 の原本は原本ディレクトリそのもの
  export ORIGINALS_DIRS="system1=$WORK/samples/originals"
else
  # ルート外を指すシンボリックリンク(セキュリティテスト用)
  ln -s "$ROOT" "$K/escape-link"
  ln -s "$ROOT/backend/package.json" "$K/manual/escape.md"
  if [ ! -f "$DIST/index.html" ] || [ "${E2E_REBUILD:-0}" = "1" ]; then
    (cd "$ROOT/frontend" && npx ng build >/dev/null)
  fi
  export PORT="${E2E_PORT:-3100}"
  export KNOWLEDGE_DIR="$K"
  export ORIGINALS_DIR="$WORK/samples/originals"
fi

export HOST=127.0.0.1
export DATA_DIR="$WORK/data"
export FRONTEND_DIST="$DIST"
export ALLOW_MOCK_AGENT=1
export AGENT_RUNNER=mock
export INITIAL_ADMIN_USERNAME=admin
export INITIAL_ADMIN_PASSWORD="${E2E_ADMIN_PASSWORD:-AdminPass123}"
export LOGIN_RATE_LIMIT=1000
export JWT_SECRET=e2e-secret-e2e-secret-e2e-secret-e2e
exec npx tsx src/index.ts
