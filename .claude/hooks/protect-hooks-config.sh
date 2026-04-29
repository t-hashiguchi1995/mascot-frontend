#!/usr/bin/env bash
# Pre-Tool-Use: .claude/settings.json の hooks セクションをエージェント改変から保護
# 責務: エージェントが hooks を無効化してガードレール全体をバイパスすることを防ぐ
# permissions セクションの変更は許可する（正当な用途がある）
# Phase 3-B 実装

input="$(cat)"
tool_name="$(jq -r '.tool_name // empty' <<< "$input")"
file_path="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"
new_content="$(jq -r '.tool_input.new_content // .tool_input.new_string // empty' <<< "$input")"

# Write/Edit/MultiEdit で settings.json を対象とする場合のみチェック
if [[ "$tool_name" != "Write" && "$tool_name" != "Edit" && "$tool_name" != "MultiEdit" ]]; then
  exit 0
fi

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || echo ".")"
SETTINGS_FILE="${ROOT}/.claude/settings.json"

# ターゲットが settings.json でなければスルー
case "$file_path" in
  */.claude/settings.json|.claude/settings.json) ;;
  *) exit 0 ;;
esac

# 現在の hooks セクションを取得
if [ ! -f "$SETTINGS_FILE" ]; then
  exit 0
fi

current_hooks="$(jq -c '.hooks // {}' "$SETTINGS_FILE" 2>/dev/null)"

# Write の場合: new_content 全体が新しいファイル内容
# Edit の場合: new_content は新しい文字列（パッチ後の内容ではなく差分の一部）
# → どちらも new_content に hooks セクションが含まれているか確認する
if [ -z "$new_content" ]; then
  exit 0
fi

# new_content が有効な JSON かチェック
if ! echo "$new_content" | jq . > /dev/null 2>&1; then
  # JSON でない（Edit の部分文字列など）: hooks キーワードが含まれるか簡易チェック
  if echo "$new_content" | grep -q '"hooks"'; then
    echo "[protect-hooks] settings.json の hooks セクション変更を検出しました。" >&2
    echo "[protect-hooks] hooks セクションの変更はブロックされます。permissions セクションのみ変更可能です。" >&2
    jq -n '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        additionalContext: ".claude/settings.json の hooks セクションはエージェントによる変更が禁止されています。permissions セクションのみ変更してください。"
      }
    }'
    exit 2
  fi
  exit 0
fi

# Write の場合: 完全な JSON → hooks セクションを比較
new_hooks="$(echo "$new_content" | jq -c '.hooks // {}' 2>/dev/null)"

if [ "$current_hooks" != "$new_hooks" ]; then
  echo "[protect-hooks] settings.json の hooks セクション変更を検出しました。" >&2
  echo "[protect-hooks] hooks セクションの変更はブロックされます。permissions セクションのみ変更可能です。" >&2
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: ".claude/settings.json の hooks セクションはエージェントによる変更が禁止されています。permissions セクションのみ変更してください。"
    }
  }'
  exit 2
fi

exit 0
