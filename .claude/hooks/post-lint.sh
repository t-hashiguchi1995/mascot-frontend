#!/usr/bin/env bash
set -euo pipefail

input="$(cat)"
file="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"
[ -z "$file" ] && exit 0

feedback=""

case "$file" in
  *.py)
    cd "$(git rev-parse --show-toplevel)/backend"
    uv run ruff format "$file" >/dev/null 2>&1 || true
    uv run ruff check --fix "$file" >/dev/null 2>&1 || true
    raw="$(uv run ruff check "$file" 2>&1 | head -20)"
    if [ -n "$raw" ]; then
      feedback="$raw"
      # S ルール（セキュリティ）違反の場合
      if echo "$raw" | grep -qE 'S[0-9]+'; then
        feedback+="

WHY: ADR-002参照 (docs/adr/ADR-002-secret-manager.md)
FIX: ハードコードされた認証情報・シークレットは GCP Secret Manager 経由で管理すること。
     環境変数は dotenvx で管理し、os.environ 経由で取得すること（ADR-002）。
EXAMPLE:
  Bad:  API_KEY = \"sk-xxxxx\"
  Good: API_KEY = os.environ[\"API_KEY\"]  # dotenvx → Secret Manager 経由"
      fi
      # E ルール（フォーマット）違反の場合
      if echo "$raw" | grep -qE 'E[0-9]+'; then
        feedback+="

FIX: ruff format で自動修正可能です。手動修正は不要です。"
      fi
    fi
    # bandit セキュリティスキャン（HIGH/MEDIUM のみ）
    bandit_out="$(uv run bandit -r "$file" -ll --quiet 2>&1 | head -20 || true)"
    if [ -n "$bandit_out" ]; then
      feedback+="
[bandit] ${bandit_out}

WHY: ADR-002参照 — 実行時セキュリティリスク（SQL インジェクション・コマンドインジェクション等）
FIX: bandit のルール番号で検索し、該当箇所を修正してください。
     詳細: https://bandit.readthedocs.io/en/latest/plugins/"
    fi
    # アーキテクチャ境界チェック（routers/ 配下のみ、ast-grep 使用）
    if echo "$file" | grep -q "backend/src/routers/"; then
      if command -v ast-grep >/dev/null 2>&1; then
        ROOT="$(git rev-parse --show-toplevel)"
        boundary_out=$(ast-grep scan \
          --rule "$ROOT/.claude/linting-rules/routers-boundary.yml" \
          "$file" 2>&1 || true)
        if [ -n "$boundary_out" ]; then
          feedback+="
${boundary_out}"
        fi
      else
        echo "  WARN: ast-grep が未インストールのため境界リントをスキップ" >&2
      fi
    fi
    ;;

  *.ts|*.tsx|*.js|*.jsx)
    cd "$(git rev-parse --show-toplevel)/frontend"
    npx biome format --write "$file" >/dev/null 2>&1 || true
    npx oxlint --fix "$file" >/dev/null 2>&1 || true
    # --deny フラグは oxlint.json の rules から読み込まれるため不要
    raw="$(npx oxlint "$file" 2>&1 | head -20)"
    if [ -n "$raw" ]; then
      feedback="$raw"
      # no-explicit-any 違反の場合
      if echo "$raw" | grep -qi "no-explicit-any\|explicit.*any"; then
        feedback+="

WHY: ADR-012参照 (docs/adr/ADR-012-ai-code-antipattern-detection.md)
FIX: any 型は unknown + 型ガードに置き換えること。
     型が不明な場合は unknown を使い、使用箇所で型を絞り込む。
EXAMPLE:
  Bad:  function parse(data: any) { return data.name; }
  Good: function parse(data: unknown) { if (isUser(data)) return data.name; }"
      fi
    fi
    ;;

  *.tf|*.tfvars)
    dir="$(dirname "$file")"
    terraform fmt "$file" >/dev/null 2>&1 || true
    lint="$(tflint --chdir="$dir" 2>&1 | head -20)"
    sec="$(tfsec "$dir" --minimum-severity HIGH --no-color 2>&1 | tail -10)"
    raw="${lint}${sec}"
    if [ -n "$raw" ]; then
      feedback="$raw"
      # prevent_destroy 関連
      if echo "$raw" | grep -qi "prevent_destroy\|lifecycle"; then
        feedback+="

WHY: ADR-001参照 (docs/adr/ADR-001-prevent-destroy.md)
FIX: prevent_destroy = true を削除しないこと。本番リソースの誤削除防止のため必須。"
      fi
      # tflint / tfsec 違反
      if echo "$raw" | grep -qiE "tflint|tfsec|CKV_"; then
        feedback+="

WHY: ADR-004参照 (docs/adr/ADR-004-terraform-check-layers.md)
FIX: tflint / tfsec の警告に従い Terraform コードを修正すること。
     GCP リソースの手動変更は禁止（Terraform 経由のみ）。"
      fi
    fi
    ;;
  Dockerfile|*.dockerfile)
    raw="$(docker build --check . 2>&1 | head -20 || true)"
    # hadolint がインストール済みなら追加
    if command -v hadolint >/dev/null; then
      raw="${raw}$(hadolint "$file" 2>&1 | head -20)"
    fi
    if [ -n "$raw" ]; then
      feedback="$raw

WHY: ADR-003参照 (docs/adr/ADR-003-lefthook-dockerfile-lint.md)
FIX: hadolint の指摘に従い Dockerfile を修正すること。
     ベースイメージのタグ固定、不要パッケージの除去、マルチステージビルドの活用を推奨。
EXAMPLE:
  Bad:  FROM python:latest
  Good: FROM python:3.12-slim"
    fi
    ;;

  *) exit 0 ;;
esac

[ -z "$feedback" ] && exit 0

jq -Rn --arg msg "$feedback" '{
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: $msg
  }
}'

