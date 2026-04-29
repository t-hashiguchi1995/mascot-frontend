#!/usr/bin/env bash
# Conventional Commits 形式チェック（警告のみ、ブロックなし）
# 対象: git commit を含む Bash ToolUse の PostToolUse

set -euo pipefail

# git commit コマンドでなければスキップ
INPUT=$(cat /dev/stdin 2>/dev/null || true)
TOOL_INPUT=$(echo "$INPUT" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('tool_input',{}).get('command',''))" 2>/dev/null || true)

if ! echo "$TOOL_INPUT" | grep -q "git commit"; then
  exit 0
fi

# 最新コミットのメッセージを取得
MSG=$(git log -1 --pretty=%s 2>/dev/null || true)
if [ -z "$MSG" ]; then
  exit 0
fi

# Conventional Commits パターン
PATTERN='^(feat|fix|chore|docs|test|refactor|ci|style|perf|build|revert)(\(.+\))?!?:'
if echo "$MSG" | grep -qE "$PATTERN"; then
  exit 0
fi

# 警告のみ出力（exit 0 で続行）
cat >&2 <<EOF
⚠️  Conventional Commits 形式ではありません: "${MSG}"
推奨形式: <type>(<scope>): <description>
  type: feat | fix | chore | docs | test | refactor | ci | style | perf | build | revert
  例: feat(auth): ログイン機能を追加
      fix: null ポインタ例外を修正
Release Please は Conventional Commits からバージョンを自動判定します。
EOF

exit 0
