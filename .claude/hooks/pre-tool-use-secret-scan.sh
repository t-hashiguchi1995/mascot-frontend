#!/usr/bin/env bash
# Pre-Tool-Use: シークレット値の漏洩防止スキャン
# 責務: ツール引数に含まれるシークレットパターンを検出して実行を停止する
# （ファイルパス保護は protect-config.sh が担当）
# Phase 1-A: Claude Code の secretScanner.ts に基づきパターンを拡充

input="$(cat)"
tool_name="$(jq -r '.tool_name // empty' <<< "$input")"
command_str="$(jq -r '.tool_input.command // empty' <<< "$input")"
content="$(jq -r '.tool_input.new_content // .tool_input.new_string // empty' <<< "$input")"
file_path="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"

# スキャン対象を結合
scan_target="${command_str}
${content}
${file_path}"

[ -z "$(echo "$scan_target" | tr -d '[:space:]')" ] && exit 0

declare -A patterns
# --- AI API Keys ---
patterns["Anthropic/OpenAI APIキー (sk-)"]='sk-[A-Za-z0-9_-]{8,}'
# --- VCS ---
patterns["GitHub PAT (ghp_)"]='ghp_[A-Za-z0-9]{36}'
patterns["GitHub Server Token (ghs_)"]='ghs_[A-Za-z0-9]{36}'
patterns["GitHub OAuth Token (gho_)"]='gho_[A-Za-z0-9]{36}'
patterns["GitHub App User Token (ghu_)"]='ghu_[A-Za-z0-9]{36}'
patterns["GitHub Fine-grained PAT"]='github_pat_[A-Za-z0-9_]{82}'
patterns["GitLab PAT (glpat-)"]='glpat-[A-Za-z0-9_-]{20}'
# --- クラウドプロバイダ ---
patterns["AWS Access Key (AKIA)"]='AKIA[0-9A-Z]{16}'
patterns["AWS Temporary Key (ASIA)"]='ASIA[0-9A-Z]{16}'
# --- 通信 ---
patterns["Slack Bot Token (xoxb-)"]='xoxb-[0-9A-Za-z-]+'
patterns["Slack User Token (xoxp-)"]='xoxp-[0-9A-Za-z-]+'
# --- 開発ツール ---
patterns["npm Access Token (npm_)"]='npm_[A-Za-z0-9]{36}'
patterns["PyPI Upload Token (pypi-)"]='pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]+'
patterns["HuggingFace Token (hf_)"]='hf_[A-Za-z]{34}'
# --- 暗号鍵 ---
patterns["Private Key (BEGIN PRIVATE KEY)"]='BEGIN[A-Z ]* PRIVATE KEY'

detected_label=""
for label in "${!patterns[@]}"; do
  # -- を付けて先頭ハイフンをオプションと誤認させない
  if echo "$scan_target" | grep -qE -- "${patterns[$label]}"; then
    detected_label="$label"
    break
  fi
done

if [ -n "$detected_label" ]; then
  echo "[secret-scan] シークレットを検出しました: ${detected_label}" >&2
  echo "[secret-scan] ツール実行をブロックします。値を直書きせず、環境変数または Secret Manager を使用してください。" >&2
  msg="シークレットを検出したためブロックしました。検出パターン: ${detected_label} / 値を直書きせず、環境変数または Secret Manager を使用してください。"
  jq -n --arg msg "$msg" '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$msg}}'
  exit 2
fi

exit 0
