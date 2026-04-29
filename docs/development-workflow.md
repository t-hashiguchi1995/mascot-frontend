# 開発ワークフロー

Issue 駆動開発の流れ、カスタムスラッシュコマンド、スクリプト群、ローカル開発環境について説明します。

---

## 1. Issue 駆動開発フロー

```
人間が GitHub Issue を起票
  │
  ▼
/start-issue <番号>   ← ブランチ作成 + 作業計画
  │
  ▼
実装（コード・テスト・ADR）
  │
  ▼
/finish-issue <番号>  ← テスト確認 → commit → push → PR 作成
  │
  ▼
人間がレビュー・マージ
```

---

## 2. カスタムスラッシュコマンド（`.claude/commands/`）

Claude Code のスラッシュコマンドとして使用できる自動化スクリプト群です。

### `/start-issue <番号>`

Issue からブランチを作成し、作業を開始します。

**実行手順:**

1. `source .env` + `state.json` + `git status` で前提確認
2. `gh issue view <番号>` で Issue 内容を取得
3. Issue タイトルを英語 kebab-case に変換してブランチ名を生成
   - プレフィックスは `feat/` 固定、最大 40 文字
   - 例: "Add health check endpoint" → `feat/add-health-check-endpoint`
4. `git checkout -b feat/<ブランチ名>` でブランチ作成
5. `.claude/state.json` の `current_branch` / `in_progress` / `last_session` を更新
6. 実装方針・変更候補ファイル・テスト箇所・ADR 要否を提示

**制約:** main ブランチから直接作業しない。未コミットの変更がある場合は中断。

---

### `/finish-issue <番号>`

実装完了後に PR を作成します。

**実行手順:**

1. `feat/` または `feature/` ブランチ上であることを確認（main は即中断）
2. **テスト全通過確認**（必須）: `pytest` + `vitest` が通過しない場合は push せず中断
3. `gh issue view <番号>` で PR 説明文に使う情報を取得
4. `git add -A && git commit -m "feat: <要約> (closes #<番号>)"`
   - コミットプレフィックス: `feat:` `fix:` `docs:` `refactor:` `test:`
   - `closes #<番号>` を末尾に付けると PR マージ時に Issue が自動クローズ
5. `git push origin HEAD`（main への push は `auto-approve-gate.sh` でブロック）
6. `gh pr create` で PR 作成（タイトル・変更内容・テストチェックリスト・関連 Issue 含む）
7. `.claude/state.json` の `in_progress` を null に、`completed` 配列に追加

**制約:** `git commit --no-verify` 禁止。PR 本文に `closes #<番号>` 必須。

---

### `/suggest-claude-md`

セッションの会話履歴を分析し、`CLAUDE.md` への追記候補を提案します。

- ファイルの編集は行わず、提案のみ出力
- 対象カテゴリ: 繰り返しパターン・プロジェクトルール・混乱しやすい点・セキュリティ上の注意点

---

## 3. セッション状態管理（`.claude/state.json`）

Claude Code のセッション間で開発進捗を引き継ぐための状態ファイルです。

```json
{
  "last_session": "YYYY-MM-DD",
  "current_branch": "feat/...",
  "status": "in_progress",
  "completed": ["Issue #XX: ...", ...],
  "in_progress": "Issue #XX: ...",
  "known_issues": [...],
  "adr_refs": ["ADR-001", ...]
}
```

`/start-issue` と `/finish-issue` が自動更新します。CLAUDE.md のセッション開始手順で `cat .claude/state.json` を実行することで前回の状態を確認できます。

---

## 4. スクリプト群（`scripts/`）

### `setup-env.sh` — `.env` の生成

1Password から環境変数を取得して `.env` を生成します。

```bash
eval $(op signin)          # 事前に 1Password へサインイン
bash scripts/setup-env.sh  # .env を生成
source .env                # シェルに読み込む
```

**取得元 1Password アイテム:**

| アイテム名 | 取得するフィールド |
|---|---|
| `harness-engineering-test-config` | PROJECT_ID, GITHUB_REPO, APP_NAME, REGION, BILLING_ACCOUNT_ID, WIF_PROVIDER, WIF_SA_PLAN, WIF_SA_DEPLOY, ALERT_EMAIL |
| `api-keys` | GEMINI_API_KEY, OPENAI_API_KEY, GOOGLE_API_KEY, HUGGINGFACEHUB_API_TOKEN, WANDB_API_KEY, NOTION_API_KEY, TAVILY_API_KEY, SERP_API_KEY, LANGCHAIN_API_KEY, NGROK_AUTHTOKEN, LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN, OPEN_ROUTER_API_KEY, X_API_KEY 他 |
| `harness-engineering-test-config` | `discord_webhook_url`（Claude Code Discord 通知用） |

**生成される `.env` の特徴:**
- `TF_VAR_*` プレフィックスも同時に書き出し（terraform コマンドが自動で読み込む）
- `.gitignore` / `.aiignore` 済みのため LLM からは読み取り不可（`settings.json` の `permissions.deny` でも保護）

---

### `update-wif.sh` — WIF 値を 1Password に書き戻す

`terraform apply` 後に Workload Identity Federation の出力値を 1Password へ保存し、`.env` を再生成します。

```bash
bash scripts/update-wif.sh harness-engineering-test-config
source .env
# その後 GitHub Secrets を手動で登録
gh secret set WIF_PROVIDER --body "$WIF_PROVIDER"
gh secret set WIF_SA_PLAN   --body "$WIF_SA_PLAN"
gh secret set WIF_SA_DEPLOY --body "$WIF_SA_DEPLOY"
```

---

### `harness-health.sh` — ハーネス全体の健全性チェック

認証不要な範囲でリポジトリ全体の健全性を確認します（`terraform init`/`plan` は CI に委譲）。

```bash
bash scripts/harness-health.sh
```

**チェック内容:**

| カテゴリ | 確認項目 |
|---|---|
| ツール存在確認 | git, uv, node, npm, terraform, tflint, hadolint, gitleaks, hurl, lefthook, jq |
| 必須ファイル確認 | CLAUDE.md, GEMINI.md, .env.template, lefthook.yml, CI ワークフロー, ADR ファイル, Terraform モジュール |
| セキュリティ | `.env` の gitignore/aiignore 状態、フックスクリプトの bash 構文・実行権限 |
| Terraform フォーマット | `terraform fmt -check`（認証不要） |
| CI プレースホルダー | `ci.yml` 内の未置換変数（`your-gcp-project-id` 等）の検出 |
| カスタムコマンド | `.claude/commands/*.md` の存在確認 |
| ADR 整合性 | `CLAUDE.md` 内パス参照、ADR 件数と承認ステータス |

終了コード: 0（警告あり可）/ 1（エラー）

---

### `test-gate.sh` — `auto-approve-gate.sh` のユニットテスト

`auto-approve-gate.sh` フックの動作を検証するテストスクリプトです。

- ブロック対象の確認: `rm`, `terraform apply`, `curl -X POST`, `git commit --no-verify`
- 通過対象の確認: `ls`, `git status`, `terraform fmt`, `pytest`, `tflint`

本番運用スクリプトではなく、フック改修時の回帰テスト用です。

---

## 5. ローカル開発環境（`docker-compose.yml`）

```bash
source .env          # GEMINI_API_KEY を環境変数に設定
docker compose up    # backend → frontend の順で起動
```

| サービス | ポート | 詳細 |
|---|---|---|
| `backend` | 8080（内部のみ） | FastAPI、ヘルスチェック `/health`（30秒ごと） |
| `frontend` | 80（ホスト公開） | nginx で静的配信、backend が healthy になるまで待機 |

**起動順序の保証:** `frontend` の `depends_on` に `condition: service_healthy` を指定しているため、backend のヘルスチェックが通過してから frontend が起動します。

**開発時の推奨:** Docker ではなく以下の方法でホットリロードが有効：
```bash
# Backend（ホットリロード）
cd backend && uv run uvicorn src.main:app --reload --port 8080

# Frontend（HMR）
cd frontend && npm run dev   # Vite dev server → http://localhost:5173
# vite.config.ts の proxy 設定で /api → http://localhost:8080 に転送
```
