# 汎用ハーネス拡張 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** セキュリティ・メンテナンス・リリースの 3 層にわたる汎用 GitHub Actions ワークフローと Claude Code Hook を追加し、スタック非依存のハーネスを完成させる。

**Architecture:** 各ワークフローは独立ファイルとして実装しテンプレート利用者が個別に削除できる設計。再利用部分は `.github/workflows/shared/` 以下に `workflow_call` トリガーで定義し、メインワークフローから呼び出す。Hook はブロックせず警告のみで運用浸透を優先する。

**Tech Stack:** GitHub Actions (YAML), actions/stale@v9, ossf/scorecard-action@v2.4.0, googleapis/release-please-action@v4, Bash

---

## ファイルマップ

| 操作 | パス | 役割 |
|---|---|---|
| 修正 | `.github/dependabot.yml` | terraform エコシステム追加 |
| 新規 | `.github/workflows/shared/ossf-scorecard.yml` | OSSF Scorecard 再利用ワークフロー |
| 新規 | `.github/workflows/security-scorecard.yml` | 週次 + PR OSSF スキャン |
| 新規 | `.github/workflows/stale-bot.yml` | Issue/PR stale 自動管理 |
| 新規 | `.github/workflows/shared/docs-freshness-check.yml` | docs 鮮度チェック再利用ワークフロー |
| 新規 | `.github/workflows/docs-freshness.yml` | 週次 docs 鮮度チェック |
| 新規 | `.github/workflows/release-please.yml` | バージョニング + CHANGELOG + Releases |
| 新規 | `.github/release-please-config.json` | Release Please 言語設定 |
| 新規 | `.github/release-please-manifest.json` | Release Please バージョン追跡 |
| 新規 | `.claude/hooks/post-commit-conventional.sh` | Conventional Commits 警告 hook |
| 新規 | `.claude/hooks/pre-pr-checklist.sh` | /finish-issue 前 CHANGELOG チェック hook |
| 修正 | `.claude/settings.json` | 新規 hook の登録 |

---

## Task 1: dependabot.yml に terraform エコシステムを追加

**Files:**
- Modify: `.github/dependabot.yml`

- [ ] **Step 1: terraform ブロックを追加**

`.github/dependabot.yml` の末尾に以下を追記する（`github-actions` ブロックの後）：

```yaml
  # OPTIONAL: Terraform を使わない場合はこのブロックを削除してください
  - package-ecosystem: terraform
    directory: /infra
    schedule:
      interval: weekly
      day: monday
      time: "09:00"
      timezone: "Asia/Tokyo"
    open-pull-requests-limit: 5
    labels:
      - "dependencies"
    cooldown:
      default-days: 7
      semver-major-days: 30
```

- [ ] **Step 2: YAML 構文を検証**

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/dependabot.yml'))" && echo "OK"
```

期待: `OK`

- [ ] **Step 3: コミット**

```bash
git add .github/dependabot.yml
git commit -m "ci(deps): dependabot に terraform エコシステムを追加"
```

---

## Task 2: OSSF Scorecard — 再利用ワークフロー + メインワークフロー

**Files:**
- Create: `.github/workflows/shared/ossf-scorecard.yml`
- Create: `.github/workflows/security-scorecard.yml`

- [ ] **Step 1: 再利用ワークフローを作成**

`.github/workflows/shared/ossf-scorecard.yml` を新規作成：

```yaml
# OPTIONAL: OSSF Scorecard が不要な場合は security-scorecard.yml ごと削除してください
name: OSSF Scorecard (Reusable)

on:
  workflow_call:

permissions: read-all

jobs:
  scorecard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683  # v4.2.2
        with:
          persist-credentials: false

      - name: OSSF Scorecard スキャン
        uses: ossf/scorecard-action@f49aabe0b5af0936a0987cfb85d86b75736b0b6d  # v2.4.0
        with:
          results_format: sarif
          results_file: results.sarif
          # private リポジトリまたは GitHub Free プランでは false に設定してください
          # GitHub Advanced Security (GHAS) 有効時は true に変更することで
          # Security タブに結果が表示されます
          publish_results: false

      - name: スコアを表示
        if: always()
        run: |
          if [ -f results.sarif ]; then
            echo "=== OSSF Scorecard 結果 ==="
            python3 - <<'EOF'
import json, sys
with open("results.sarif") as f:
    data = json.load(f)
props = data.get("runs", [{}])[0].get("properties", {})
score = props.get("scorecard", {}).get("score", "N/A")
print(f"スコア: {score} / 10")
checks = props.get("scorecard", {}).get("checks", [])
for c in checks:
    name = c.get("name", "")
    s = c.get("score", "N/A")
    reason = c.get("reason", "")
    print(f"  {name}: {s} - {reason}")
EOF
          fi

      - name: SARIF アップロード (GHAS 有効リポジトリのみ成功)
        uses: github/codeql-action/upload-sarif@v3
        if: always()
        continue-on-error: true
        with:
          sarif_file: results.sarif
```

- [ ] **Step 2: メインワークフローを作成**

`.github/workflows/security-scorecard.yml` を新規作成：

```yaml
# OPTIONAL: このワークフローが不要な場合はファイルごと削除してください
name: Security Scorecard

on:
  schedule:
    - cron: '0 2 * * 1'  # 毎週月曜 2:00 UTC
  push:
    branches:
      - main
  pull_request:
    branches:
      - main
  workflow_dispatch:

permissions: read-all

jobs:
  scorecard:
    uses: ./.github/workflows/shared/ossf-scorecard.yml
```

- [ ] **Step 3: YAML 構文を検証**

```bash
python3 -c "
import yaml
for f in ['.github/workflows/shared/ossf-scorecard.yml', '.github/workflows/security-scorecard.yml']:
    yaml.safe_load(open(f))
    print(f'OK: {f}')
"
```

期待: 2 行の `OK: <path>`

- [ ] **Step 4: コミット**

```bash
git add .github/workflows/shared/ossf-scorecard.yml .github/workflows/security-scorecard.yml
git commit -m "ci(security): OSSF Scorecard ワークフローを追加"
```

---

## Task 3: stale-bot ワークフロー

**Files:**
- Create: `.github/workflows/stale-bot.yml`

- [ ] **Step 1: ワークフローを作成**

`.github/workflows/stale-bot.yml` を新規作成：

```yaml
# OPTIONAL: このワークフローが不要な場合はファイルごと削除してください
name: Stale Issue/PR Bot

on:
  schedule:
    - cron: '0 9 * * *'  # 毎日 9:00 UTC
  workflow_dispatch:

permissions:
  issues: write
  pull-requests: write

jobs:
  stale:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/stale@5bef64f19d7facfb25b37b414482c7164d639639  # v9.1.0
        with:
          # Issue: 60日更新なし → stale ラベル → 14日後クローズ
          days-before-issue-stale: 60
          days-before-issue-close: 14
          stale-issue-label: stale
          stale-issue-message: |
            このIssueは60日間更新がないため **stale** とマークしました。
            14日以内にコメントや更新がない場合は自動クローズされます。
            引き続き有効な場合は `pinned` ラベルを付与してください。
          close-issue-message: '長期間更新がなかったためクローズしました。再開する場合は新しいIssueを作成してください。'
          # PR: 30日更新なし → stale ラベル → 7日後クローズ
          days-before-pr-stale: 30
          days-before-pr-close: 7
          stale-pr-label: stale
          stale-pr-message: |
            このPRは30日間更新がないため **stale** とマークしました。
            7日以内に更新がない場合は自動クローズされます。
          close-pr-message: '長期間更新がなかったためクローズしました。'
          # 除外ラベル
          exempt-issue-labels: 'pinned,security'
          exempt-pr-labels: 'pinned,security'
          # 1回の実行で処理する最大数
          operations-per-run: 30
```

- [ ] **Step 2: YAML 構文を検証**

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/stale-bot.yml')); print('OK')"
```

期待: `OK`

- [ ] **Step 3: コミット**

```bash
git add .github/workflows/stale-bot.yml
git commit -m "ci(maintenance): stale-bot ワークフローを追加"
```

---

## Task 4: docs-freshness — 再利用ワークフロー + メインワークフロー

**Files:**
- Create: `.github/workflows/shared/docs-freshness-check.yml`
- Create: `.github/workflows/docs-freshness.yml`

- [ ] **Step 1: 再利用ワークフローを作成**

`.github/workflows/shared/docs-freshness-check.yml` を新規作成：

```yaml
# OPTIONAL: このワークフローが不要な場合は docs-freshness.yml ごと削除してください
name: Docs Freshness Check (Reusable)

on:
  workflow_call:
    inputs:
      days_threshold:
        description: '何日以上更新なしを古いとみなすか'
        required: false
        type: number
        default: 180
      docs_path:
        description: 'チェック対象ディレクトリ'
        required: false
        type: string
        default: 'docs'

permissions:
  contents: read
  issues: write

jobs:
  freshness-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683  # v4.2.2
        with:
          fetch-depth: 0

      - name: 古いドキュメントを検出して Issue 作成
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          DAYS_THRESHOLD: ${{ inputs.days_threshold }}
          DOCS_PATH: ${{ inputs.docs_path }}
          REPO: ${{ github.repository }}
        run: |
          THRESHOLD_SECS=$((DAYS_THRESHOLD * 86400))
          NOW=$(date +%s)
          STALE_FILES=""

          while IFS= read -r file; do
            LAST_COMMIT=$(git log -1 --format="%ct" -- "$file" 2>/dev/null || echo "0")
            AGE=$((NOW - LAST_COMMIT))
            if [ "$AGE" -gt "$THRESHOLD_SECS" ]; then
              DAYS=$((AGE / 86400))
              STALE_FILES="${STALE_FILES}\n- \`${file}\` (最終更新: ${DAYS}日前)"
            fi
          done < <(find "$DOCS_PATH" -name "*.md" -type f 2>/dev/null)

          if [ -z "$STALE_FILES" ]; then
            echo "古いドキュメントはありません"
            exit 0
          fi

          TITLE="docs: ${DAYS_THRESHOLD}日以上更新されていないドキュメントがあります"

          # 同タイトルの open Issue が既存であればスキップ
          EXISTING=$(gh issue list --repo "$REPO" --state open \
            --search "in:title ${TITLE}" --json number --jq '.[0].number' 2>/dev/null || echo "")

          if [ -n "$EXISTING" ]; then
            echo "既存の Issue #${EXISTING} があるためスキップします"
            exit 0
          fi

          BODY="## ドキュメント鮮度レポート

          以下のファイルが **${DAYS_THRESHOLD}日以上** 更新されていません。内容を確認し、必要に応じて更新または廃止マークを付けてください。

          $(printf '%b' "$STALE_FILES")

          ---
          *このIssueは docs-freshness ワークフローにより自動作成されました。*"

          gh issue create \
            --repo "$REPO" \
            --title "$TITLE" \
            --body "$BODY" \
            --label "documentation"
```

- [ ] **Step 2: メインワークフローを作成**

`.github/workflows/docs-freshness.yml` を新規作成：

```yaml
# OPTIONAL: このワークフローが不要な場合はファイルごと削除してください
name: Docs Freshness

on:
  schedule:
    - cron: '0 3 * * 1'  # 毎週月曜 3:00 UTC
  workflow_dispatch:

permissions:
  contents: read
  issues: write

jobs:
  check:
    uses: ./.github/workflows/shared/docs-freshness-check.yml
    with:
      days_threshold: 180
      docs_path: docs
    secrets: inherit
```

- [ ] **Step 3: YAML 構文を検証**

```bash
python3 -c "
import yaml
for f in ['.github/workflows/shared/docs-freshness-check.yml', '.github/workflows/docs-freshness.yml']:
    yaml.safe_load(open(f))
    print(f'OK: {f}')
"
```

期待: 2 行の `OK: <path>`

- [ ] **Step 4: コミット**

```bash
git add .github/workflows/shared/docs-freshness-check.yml .github/workflows/docs-freshness.yml
git commit -m "ci(maintenance): docs-freshness ワークフローを追加"
```

---

## Task 5: Release Please — ワークフロー + 設定ファイル

**Files:**
- Create: `.github/workflows/release-please.yml`
- Create: `.github/release-please-config.json`
- Create: `.github/release-please-manifest.json`

- [ ] **Step 1: Release Please 設定ファイルを作成**

`.github/release-please-config.json` を新規作成：

```json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "release-type": "simple",
  "bump-minor-pre-major": true,
  "bump-patch-for-minor-pre-major": true,
  "packages": {
    ".": {
      "changelog-path": "CHANGELOG.md",
      "release-type": "simple",
      "versioning": "default"
    }
  }
}
```

`.github/release-please-manifest.json` を新規作成：

```json
{
  ".": "0.0.0"
}
```

- [ ] **Step 2: ワークフローを作成**

`.github/workflows/release-please.yml` を新規作成：

```yaml
# OPTIONAL: このワークフローが不要な場合はファイルごと削除してください
# OPTIONAL: release-please-config.json と release-please-manifest.json も併せて削除してください
# 前提: Conventional Commits (feat:/fix:/chore: 等) を使用していること
# 前提: GitHub Actions に Read and Write permissions が付与されていること
#   (Settings > Actions > General > Workflow permissions)
name: Release Please

on:
  push:
    branches:
      - main
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

jobs:
  release-please:
    runs-on: ubuntu-latest
    steps:
      - uses: googleapis/release-please-action@v4
        with:
          config-file: .github/release-please-config.json
          manifest-file: .github/release-please-manifest.json
```

- [ ] **Step 3: YAML・JSON 構文を検証**

```bash
python3 -c "
import yaml, json
yaml.safe_load(open('.github/workflows/release-please.yml'))
print('OK: release-please.yml')
json.load(open('.github/release-please-config.json'))
print('OK: release-please-config.json')
json.load(open('.github/release-please-manifest.json'))
print('OK: release-please-manifest.json')
"
```

期待: 3 行の `OK: <path>`

- [ ] **Step 4: コミット**

```bash
git add .github/workflows/release-please.yml .github/release-please-config.json .github/release-please-manifest.json
git commit -m "ci(release): Release Please ワークフローを追加"
```

---

## Task 6: post-commit-conventional.sh hook

**Files:**
- Create: `.claude/hooks/post-commit-conventional.sh`

- [ ] **Step 1: スクリプトを作成**

`.claude/hooks/post-commit-conventional.sh` を新規作成：

```bash
#!/usr/bin/env bash
# Conventional Commits 形式チェック（警告のみ、ブロックなし）
# 対象: git commit を含む Bash ToolUse の PostToolUse

set -euo pipefail

# git commit コマンドでなければスキップ
INPUT=$(cat /dev/stdin 2>/dev/null || true)
TOOL_INPUT=$(echo "$INPUT" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('tool_input',{}).get('command',''))" 2>/dev/null || true)

if ! echo "$TOOL_INPUT" | grep -q "git commit"; then
  exit 0
fi

# 最新コミットのメッセージを取得
MSG=$(git log -1 --pretty=%s 2>/dev/null || true)
if [ -z "$MSG" ]; then
  exit 0
fi

# Conventional Commits パターン
PATTERN='^(feat|fix|chore|docs|test|refactor|ci|style|perf|build|revert)(\(.+\))?!?:'
if echo "$MSG" | grep -qE "$PATTERN"; then
  exit 0
fi

# 警告のみ出力（exit 0 で続行）
cat >&2 <<EOF
⚠️  Conventional Commits 形式ではありません: "${MSG}"
推奨形式: <type>(<scope>): <description>
  type: feat | fix | chore | docs | test | refactor | ci | style | perf | build | revert
  例: feat(auth): ログイン機能を追加
      fix: null ポインタ例外を修正
Release Please は Conventional Commits からバージョンを自動判定します。
EOF

exit 0
```

- [ ] **Step 2: 実行権限を付与**

```bash
chmod +x .claude/hooks/post-commit-conventional.sh
```

- [ ] **Step 3: 動作確認（dry-run）**

```bash
echo '{"tool_input":{"command":"git commit -m \"feat: test\""}}' | bash .claude/hooks/post-commit-conventional.sh
echo "Exit: $?"
echo '{"tool_input":{"command":"git commit -m \"bad message\""}}' | bash .claude/hooks/post-commit-conventional.sh 2>&1
echo "Exit: $?"
```

期待:
- 1回目: 出力なし、Exit: 0
- 2回目: `⚠️ Conventional Commits ...` の警告、Exit: 0

- [ ] **Step 4: コミット**

```bash
git add .claude/hooks/post-commit-conventional.sh
git commit -m "feat(hooks): Conventional Commits 警告 hook を追加"
```

---

## Task 7: pre-pr-checklist.sh hook

**Files:**
- Create: `.claude/hooks/pre-pr-checklist.sh`

- [ ] **Step 1: スクリプトを作成**

`.claude/hooks/pre-pr-checklist.sh` を新規作成：

```bash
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
```

- [ ] **Step 2: 実行権限を付与**

```bash
chmod +x .claude/hooks/pre-pr-checklist.sh
```

- [ ] **Step 3: 動作確認**

```bash
bash .claude/hooks/pre-pr-checklist.sh
echo "Exit: $?"
```

期待: `release-please.yml を検出...` のメッセージ（Task 5 完了後は自動スキップ）、Exit: 0

- [ ] **Step 4: コミット**

```bash
git add .claude/hooks/pre-pr-checklist.sh
git commit -m "feat(hooks): pre-pr-checklist hook を追加"
```

---

## Task 8: settings.json に新規 hook を登録

**Files:**
- Modify: `.claude/settings.json`

- [ ] **Step 1: PostToolUse に post-commit-conventional を追加**

`.claude/settings.json` の `PostToolUse` 配列に以下を追加する（既存エントリの後）：

```json
{
  "matcher": "Bash",
  "hooks": [
    {
      "type": "command",
      "command": "bash -c 'cd \"$(git rev-parse --show-toplevel)\" && bash .claude/hooks/post-commit-conventional.sh'"
    }
  ]
}
```

- [ ] **Step 2: Stop に pre-pr-checklist を追加**

`.claude/settings.json` の `Stop` 配列の先頭（`stop-gate.sh` の後）に以下を追加する：

```json
{
  "matcher": "",
  "hooks": [
    {
      "type": "command",
      "command": "bash -c 'cd \"$(git rev-parse --show-toplevel)\" && bash .claude/hooks/pre-pr-checklist.sh'"
    }
  ]
}
```

- [ ] **Step 3: JSON 構文を検証**

```bash
python3 -c "import json; json.load(open('.claude/settings.json')); print('OK')"
```

期待: `OK`

- [ ] **Step 4: コミット**

```bash
git add .claude/settings.json
git commit -m "feat(hooks): post-commit-conventional・pre-pr-checklist を settings.json に登録"
```

---

## 完了確認

```bash
# 作成されたファイル一覧
ls .github/workflows/shared/
ls .github/workflows/ | grep -E "scorecard|stale|freshness|release"
ls .github/release-please*.json
ls .claude/hooks/ | grep -E "conventional|checklist"

# YAML/JSON 構文チェック
python3 -c "
import yaml, json, os
files_yaml = [
  '.github/workflows/shared/ossf-scorecard.yml',
  '.github/workflows/shared/docs-freshness-check.yml',
  '.github/workflows/security-scorecard.yml',
  '.github/workflows/stale-bot.yml',
  '.github/workflows/docs-freshness.yml',
  '.github/workflows/release-please.yml',
  '.github/dependabot.yml',
]
files_json = [
  '.github/release-please-config.json',
  '.github/release-please-manifest.json',
  '.claude/settings.json',
]
for f in files_yaml:
  yaml.safe_load(open(f))
  print(f'YAML OK: {f}')
for f in files_json:
  json.load(open(f))
  print(f'JSON OK: {f}')
"
```
