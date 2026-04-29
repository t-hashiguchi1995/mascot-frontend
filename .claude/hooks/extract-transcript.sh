#!/usr/bin/env bash
# extract-transcript.sh
#
# SessionEnd フック: 会話履歴を人間が読めるMarkdownとして保存する。
#
# 設計方針:
#   - Claude を呼び出さない → --dangerously-skip-permissions 不使用
#   - 自動でターミナルを開かない → osascript 不使用（WSL非対応のため）
#   - 自動でCLAUDE.mdを変更しない → 人間がレビューして手動反映する
#   - ログをファイルに書き出すだけ → シンプルで壊れにくい

set -euo pipefail

if [ "${EXTRACT_TRANSCRIPT_RUNNING:-}" = "1" ]; then
    exit 0
fi
export EXTRACT_TRANSCRIPT_RUNNING=1

HOOK_INPUT=$(cat)

TRANSCRIPT_PATH=$(echo "$HOOK_INPUT" | jq -r '.transcript_path // empty')
if [ -z "$TRANSCRIPT_PATH" ]; then
    exit 0
fi

TRANSCRIPT_PATH="${TRANSCRIPT_PATH/#\~/$HOME}"

if [ ! -f "$TRANSCRIPT_PATH" ]; then
    exit 0
fi

HUMAN_TURNS=$(jq -r 'select(.type == "user") | .message.content' "$TRANSCRIPT_PATH" 2>/dev/null | grep -c . || true)
if [ "$HUMAN_TURNS" -eq 0 ]; then
    exit 0
fi

LOG_DIR="$HOME/.claude/session-logs"
mkdir -p "$LOG_DIR"

TIMESTAMP=$(date +%Y%m%d-%H%M%S)
SESSION_ID=$(echo "$HOOK_INPUT" | jq -r '.session_id // "unknown"' | cut -c1-8)
CWD=$(echo "$HOOK_INPUT" | jq -r '.cwd // "unknown"')
PROJECT=$(basename "$CWD")

LOG_FILE="$LOG_DIR/${TIMESTAMP}-${PROJECT}-${SESSION_ID}.md"

{
    echo "# Session Log: ${TIMESTAMP}"
    echo ""
    echo "**Project**: \`${CWD}\`"
    echo "**Session ID**: \`${SESSION_ID}\`"
    echo "**Generated**: ${TIMESTAMP}"
    echo ""
    echo "---"
    echo ""
    echo "## 会話サマリー"
    echo ""
    echo "> このファイルは SessionEnd フックが自動生成しました。"
    echo "> CLAUDE.md に追記すべき内容があれば手動で反映してください。"
    echo "> または次回セッションで \`/suggest-claude-md\` を実行してください。"
    echo ""
    echo "## ユーザーの指示一覧"
    echo ""
    jq -r '
        select(.type == "user") |
        .message.content |
        if type == "string" then .
        elif type == "array" then
            map(select(.type == "text") | .text) | join("\n")
        else empty
        end |
        select(length > 0) |
        gsub("^\\s+|\\s+$"; "")
    ' "$TRANSCRIPT_PATH" 2>/dev/null | while IFS= read -r line; do
        if [ -n "$line" ]; then
            echo "- ${line:0:200}"
        fi
    done
    echo ""
    echo "---"
    echo ""
    echo "## 最後のアシスタント返答（先頭500文字）"
    echo ""
    LAST_ASSISTANT=$(jq -r '
        select(.type == "assistant") |
        .message.content |
        if type == "string" then .
        elif type == "array" then
            map(select(.type == "text") | .text) | join("\n")
        else empty
        end |
        select(length > 0)
    ' "$TRANSCRIPT_PATH" 2>/dev/null | tail -1)
    if [ -n "$LAST_ASSISTANT" ]; then
        echo "${LAST_ASSISTANT:0:500}"
        if [ "${#LAST_ASSISTANT}" -gt 500 ]; then
            echo "..."
        fi
    else
        echo "（取得できませんでした）"
    fi
    echo ""
    echo "---"
    echo ""
    echo "## CLAUDE.md への追記候補メモ"
    echo ""
    echo "<!-- このセクションに手動でメモを追記してください -->"
    echo ""
} > "$LOG_FILE" 2>/dev/null

if [ ! -s "$LOG_FILE" ] || [ "$(wc -c < "$LOG_FILE")" -lt 100 ]; then
    rm -f "$LOG_FILE"
fi
