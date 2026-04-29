#!/usr/bin/env bash
# pre-finish-gate.sh: /finish-issue 呼び出し前の品質ゲート
# ADR-022 参照。stop-gate.sh がテスト通過後にこのスクリプトを呼び出す。
# exit 0: 通過（Ralphループ終了、/finish-issue へ進む）
# exit 2: 未通過（Ralphループ継続）

ROOT="$(git rev-parse --show-toplevel)"
failed=0

# (1) PR_DESCRIPTION.md の存在確認
if [ ! -f "$ROOT/PR_DESCRIPTION.md" ]; then
  echo "[pre-finish-gate] PR_DESCRIPTION.md が存在しません。" >&2
  echo "[pre-finish-gate] .github/PR_DESCRIPTION.md.template を参考に作成してください。" >&2
  failed=1
fi

# (2) 記載量の最低保証（10行以上）
if [ "$failed" -eq 0 ]; then
  lines=$(wc -l < "$ROOT/PR_DESCRIPTION.md")
  if [ "$lines" -lt 10 ]; then
    echo "[pre-finish-gate] PR_DESCRIPTION.md の記載が不十分です（現在 ${lines} 行、最低 10 行必要）。" >&2
    failed=1
  fi
fi

# (3) 必須セクションの存在確認
if [ "$failed" -eq 0 ]; then
  required_sections=("## 変更内容" "## 変更理由" "## テスト方法")
  for section in "${required_sections[@]}"; do
    if ! grep -qF "$section" "$ROOT/PR_DESCRIPTION.md"; then
      echo "[pre-finish-gate] PR_DESCRIPTION.md に「${section}」セクションがありません。" >&2
      failed=1
    fi
  done
fi

if [ "$failed" -gt 0 ]; then
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "Stop",
      additionalContext: "PR_DESCRIPTION.md の作成または修正が必要です。.github/PR_DESCRIPTION.md.template を参考に、変更内容・変更理由・テスト方法セクション（計10行以上）を記載してください。"
    }
  }'
  exit 2
fi

echo "[pre-finish-gate] PR_DESCRIPTION.md チェック通過。" >&2
exit 0
