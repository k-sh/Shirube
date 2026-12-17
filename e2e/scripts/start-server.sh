#!/usr/bin/env bash
# E2E 用にサンプルナレッジ・空のデータディレクトリを用意してバックエンドを起動する
#   bash scripts/start-server.sh        1 つのナレッジ(KNOWLEDGE_DIR1 / KNOWLEDGE_NAME1)。ポート E2E_PORT(既定 3100)
#   bash scripts/start-server.sh multi  サンプルを 2 つのナレッジに分ける(KNOWLEDGE_DIR1 / KNOWLEDGE_DIR2)。ポート E2E_MULTI_PORT(既定 3101)
#   bash scripts/start-server.sh subpath  サブパス /knowledge(BASE_PATH)で公開する。ポート E2E_SUBPATH_PORT(既定 3102)
set -euo pipefail
MODE="${1:-single}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
DIST="$ROOT/frontend/dist/frontend/browser"
if [ "$MODE" = "multi" ]; then
  WORK="$HERE/.work-multi"
elif [ "$MODE" = "subpath" ]; then
  WORK="$HERE/.work-subpath"
else
  WORK="$HERE/.work"
fi
rm -rf "$WORK"
mkdir -p "$WORK"
cd "$ROOT/backend"
npx tsx scripts/generate-samples.ts "$WORK/samples" >/dev/null
K="$WORK/samples/knowledge"

# 画面のビルド(2 つのサーバで同時に行わないよう、ディレクトリを作れた方だけが行う。もう一方はビルドが終わるまで待つ)。
# ビルドに失敗したら set -e で終わる(待っている側はロックが外れてから自分でビルドし直し、同じく失敗して終わる)。
# 強制終了で残ったロックは 10 分で諦める(.build-lock を消せば直る)
LOCK="$HERE/.build-lock"
for _ in $(seq 600); do
  if mkdir "$LOCK" 2>/dev/null; then
    LOCKED=1
    break
  fi
  sleep 1
done
if [ "${LOCKED:-0}" != "1" ]; then
  echo "画面のビルドのロック $LOCK が外れません(前の実行が強制終了した場合は消してください)" >&2
  exit 1
fi
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT
# 再ビルドの指定(E2E_REBUILD=1)は、同じ実行(E2E_BUILD_ID)の中で 1 回だけ行う。
# 先にロックを取ったサーバがビルドして識別子を書き、もう一方はロックが外れてから識別子が同じならビルドしない
MARK="$HERE/.build-id"
BUILD_ID="${E2E_BUILD_ID:-$$-$RANDOM}"
if [ ! -f "$DIST/index.html" ] || { [ "${E2E_REBUILD:-0}" = "1" ] && [ "$(cat "$MARK" 2>/dev/null || true)" != "$BUILD_ID" ]; }; then
  (cd "$ROOT/frontend" && npx ng build >/dev/null)
  printf '%s' "$BUILD_ID" >"$MARK"
fi
rmdir "$LOCK"
trap - EXIT

if [ "$MODE" = "multi" ]; then
  # ナレッジの外(別のナレッジ)を指す相対リンク(同じナレッジの中に収まることの確認用)
  printf '# 他のナレッジへ\n\n- [system1 の運用手順](../system1/運用手順.md)\n- [同じナレッジの FAQ](FAQ.md)\n' >"$K/system2/他のナレッジへ.md"
  export PORT="${E2E_MULTI_PORT:-3101}"
  export KNOWLEDGE_DIR1="$K/system1"
  export KNOWLEDGE_NAME1=system1
  # 原本のフロントマター(original: system1/…)は原本ディレクトリの直下からのパスなので、system1 の原本は原本ディレクトリそのもの
  export ORIGINALS_DIR1="$WORK/samples/originals"
  export KNOWLEDGE_DIR2="$K/system2"
  export KNOWLEDGE_NAME2=system2
elif [ "$MODE" = "subpath" ]; then
  export PORT="${E2E_SUBPATH_PORT:-3102}"
  export BASE_PATH=/knowledge
  export KNOWLEDGE_DIR1="$K"
  export KNOWLEDGE_NAME1=default
  export ORIGINALS_DIR1="$WORK/samples/originals"
else
  # ルート外を指すシンボリックリンク(セキュリティテスト用)
  ln -s "$ROOT" "$K/escape-link"
  ln -s "$ROOT/backend/package.json" "$K/manual/escape.md"
  export PORT="${E2E_PORT:-3100}"
  export KNOWLEDGE_DIR1="$K"
  export KNOWLEDGE_NAME1=default
  export ORIGINALS_DIR1="$WORK/samples/originals"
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
