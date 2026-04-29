# CI/CD ワークフロー & フック 解説

このドキュメントでは、リポジトリの自動化レイヤー全体を説明します。

---

## 全体構成

```
コード変更
│
├─ [ローカル] git commit
│   ├─ Lefthook (pre-commit)     ← コミット前に静的解析・シークレットスキャン
│   └─ Claude Hooks              ← Claude Code 操作のガードレール
│
└─ [CI] GitHub へ push / PR 作成
    ├─ 従来型 GitHub Actions (.yml)
    │   ├─ ci.yml                ← メイン CI/CD（テスト・ビルド・デプロイ）
    │   ├─ pr-checks.yml         ← PR 品質ゲート（サイズ・ADR）
    │   ├─ terraform-validate.yml← インフラ検証
    │   ├─ claude-pr-review.yml  ← AI によるカスタム PR レビュー
    │   └─ post-merge-review.yml ← マージ後の技術的負債追跡
    │
    └─ アジェンティックワークフロー (.md + .lock.yml)
        ├─ 監視・診断系           ← ci-doctor, workflow-health-manager ...
        ├─ 品質改善系             ← daily-test-improver, daily-perf-improver ...
        ├─ セキュリティ系         ← static-analysis-report, security-compliance ...
        └─ 運用支援系             ← issue-triage-agent, metrics-collector ...
```

---

## 1. GitHub Actions ワークフロー（従来型 `.yml`）

### 1.1 `ci.yml` — CI/CD パイプライン

**トリガー**: `main` push / PR

| ジョブ | 実行条件 | 内容 |
|---|---|---|
| `secret-scan` | 常時 | gitleaks によるシークレットスキャン（全履歴） |
| `detect-changes` | 常時 | backend / frontend / infra の変更検知（路線別スキップ） |
| `backend-test` | backend 変更時 | ruff・bandit・mypy・pytest + Trivy 依存関係スキャン |
| `backend-deploy` | main push かつ backend 変更 | Docker ビルド → Trivy イメージスキャン → Artifact Registry push → Cloud Run デプロイ |
| `backend-smoke` | backend-deploy 後 | hurl による Cloud Run ヘルスチェック |
| `frontend-test` | frontend 変更時 | oxlint・tsc・vitest + Trivy 依存関係スキャン |
| `frontend-deploy` | main push かつ frontend 変更 | Vite ビルド → GCS デプロイ（キャッシュ制御付き） |

**設計上の特徴**:
- GCP 認証は Workload Identity Federation（サービスアカウントキー不要）
- Docker イメージタグはコミット SHA（`backend:<sha>`）
- アセット（JS/CSS）は長期キャッシュ、HTML はキャッシュ禁止

---

### 1.2 `pr-checks.yml` — PR 品質ゲート

**トリガー**: PR オープン・更新

| ジョブ | 内容 |
|---|---|
| `pr-size` | 変更行数でラベル付与（S/M/L/XL）、300行超で警告コメント |
| `adr-check` | `infra/` or `backend/` 変更時に `docs/adr/` への追記を確認、ADR 内のリンク切れ検出 |

---

### 1.3 `terraform-validate.yml` — インフラ検証

**トリガー**: `infra/**` 変更を含む PR / push、毎週月曜 09:00 JST（定期腐敗検出）

実行内容: `tflint` → `terraform fmt` → `terraform init` → `terraform validate` → `terraform plan`

PR には結果を表形式でコメント投稿。`init` / `validate` / `plan` は GCP 認証（Workload Identity）が必要なため、ローカルの `harness-health.sh` ではなく CI でのみ担保。

---

### 1.4 `claude-pr-review.yml` — AI PR レビュー

**トリガー**: PR オープン・更新

`ai-prompt` ラベルが付いた Issue に Assignee として登録されているユーザーの PR のみ動作する**サブスクリプション型**レビュー。
Issue の本文をプロンプトとして Claude Code Action に渡し、PR 固有のチェックリストをコメントで投稿する。

---

### 1.5 `post-merge-review.yml` — 技術的負債の自動追跡

**トリガー**: `main` への PR マージ時

マージ差分から `TODO` / `FIXME` / `HACK` / `XXX` コメントを抽出し、`technical-debt` ラベル付きの Issue を自動作成する。

---

## 2. アジェンティックワークフロー（`.md` + `.lock.yml`）

### 仕組み

`.md` ファイルがソース（人間が編集）、`.lock.yml` がコンパイル済みの実行ファイル（`gh aw compile` で自動生成）。`package-lock.json` に相当するため、`.lock.yml` は手動編集しない。

> `.md` を変更したら `gh aw compile` を実行して `.lock.yml` を再生成すること。

### 役割別一覧

#### 監視・診断

| ワークフロー | トリガー | 役割 |
|---|---|---|
| `ci-doctor` | CI 失敗時（リアクティブ） | `ci.yml` 失敗の深掘り調査・Issue 作成。ログ分析・根本原因特定・再発防止策提案 |
| `workflow-health-manager` | 毎日（プロアクティブ） | アジェンティックワークフロー全体のヘルスダッシュボード更新。コンパイル状況・成功率・依存関係分析 |

> **スコープ境界**: `ci-doctor` は `ci.yml`（従来型）専用。`workflow-health-manager` は `.md` ベースのアジェンティックワークフロー専用。CI 失敗の Issue は `ci-doctor` が担当するため、`workflow-health-manager` は重複作成しない。

#### 品質改善

| ワークフロー | トリガー | 役割 |
|---|---|---|
| `daily-test-improver` | 毎日 | Python / TS 問わずテスト品質改善（全言語対応） |
| `daily-perf-improver` | 毎日 | パフォーマンス最適化の提案・実施 |
| `daily-doc-updater` | 毎日 06:00 UTC | コード変更に合わせてドキュメントを自動更新 |
| `daily-accessibility-review` | 毎日 | WCAG 2.2 準拠チェック |
| `daily-multi-device-docs-tester` | 毎日 | ドキュメントサイトのマルチデバイス表示確認 |

#### セキュリティ

| ワークフロー | トリガー | 役割 |
|---|---|---|
| `static-analysis-report` | 毎日 | zizmor / poutine / actionlint によるワークフローセキュリティスキャン |
| `daily-malicious-code-scan` | 毎日 | 悪意あるコードの検出 |
| `security-compliance` | オンデマンド | 脆弱性の修正キャンペーン（static-analysis-report の結果を受けて修正） |
| `firewall` | 手動 | ネットワークファイアウォールルールの疎通テスト |

#### コード品質・整合性

| ワークフロー | トリガー | 役割 |
|---|---|---|
| `breaking-change-checker` | 毎日 | 破壊的変更の検出 |
| `cli-consistency-checker` | 平日 13:00 UTC | CLI 出力の一貫性検証 |
| `schema-consistency-checker` | 毎日 | スキーマ・パーサー・ドキュメントの整合性確認 |

#### 運用支援

| ワークフロー | トリガー | 役割 |
|---|---|---|
| `issue-triage-agent` | 毎日 | ラベルなし Issue の自動ラベル付与 |
| `metrics-collector` | 毎日 | ワークフロー実行メトリクスの収集・保存 |
| `workflow-health-manager` | 毎日 | ヘルスダッシュボード（上記に記載） |
| `portfolio-analyst` | 毎週月曜 | コスト削減・信頼性分析レポート |
| `audit-workflows` | 毎日 | アジェンティックワークフロー自体の監査 |
| `discussion-task-miner` | 4時間おき | AI ディスカッションからコード品質タスクを抽出 |

#### インタラクティブ（スラッシュコマンド）

| ワークフロー | 起動方法 | 役割 |
|---|---|---|
| `plan` | `/plan` | Issue をサブタスクに分解 |
| `pr-fix` | `/pr-fix` | CI 失敗を自動修正 |
| `grumpy-reviewer` | `/grumpy-review` | 辛口コードレビュー |
| `workflow-generator` | Issue オープン時 | Issue 内容から新しいワークフローを生成 |
| `changeset` | PR ラベル付与時 | リリースノート用 changeset ファイルを生成 |

---

## 3. Lefthook（pre-commit フック）

`lefthook.yml` に定義。`git commit` 時に並列実行される。

| フック | 対象ファイル | 内容 |
|---|---|---|
| `secrets` | 全ファイル | gitleaks によるステージ済みファイルのシークレットスキャン |
| `tf-fmt` | `infra/**/*.tf` | `terraform fmt -check`（フォーマット確認） |
| `tf-lint` | `infra/**/*.tf` | `tflint --recursive` |
| `checkov` | `infra/**/*.tf` | checkov による Terraform セキュリティチェック |
| `dockerfile-lint` | `**/Dockerfile` | hadolint による Dockerfile 静的解析 |
| `bandit` | `backend/**/*.py` | Python セキュリティスキャン |

> `lefthook.yml` はフック（`protect-config.sh`）により直接編集がブロックされる。変更が必要な場合はプロジェクトオーナーと相談すること。

---

## 4. Claude Code フック（`.claude/hooks/`）

Claude Code が操作を実行する際に割り込むガードレール群。

### `auto-approve-gate.sh` — コマンド実行ゲート

**タイミング**: `PreToolUse`（Bash ツール実行前）

3段階の制御を行う:

1. **ブロック（exit 2）**: 不可逆または外部状態を変更するコマンドは実行停止
   例: `rm`、`terraform apply`、`git commit --no-verify`、`npm install`、`pip install`、`gh secret set` など
2. **警告（exit 0 + additionalContext）**: `permissions.allow` に未登録のコマンドは日本語で確認を促す
3. **通過（exit 0）**: `permissions.allow` に登録済みのコマンドはサイレントに実行

`git push` は細粒度制御:
- `main` / `master` への直接 push と force push → ブロック
- `feat/*` など feature ブランチへの push → 警告付きで通過

> 設計根拠: [ADR-005](adr/ADR-005-auto-approve-gate.md)

---

### `protect-config.sh` — 設定ファイル・シークレット保護

**タイミング**: `PreToolUse`（Edit / Write ツール実行前）

以下の3つを検査しブロック:

1. **設定ファイル保護**: `pyproject.toml`・`biome.json`・`tsconfig.json`・`lefthook.yml`・`.tflint.hcl` への書き込みをブロック
2. **シークレット検出**: GCP API キー（`AIza...`）、OAuth トークン（`ya29....`）、PRIVATE KEY、パスワード・シークレットの平文をブロック → GCP Secret Manager を使うよう誘導（ADR-002）
3. **`prevent_destroy` 削除防止**: `.tf` ファイルに `prevent_destroy` が存在する場合、それを削除する変更をブロック（ADR-001）

---

### `post-lint.sh` — ファイル編集後の自動リント

**タイミング**: `PostToolUse`（Edit / Write ツール実行後）

ファイル種別に応じて自動フォーマット＋リント結果をフィードバック:

| 拡張子 | 処理 |
|---|---|
| `.py` | `ruff format` → `ruff check --fix` → mypy（型チェック結果を返す） |
| `.ts` / `.tsx` / `.js` / `.jsx` | `biome format --write` → `oxlint --fix` → oxlint 結果を返す |
| `.tf` / `.tfvars` | `terraform fmt` → `tflint` → `tfsec` |
| `Dockerfile` | `docker build --check` → `hadolint` |

---

### `stop-gate.sh` — 完了前テスト確認

**タイミング**: `Stop`（Claude Code がタスク完了を宣言する前）

Python（pytest）と TypeScript（vitest）のテストを実行し、失敗があれば完了をブロックして修正を促す。
テストが全パスしている状態でのみ完了を許可する。

---

### `extract-transcript.sh` — セッションログ保存

**タイミング**: `SessionEnd`（セッション終了時）

会話履歴を `~/.claude/session-logs/<timestamp>-<project>-<session-id>.md` に Markdown 形式で保存する。
Claude は呼び出さず、ファイルへの書き出しのみ（シンプルで壊れにくい設計）。
`CLAUDE.md` の更新候補メモ欄を提供し、次回セッションで `/suggest-claude-md` を使うよう促す。

---

### `discord-notify.py` — Discord 通知

**タイミング**: 各フックイベント

環境変数 `CLAUDE_DISCORD_WEBHOOK_URL`（1Password 経由で注入）が設定されている場合のみ動作し、Claude Code の操作完了・エラー等を Discord へ通知する。
Webhook URL はコードや設定ファイルに直書きしない（`.env` 経由のみ）。

---

## 5. Claude Code 設定（`.claude/settings.json`）

フックのバインドとコマンド実行権限を定義します。

### フックバインド

| イベント | マッチャー | スクリプト | 実行方式 |
|---|---|---|---|
| `PreToolUse` | `Write\|Edit\|MultiEdit` | `protect-config.sh` | 同期（ブロック可） |
| `PreToolUse` | `Bash` | `auto-approve-gate.sh` | 同期（ブロック可） |
| `PostToolUse` | `Write\|Edit\|MultiEdit` | `post-lint.sh` | 同期（フィードバックのみ） |
| `Stop` | —（全体） | `stop-gate.sh` | 同期（ブロック可） |
| `Stop` | —（全体） | `discord-notify.py` | **非同期** |
| `Notification` | —（全体） | `discord-notify.py` | **非同期** |
| `SessionEnd` | —（全体） | `extract-transcript.sh` | **非同期** |

### `permissions.allow` — 自動承認コマンド一覧

以下のコマンドは `auto-approve-gate.sh` による確認なしに実行されます。

| カテゴリ | 許可コマンド例 |
|---|---|
| ファイル参照 | `cat`・`ls`・`find`・`grep`・`head`・`tail`・`diff`・`jq` |
| git（読み取り） | `git status`・`git log`・`git diff`・`git show`・`git branch` |
| git（書き込み） | `git add`・`git commit -m`・`git checkout -b feat/*`・`git push origin feat/*` |
| GitHub CLI | `gh pr create`・`gh pr view`・`gh issue list`・`gh issue create` |
| Python テスト | `uv run pytest`・`uv run ruff check`・`uv run mypy` |
| JS テスト | `npm test`・`npx vitest run`・`npx oxlint`・`npx tsc --noEmit` |
| インフラ検証 | `tflint`・`terraform fmt -check`・`terraform validate`・`hadolint`・`checkov` |
| Docker | `docker build --check` |
| スクリプト | `bash scripts/harness-health.sh`・`lefthook run`・`bash -n`（構文チェック） |

### `permissions.deny` — 読み取り禁止ファイル

| パターン | 理由 |
|---|---|
| `Read(.env)` | シークレット含む |
| `Read(.env.*)` | シークレット含む |
| `Read(.op/*)` | 1Password キャッシュ |

---

## 6. ガードレール全体マップ

| 操作 | 防御レイヤー | 根拠 |
|---|---|---|
| シークレットのコミット | Lefthook（gitleaks）+ `protect-config.sh` | ADR-002 |
| 設定ファイルの直接編集 | `protect-config.sh` | — |
| `--no-verify` コミット | `auto-approve-gate.sh` | — |
| `main` への直接 push | `auto-approve-gate.sh` | — |
| `terraform apply` の自動実行 | `auto-approve-gate.sh` | ADR-005 |
| `prevent_destroy` の削除 | `protect-config.sh` | ADR-001 |
| 依存関係の無断変更 | `auto-approve-gate.sh`（`npm install`・`uv add` 等） | — |
| テスト失敗状態での完了宣言 | `stop-gate.sh` | — |
| GCP リソースの手動変更 | ポリシー（Terraform 経由のみ） + `terraform apply` ブロック | — |
