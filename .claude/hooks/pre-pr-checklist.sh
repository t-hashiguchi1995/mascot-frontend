#!/usr/bin/env bash
# /finish-issue 前の CHANGELOG チェック（警告のみ）
# release-please を使用している場合は SKIP_CHANGELOG_CHECK=1 で無効化

set -euo pipefail

# SKIP_CHANGELOG_CHECK=1 の場合はスキップ
if [ "${SKIP_CHANGELOG_CHECK:-0}" = "1" ]; then
  echo "ℹ️  SKIP_CHANGELOG_CHECK=1: CHANGELOG チェックをスキップします（Release Please 使用時は自動生成）"
  exit 0
fi

# Release Please を使用しているか推定（release-please.yml が存在すれば自動スキップ）
if [ -f ".github/workflows/release-please.yml" ]; then
  echo "ℹ️  release-please.yml を検出: CHANGELOG は Release Please が自動生成します。チェックをスキップします。"
  exit 0
fi

# CHANGELOG.md が現在のブランチで変更されているか確認
BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)
BASE="origin/main"

CHANGELOG_CHANGED=$(git diff --name-only "${BASE}...HEAD" 2>/dev/null | grep -c "CHANGELOG.md" || true)

if [ "$CHANGELOG_CHANGED" -eq 0 ]; then
  cat >&2 <<EOF
⚠️  CHANGELOG.md がこのブランチで更新されていません。
  - release-please を使用している場合: SKIP_CHANGELOG_CHECK=1 を設定するか、
    .github/workflows/release-please.yml を追加してください（自動スキップされます）
  - 手動管理の場合: CHANGELOG.md に変更内容を記載してください
EOF
fi

# 警告のみ（ブロックしない）
exit 0
