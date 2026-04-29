#!/usr/bin/env bash
# 無限ループ防止: 環境変数チェック（Claude Code が自動セット）
[ "${stop_hook_active:-}" = "true" ] && exit 0

# サーキットブレーカー: 連続失敗カウンター（失敗時のみ増分、成功時リセット）
# Phase 1-B 修正: カウンターをテスト実行前ではなく失敗確定後に増分することで
# 「2回失敗→3回目成功」でも誤バイパスしないロジックに修正
PROJECT_HASH="$(git rev-parse --show-toplevel 2>/dev/null | md5sum | cut -c1-8)"
COUNTER_FILE="/tmp/.claude-stop-gate-${PROJECT_HASH}"
MAX_CONSECUTIVE_FAILURES=3

ROOT="$(git rev-parse --show-toplevel)"
failed=0

# Python テスト
if [ -d "$ROOT/backend" ]; then
  py_fail=$(cd "$ROOT/backend" && uv run pytest --tb=no -q 2>&1 | grep -c "FAILED" || true)
  [ "$py_fail" -gt 0 ] && echo "Python テスト失敗: ${py_fail}件" >&2 && failed=1
fi

# TypeScript テスト
if [ -d "$ROOT/frontend" ]; then
  ts_fail=$(cd "$ROOT/frontend" && npx vitest run 2>&1 | grep -c " FAIL " || true)
  [ "$ts_fail" -gt 0 ] && echo "TypeScript テスト失敗: ${ts_fail}件" >&2 && failed=1
fi

# ── Hurl API E2E テスト（バックエンド起動中の場合のみ）──
if [ -d "$ROOT/tests/api" ]; then
  if curl -sf "http://localhost:8000/health" >/dev/null 2>&1; then
    hurl_fail=$(hurl --test --variable base_url=http://localhost:8000 \
      "$ROOT/tests/api/" 2>&1 | grep -cE "^error" || true)
    if [ "$hurl_fail" -gt 0 ]; then
      echo "API E2E 失敗: ${hurl_fail}件。hurl --test tests/api/ で確認してください。" >&2
      failed=1
    fi
  else
    echo "  INFO: バックエンド未起動のため Hurl E2E をスキップ" >&2
  fi
fi

# ── Playwright E2E テスト（e2e/ ディレクトリと test:e2e スクリプトが存在する場合のみ）──
# 重要: playwright.config.ts の webServer.reuseExistingServer: true により
# Playwright が dev server を自律的に起動・管理するため、
# curl による起動確認ガードは不要かつ有害（常にスキップされる原因になる）。
if [ -d "$ROOT/frontend/e2e" ] && \
   grep -q '"test:e2e"' "$ROOT/frontend/package.json" 2>/dev/null; then
  e2e_out=$(cd "$ROOT/frontend" && \
    npx playwright test --reporter=line 2>&1 || true)
  e2e_fail=$(echo "$e2e_out" | grep -c " failed" || true)
  if [ "$e2e_fail" -gt 0 ]; then
    echo "Playwright E2E 失敗: ${e2e_fail}件。npm run test:e2e で確認してください。" >&2
    failed=1
  fi
fi

if [ "$failed" -gt 0 ]; then
  # 失敗時: カウンター増分
  consecutive=0
  if [ -f "$COUNTER_FILE" ]; then
    consecutive=$(cat "$COUNTER_FILE" 2>/dev/null || echo 0)
  fi
  consecutive=$((consecutive + 1))
  echo "$consecutive" > "$COUNTER_FILE"

  if [ "$consecutive" -ge "$MAX_CONSECUTIVE_FAILURES" ]; then
    # サーキットブレーカー発動: ブロックを解除して警告を返す
    echo "WARNING: テストが${MAX_CONSECUTIVE_FAILURES}回連続失敗。stop-gate を一時的にバイパスします。手動でテストを確認してください。" >&2
    rm -f "$COUNTER_FILE"
    jq -n --argjson n "$MAX_CONSECUTIVE_FAILURES" '{
      hookSpecificOutput: {
        hookEventName: "Stop",
        additionalContext: ("[CIRCUIT BREAKER] テストが\($n)回連続失敗しました。stop-gate を一時的にバイパスします。手動で `uv run pytest` / `npx vitest run` を実行して確認してください。")
      }
    }'
    exit 0
  fi

  echo "完了ブロック: テスト失敗があります（連続${consecutive}/${MAX_CONSECUTIVE_FAILURES}回）。修正してから再実行してください。" >&2
  exit 2
fi

# テスト成功時はカウンターをリセット
rm -f "$COUNTER_FILE"

# PR_DESCRIPTION.md が存在する場合のみ品質ゲートを実行（Ralphループ用）
# 通常セッションでは PR_DESCRIPTION.md を作成しないため、このブロックはスキップされる。
# finish-issue.md の step 2.5 で常に明示的に pre-finish-gate.sh を呼び出すため、
# 品質ゲートとしての役割は維持される（ADR-022 参照）。
if [ -f "$ROOT/PR_DESCRIPTION.md" ] && [ -f "$ROOT/.claude/hooks/pre-finish-gate.sh" ]; then
  bash "$ROOT/.claude/hooks/pre-finish-gate.sh"
  exit $?
fi
