#!/usr/bin/env bash
# PostToolUse hook: ツール呼び出しを日付別 JSONL に記録する
# 出力先: docs/logs/audit/YYYY-MM-DD.jsonl
# 記録対象: Bash, Write/Edit, WebFetch, Agent
# 記録しない: ファイル内容, stdout/stderr, Read/Grep/Glob
# ロギング失敗は無視（exit 0）— 監査は可観測性であり強制ではない

set -u

INPUT=$(cat)
command -v jq >/dev/null 2>&1 || exit 0

TOOL=$(echo "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null || true)
SESSION=$(echo "$INPUT" | jq -r '.session_id // empty' 2>/dev/null || true)
[ -z "$TOOL" ] && exit 0

case "$TOOL" in
  Bash)
    SUMMARY=$(echo "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null || true)
    ;;
  Edit|Write|MultiEdit)
    SUMMARY=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty' 2>/dev/null || true)
    ;;
  WebFetch)
    SUMMARY=$(echo "$INPUT" | jq -r '.tool_input.url // empty' 2>/dev/null || true)
    ;;
  Agent)
    SUMMARY=$(echo "$INPUT" | jq -r '(.tool_input.subagent_type // "general-purpose") + ": " + (.tool_input.description // "")' 2>/dev/null || true)
    ;;
  *)
    exit 0
    ;;
esac

[ -z "$SUMMARY" ] && exit 0

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || echo ".")"
LOG_DIR="$ROOT/docs/logs/audit"
LOG_FILE="$LOG_DIR/$(date -u +%Y-%m-%d).jsonl"

mkdir -p "$LOG_DIR" 2>/dev/null || true

TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
jq -cn \
  --arg ts "$TS" \
  --arg tool "$TOOL" \
  --arg input "$SUMMARY" \
  --arg session "$SESSION" \
  '{ts: $ts, tool: $tool, status: "allowed", input: $input, session: $session}' \
  >> "$LOG_FILE" 2>/dev/null || true

exit 0
