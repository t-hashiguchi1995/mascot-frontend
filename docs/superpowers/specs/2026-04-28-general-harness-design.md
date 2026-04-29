# 汎用ハーネス拡張設計

**日付**: 2026-04-28  
**ステータス**: 承認済み  
**スコープ**: スタック非依存の GitHub Actions ワークフロー + Claude Code Hook 追加

---

## 背景・目的

既存の CI/CD ハーネス（ci.yml / claude-pr-review.yml / post-merge-review.yml / pr-checks.yml / terraform-validate.yml）を補完する形で、以下の 3 領域を自動化する。

- **A) セキュリティゲート強化** — 脆弱性・秘密情報の継続的検出
- **B) メンテナンス自動化** — 依存関係更新・ドキュメント鮮度管理・Stale 管理
- **C) リリース自動化** — バージョニング・CHANGELOG・GitHub Releases

横展開テンプレートとして、各ワークフローは独立して削除・無効化できる設計とする。

---

## ファイル構成

```
.github/
├── dependabot.yml
└── workflows/
    ├── shared/
    │   ├── ossf-scorecard.yml       # composite: OSSF スコアリング
    │   ├── pr-size-labeler.yml      # composite: PR サイズラベル付与
    │   └── docs-freshness-check.yml # composite: docs 更新日チェック
    ├── security-scorecard.yml       # 週次 + PR: OSSF Scorecard
    ├── stale-bot.yml                # 日次: Issue/PR 自動クローズ
    ├── docs-freshness.yml           # 週次: docs/ 更新日チェック + Issue 作成
    ├── release-please.yml           # push to main: バージョニング + CHANGELOG
    └── pr-checks.yml                # 既存拡張: pr-size-labeler 追加

.github/
└── release-please-config.json      # Release Please 言語設定

.claude/hooks/
├── post-commit-conventional.sh     # Conventional Commits チェック
└── pre-pr-checklist.sh             # /finish-issue 前の最終確認
```

---

## セキュリティ層

### `security-scorecard.yml`

- **トリガー**: `schedule: '0 2 * * 1'`（月曜2時）/ `push: [main]` / `pull_request`
- **使用 Action**: `ossf/scorecard-action@v2`
- **出力**: GitHub Security タブに SARIF アップロード
- **失敗条件**: スコア 5.0 未満（閾値は `.github/scorecard-threshold` で上書き可）

### `dependabot.yml`

- **エコシステム**: `pip` / `npm` / `terraform` / `github-actions`（不要行は削除可とコメント明記）
- **スケジュール**: 週次（月曜）
- **上限**: `open-pull-requests-limit: 5`（PR 爆発防止）
- **自動ラベル**: `dependencies` + エコシステム別ラベル（`python`, `npm` 等）

---

## メンテナンス層

### `stale-bot.yml`

- **トリガー**: `schedule: '0 9 * * *'`（毎日9時）
- **Issue**: 60日更新なし → `stale` ラベル → 14日後クローズ
- **PR**: 30日更新なし → `stale` ラベル → 7日後クローズ
- **除外ラベル**: `pinned` / `security`

### `docs-freshness.yml`

- **トリガー**: `schedule: '0 3 * * 1'`（月曜3時）
- **動作**: `docs/` 配下を走査し `git log` で最終更新日を取得
- **判定**: 180日以上更新なしのファイルを一覧化 → Issue 自動作成
- **重複防止**: タイトルが同一の open Issue が存在する場合はスキップ

---

## リリース層

### `release-please.yml`

- **トリガー**: `push: branches: [main]`
- **使用 Action**: `googleapis/release-please-action@v4`
- **設定ファイル**: `.github/release-please-config.json`（言語・パスを指定）
- **動作**: Conventional Commits から CHANGELOG 生成 + バージョンタグ付与 + Release PR 作成 → マージで GitHub Releases 自動公開

### `pr-checks.yml`（既存拡張）

- `shared/pr-size-labeler.yml` composite を追加
- **サイズ判定**: `S(<50行)` / `M(<200行)` / `L(<500行)` / `XL(500行+)`
- **XL 時**: PR に「分割を検討してください」コメントを自動投稿

---

## Claude Code Hook 補強

### `post-commit-conventional.sh`（PostToolUse: Bash git commit）

- `git log -1 --pretty=%s` でコミットメッセージを取得
- `feat:` / `fix:` / `chore:` / `docs:` / `test:` / `refactor:` / `ci:` 以外は警告出力
- ブロックはしない（警告のみ）— 運用浸透を優先

### `pre-pr-checklist.sh`（`/finish-issue` 前ゲート）

- `PR_DESCRIPTION.md` の必須セクション存在確認（既存 `pre-finish-gate.sh` との役割分担: こちらは CHANGELOG 更新漏れに特化）
- `CHANGELOG.md` が今回の変更ブランチで更新されているか確認
- 未更新の場合は警告（Release Please 使用時は自動生成のためスキップ可フラグ付き）

---

## 前提条件

| 設定 | 用途 | 必須/任意 |
|---|---|---|
| `GITHUB_TOKEN` | 全ワークフロー共通（Actions が自動付与） | 必須 |
| Security > Code scanning 有効化 | OSSF Scorecard SARIF アップロード | 必須 |
| Actions に Read/Write 権限付与 | Release Please が PR を作成するため | 必須 |
| Conventional Commits 運用 | Release Please CHANGELOG 生成 | `release-please.yml` のみ必須 |

---

## テンプレート利用者向け削除ガイド

各ファイルの先頭に以下のコメントを付与する：

```yaml
# OPTIONAL: このワークフローが不要な場合はファイルごと削除してください
# OPTIONAL: Python を使わない場合は dependabot.yml の pip セクションを削除してください
# OPTIONAL: Release Please が不要な場合は release-please.yml と release-please-config.json を削除してください
```

---

## 完了条件

```
security-scorecard.yml ✓
dependabot.yml ✓
stale-bot.yml ✓
docs-freshness.yml ✓
release-please.yml ✓
pr-checks.yml (pr-size-labeler 拡張) ✓
shared/ composite actions ✓
.github/release-please-config.json ✓
post-commit-conventional.sh hook ✓
pre-pr-checklist.sh hook ✓
```
