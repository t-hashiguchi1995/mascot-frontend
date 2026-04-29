#!/usr/bin/env bash
# auto-approve-gate.sh
# 【役割】
#   1. 危険なコマンドをブロック（exit 2）→ 日本語でブロック理由＋対処方法を stderr に出力
#   2. permissions.allow 未登録コマンドに日本語リスク警告を additionalContext で返す（exit 0）
#   3. permissions.allow 登録済みコマンドは何も出さず通過（exit 0）
#
# 【設計の根拠】
#   警告対象を独自定義せず settings.json の permissions.allow を単一の真実のソースとして使う。
#   「allowに未登録 = 人間が判断すべき操作」という一貫した基準を保つ。ADR-005 参照。

set -uo pipefail

# quote-aware な複合コマンド分割ライブラリを読み込む
# shellcheck disable=SC1091
source "$(dirname "${BASH_SOURCE[0]}")/lib/shell-parse.sh"

# ──────────────────────────────────────────────────────────────────────────────
# 複合コマンド分割検証
# &&, ||, |, ; で連結されたコマンドを quote-aware に分割し、各セグメントを検証する。
# 許可済みコマンド + 危険コマンド の連結によるブロック回避を防ぐ。
# 旧実装(sed)と異なり、クォート内の演算子を誤分割しない。
# ──────────────────────────────────────────────────────────────────────────────
split_and_validate_compound_command() {
  local full_command="$1"

  # quote-aware 分割（lib/shell-parse.sh の split_command_segments を使用）
  local segments_raw
  segments_raw="$(split_command_segments "$full_command")"

  # セグメント数を確認（複合コマンドでない場合はスキップ）
  local segment_count
  segment_count=$(printf '%s\n' "$segments_raw" | grep -c '[^[:space:]]' || true)
  [ "$segment_count" -le 1 ] && return 0

  # 各セグメントに対してブロックリストを再検証
  while IFS= read -r seg; do
    seg="$(printf '%s' "$seg" | sed 's/^[[:space:]]*//' | sed 's/[[:space:]]*$//')"
    [ -z "$seg" ] && continue

    # ブロックリストの主要パターンを各セグメントに適用
    if printf '%s' "$seg" | grep -qE '^rm[[:space:]]|[[:space:]]rm[[:space:]]|^rm$'; then
      printf '[compound-guard] 複合コマンド内の危険なセグメントを検出: %s\n' "$seg" >&2
      printf '[compound-guard] 全コマンド: %s\n' "$full_command" >&2
      exit 2
    fi
    if printf '%s' "$seg" | grep -qE '\bterraform[[:space:]]+(apply|destroy)\b'; then
      printf '[compound-guard] 複合コマンド内の危険なセグメントを検出: %s\n' "$seg" >&2
      printf '[compound-guard] 全コマンド: %s\n' "$full_command" >&2
      exit 2
    fi
    if printf '%s' "$seg" | grep -qE '\bgit[[:space:]]+commit\b.*--no-verify\b'; then
      printf '[compound-guard] 複合コマンド内の危険なセグメントを検出: %s\n' "$seg" >&2
      printf '[compound-guard] 全コマンド: %s\n' "$full_command" >&2
      exit 2
    fi
    if printf '%s' "$seg" | grep -qE '\b(npm|pip|uv)[[:space:]]+install\b'; then
      printf '[compound-guard] 複合コマンド内の危険なセグメントを検出: %s\n' "$seg" >&2
      printf '[compound-guard] 全コマンド: %s\n' "$full_command" >&2
      exit 2
    fi
    if printf '%s' "$seg" | grep -qE '\bsudo\b'; then
      printf '[compound-guard] 複合コマンド内の危険なセグメントを検出: %s\n' "$seg" >&2
      printf '[compound-guard] 全コマンド: %s\n' "$full_command" >&2
      exit 2
    fi
  done <<< "$segments_raw"

  return 0
}

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || echo ".")"
SETTINGS_FILE="${ROOT}/.claude/settings.json"

input="$(cat)"
command="$(jq -r '.tool_input.command // empty' <<< "$input")"
tool="$(jq -r '.tool_name // empty' <<< "$input")"

[[ "$tool" != "Bash" ]] && exit 0
[ -z "$command" ] && exit 0

# 複合コマンドの分割検証（連結によるブロック回避を防ぐ）
split_and_validate_compound_command "$command"

# ──────────────────────────────────────────────────────────────────────────────
# ブロックリスト: 一致したら exit 2（実行不可）
# ──────────────────────────────────────────────────────────────────────────────
declare -A BLOCK_REASONS
BLOCK_REASONS=(
  ['^rm[[:space:]]|[[:space:]]rm[[:space:]]|^rm$']="ファイル・ディレクトリの削除"
  ['\brmdir\b']="ディレクトリの削除"
  ['\bgit[[:space:]]+clean\b']="git clean によるファイル削除"
  ['\bsudo\b']="権限昇格（sudo）"
  ['\bchmod[[:space:]]']="ファイル権限の変更"
  ['\bchown[[:space:]]']="ファイルオーナーの変更"
  ['\bterraform[[:space:]]+apply\b']="terraform apply（インフラへの変更適用）"
  ['\bterraform[[:space:]]+destroy\b']="terraform destroy（インフラリソースの削除）"
  ['\bgcloud\b.*\bdelete\b']="gcloud リソースの削除"
  ['\bgcloud\b.*\bdestroy\b']="gcloud リソースの破棄"
  ['\bcurl\b.*-X[[:space:]]*(POST|PUT|DELETE|PATCH)']="curl による書き込み・削除操作"
  ['\bgh[[:space:]]+secret[[:space:]]+set\b']="GitHub Secrets の変更"
  ['\bgh[[:space:]]+secret[[:space:]]+delete\b']="GitHub Secrets の削除"
  ['\bgh[[:space:]]+variable[[:space:]]+set\b']="GitHub Variables の変更"
  ['\|[[:space:]]*bash\b']="パイプ経由の bash 実行（インジェクションリスク）"
  ['\|[[:space:]]*sh\b']="パイプ経由の sh 実行（インジェクションリスク）"
  ['\bgit[[:space:]]+commit\b.*(--no-verify|-n)\b']="git commit --no-verify（hooks をスキップしたコミット）"
  ['\bgit[[:space:]]+reset[[:space:]]+--hard\b']="git reset --hard（変更の破棄）"
  ['\bgit[[:space:]]+rebase\b']="git rebase（履歴の書き換え）"
  ['\bnpm[[:space:]]+install\b']="npm install（依存関係の変更）"
  ['\bnpm[[:space:]]+uninstall\b']="npm uninstall（依存関係の削除）"
  ['\buv[[:space:]]+add\b']="uv add（依存関係の追加）"
  ['\buv[[:space:]]+remove\b']="uv remove（依存関係の削除）"
  ['\bpip[[:space:]]+install\b']="pip install（依存関係の変更）"
)

for pattern in "${!BLOCK_REASONS[@]}"; do
  if echo "$command" | grep -qE "$pattern"; then
    reason="${BLOCK_REASONS[$pattern]}"
    case "$pattern" in
      *terraform*apply*)   suggestion="手動で実行: cd infra/environments/dev && terraform apply" ;;
      *terraform*destroy*) suggestion="本当に削除が必要か確認してから手動で実行してください" ;;
      *no-verify*)         suggestion="--no-verify なしで git commit を実行してください" ;;
      *rm*|*rmdir*)        suggestion="削除前にバックアップを確認してから手動で実行してください" ;;
      *secret*|*variable*) suggestion="手動で: gh secret set <NAME> --body '<VALUE>'" ;;
      *sudo*)              suggestion="必要な権限変更を確認してから手動で実行してください" ;;
      *bash*|*sh*)         suggestion="スクリプトの内容を確認してからダウンロードと実行を分けて行ってください" ;;
      *)                   suggestion="ユーザーが手動で実行するか、必要性を確認してください" ;;
    esac
    cat >&2 << EOF
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚫 実行ブロック: ${reason}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
コマンド : ${command}
理由     : このコマンドは不可逆な操作または外部状態を変更するため
           自動実行を禁止しています。（ADR-005 参照）
対処方法 : ${suggestion}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
EOF
    exit 2
  fi
done

# git push の細粒度制御
# main/master への直接 push と force push はブロック
# feature ブランチへの push は警告付きで通過
# git push の実コマンド検出: 先頭 or && / ; の直後にある場合のみ対象
# 引用符内の "git push" テキスト（commit メッセージ等）による誤検知を防ぐ
if echo "$command" | grep -qE '(^|&&|;)[[:space:]]*git[[:space:]]+push\b'; then
  # シェル展開インジェクション検出: $(), バッククォート, ${} を含む git push コマンドはブロック
  if echo "$command" | grep -qE '(^|&&|;)[[:space:]]*git[[:space:]]+push\b.*(\$\(|`|\$\{)'; then
    cat >&2 << 'BLOCK'
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚫 実行ブロック: git push にシェル展開構文を検出
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
理由     : $(), バッククォート, ${} を含む git push はインジェクションリスクがあります
対処方法 : 変数展開なしのリテラルコマンドで実行してください
           例: git push origin feat/branch-name
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BLOCK
    exit 2
  fi
  current_branch=$(git branch --show-current 2>/dev/null || echo "")
  if echo "$command" | grep -qE '\b(origin[[:space:]]+main|origin[[:space:]]+master)\b' || \
     echo "$command" | grep -qE '\bgit[[:space:]]+push\b.*(-f|--force)\b' || \
     echo "$command" | grep -qE '\bHEAD:(main|master)\b' || \
     { echo "$command" | grep -qE '\borigin[[:space:]]+HEAD\b' && [[ "$current_branch" == "main" || "$current_branch" == "master" ]]; }; then
    cat >&2 << 'BLOCK'
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚫 実行ブロック: main/master への直接 push または force push
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
理由     : main/master への直接 push は Branch Protection ルール違反です
対処方法 : feature ブランチへ push し、PR を通してマージしてください
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BLOCK
    exit 2
  fi
  # feature ブランチへの push は警告を出して通過
  jq -Rn --arg cmd "$command" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: (
        "⚠️ feature ブランチへの push です\n" +
        "コマンド: " + $cmd + "\n" +
        "main/master への直接 push はブロックされます。\n" +
        "Branch Protection が設定されている場合、PR なしでのマージはできません。"
      )
    }
  }'
  exit 0
fi

# ──────────────────────────────────────────────────────────────────────────────
# permissions.allow 照合: settings.json の Bash(xxx) パターンと比較
# glob の " *" → "( .*)?" 変換で末尾引数をオプショナルに扱う
# ──────────────────────────────────────────────────────────────────────────────
is_allowed() {
  local cmd="$1"
  [ ! -f "$SETTINGS_FILE" ] && return 0  # settings.json がなければ通過

  local allow_patterns
  allow_patterns=$(jq -r '
    .permissions.allow[]? |
    select(startswith("Bash(")) |
    ltrimstr("Bash(") | rtrimstr(")")
  ' "$SETTINGS_FILE" 2>/dev/null) || return 0

  [ -z "$allow_patterns" ] && return 1

  while IFS= read -r pat; do
    [ -z "$pat" ] && continue
    # glob → 正規表現変換（Python実装と同等）
    # 1. 特殊文字をエスケープ（. → \.）
    # 2. 末尾の " *" → "( .*)?"（引数オプション）
    # 3. 残りの * → .*
    local regex
    regex=$(printf '%s' "$pat" \
      | sed 's/\./\\./g' \
      | sed 's/ \*$/( .*)?/' \
      | sed 's/\*/.*/g')
    regex="^${regex}$"
    if echo "$cmd" | grep -qE "$regex"; then
      return 0
    fi
  done <<< "$allow_patterns"

  return 1
}

# ──────────────────────────────────────────────────────────────────────────────
# allow 未登録コマンドへの日本語リスク警告（additionalContext）
# ──────────────────────────────────────────────────────────────────────────────
if ! is_allowed "$command"; then
  jq -Rn --arg cmd "$command" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: (
        "⚠️ 【要確認】自動承認対象外のコマンドです\n" +
        "コマンド: " + $cmd + "\n" +
        "このコマンドは permissions.allow に登録されていません。\n" +
        "実行前に以下を確認してください:\n" +
        "  - このコマンドは本当に必要ですか?\n" +
        "  - 実行結果は取り消せますか?\n" +
        "  - 外部サービスや認証情報に触れますか?\n" +
        "定期的に使うコマンドであれば settings.json の permissions.allow への追加を検討してください。"
      )
    }
  }'
fi

exit 0