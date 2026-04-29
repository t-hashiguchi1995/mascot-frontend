#!/usr/bin/env bash
# PreToolUse hook: `git add .` / `-A` / `--all` をブロック
# ファイル名を明示してステージングするよう強制する。
# 意図しない変更・デバッグコード・シークレットの混入を防ぐ。
# Exit code 0 = allow, exit code 2 = block.

set -euo pipefail

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
TOOL=$(echo "$INPUT" | jq -r '.tool_name // empty')

[[ "$TOOL" != "Bash" ]] && exit 0
[ -z "$COMMAND" ] && exit 0

# git add . / -A / --all のみブロック（コマンド先頭または区切り文字後のみ対象）
# コミットメッセージ内の "git add ." テキストに誤反応しないよう先頭/区切りに限定する
if echo "$COMMAND" | grep -qE '(^|&&|;|\|\|)[[:space:]]*git[[:space:]]+add(\s+[^[:space:]]+)*\s+(\.|-A|--all)(\s|$)'; then
  cat >&2 <<'ERRMSG'
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚫 実行ブロック: 一括 git add の禁止
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
理由     : `git add .` / `-A` / `--all` はすべての変更を一括ステージングします。
           意図しない変更・デバッグコード・シークレットが混入するリスクがあります。
対処方法 : ファイルを明示してステージングしてください。
           例: git add path/to/file.py
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ERRMSG
  exit 2
fi

exit 0
