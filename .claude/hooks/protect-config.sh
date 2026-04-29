#!/usr/bin/env bash
input="$(cat)"
file="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"
content="$(jq -r '.tool_input.new_content // empty' <<< "$input")"

[ -z "$file" ] && exit 0

# 1. 設定ファイル保護
protected="pyproject.toml biome.json tsconfig.json lefthook.yml .tflint.hcl audit.jsonl"
for p in $protected; do
  case "$file" in *$p*)
    echo "BLOCKED: $file は設定ファイルです。コードを修正してください。" >&2
    exit 2 ;;
  esac
done

# 2. シークレット検出
patterns=(
  'AIza[0-9A-Za-z\-_]{35}'
  'ya29\.[0-9A-Za-z\-_]+'
  'PRIVATE KEY'
  'password[[:space:]]*=[[:space:]]*"[^{][^"]{4,}"'
  'secret[[:space:]]*=[[:space:]]*"[^{][^"]{4,}"'
)
for pattern in "${patterns[@]}"; do
  if echo "$content" | grep -qE "$pattern"; then
    echo "BLOCKED: シークレットの直書きを検出しました。GCP Secret Manager を使ってください。(ADR-002参照)" >&2
    exit 2
  fi
done

# 3. prevent_destroy の削除防止
if [[ "$file" == *.tf ]] && grep -q "prevent_destroy" "$file" 2>/dev/null; then
  if ! echo "$content" | grep -q "prevent_destroy"; then
    echo "BLOCKED: prevent_destroy の削除は禁止です。(ADR-001参照)" >&2
    exit 2
  fi
fi