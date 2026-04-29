#!/usr/bin/env bash
# post-coverage-hint.sh
# backend/src/ の実装ファイル編集後にカバレッジ確認を促す（テストファイルは除外）

input="$(cat)"
file_path="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"

[ -z "$file_path" ] && exit 0

# backend/src/ 配下の .py ファイルのみ対象（tests/ は除外）
if ! echo "$file_path" | grep -qE '/backend/src/.*\.py$'; then
  exit 0
fi

filename="$(basename "$file_path")"
test_candidate="$(git rev-parse --show-toplevel 2>/dev/null)/backend/tests/test_${filename}"

if [ ! -f "$test_candidate" ]; then
  msg="📊 カバレッジ確認: ${filename} を変更しました。
対応するテストファイル（tests/test_${filename}）が見つかりません。
uv run pytest --cov=src --cov-fail-under=80 でカバレッジが80%以上を維持しているか確認してください。"
else
  msg="📊 カバレッジ確認: ${filename} を変更しました。
uv run pytest --cov=src --cov-fail-under=80 でカバレッジが80%以上を維持しているか確認してください。"
fi

jq -Rn --arg msg "$msg" '{
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: $msg
  }
}'
