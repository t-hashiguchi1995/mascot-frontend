---
name: gh-fix-ci
description: GitHub PR の失敗した CI チェックを調査・修正する。gh CLI でログを取得し、失敗原因を特定して修正案を提案する。CI が落ちたとき、PR チェックのエラーを調べるときに使用。
---

# gh-fix-ci

GitHub Actions の失敗した PR チェックを `gh` CLI で調査し、修正案を立案・実装する。

## 前提条件

```bash
gh auth status   # repo + workflow スコープが必要
```

## ワークフロー

### 1. 失敗チェックの特定

```bash
# 現在のブランチの PR チェック確認
gh pr checks

# 特定 PR を指定
gh pr checks <PR番号>

# JSON で取得（詳細情報）
gh pr checks --json name,state,link,completedAt
```

### 2. 失敗した run のログ取得

```bash
# run ID を URL から取得（例: .../runs/12345678）
gh run view <run_id>

# ログ全体を取得
gh run view <run_id> --log

# 失敗したジョブのみ
gh run view <run_id> --log-failed

# ジョブ一覧
gh run view <run_id> --json jobs --jq '.jobs[] | {name, conclusion, steps: [.steps[] | select(.conclusion == "failure")]}'
```

### 3. このプロジェクトの主要 workflow

| ファイル | トリガー | 内容 |
|---|---|---|
| `ci.yml` | push/PR | メインCI（lint・test・terraform） |
| `terraform-validate.yml` | PR | Terraform フォーマット・tflint |
| `pr-checks.yml` | PR | 各種静的解析 |
| `claude-pr-review.yml` | PR | Claude によるコードレビュー |

### 4. よくある失敗パターンと対処

| エラー | 原因 | 対処 |
|---|---|---|
| `coverage < 80%` | テスト不足 | `uv run pytest --cov=src` でローカル確認 → テスト追加 |
| `ruff check failed` | lint 違反 | `uv run ruff check . --fix` |
| `tflint failed` | Terraform 問題 | `tflint --recursive` でローカル確認 |
| `gitleaks detected` | シークレット混入 | 該当ファイルを確認・`.gitignore` / `.gitleaksignore` 更新 |
| `terraform fmt failed` | フォーマット崩れ | `terraform fmt -recursive infra/` |
| Playwright E2E 失敗 | フォント・タイミング問題 | `playwright-test` スキル参照 |

### 5. 修正サイクル

```bash
# ローカルで再現
bash scripts/harness-health.sh

# 修正後にローカルテスト
cd backend && uv run pytest
cd frontend && npm test

# push して CI 再実行を確認
git push && gh pr checks --watch
```

## 外部 CI について

`detailsUrl` が GitHub Actions 以外（Buildkite 等）の場合は URL のみ報告。ログ取得は対象外。

## 参照

- `.github/workflows/` — 全 workflow 定義
- `scripts/harness-health.sh` — ローカル健全性チェック
- 元スキル: https://github.com/mizchi/skills/tree/main/gh-fix-ci
