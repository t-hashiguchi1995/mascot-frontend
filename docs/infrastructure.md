# インフラストラクチャ

Terraform による GCP インフラ構成とシークレット管理フローを説明します。

---

## 1. 全体構成

```
infra/
├── environments/
│   └── dev/
│       ├── main.tf       ← モジュール呼び出し + outputs
│       ├── variables.tf  ← 入力変数定義
│       ├── versions.tf   ← プロバイダーバージョン固定
│       └── backend.tf    ← tfstate の GCS バックエンド設定
│
└── modules/
    ├── github_wif/       ← GitHub Actions ↔ GCP 認証（キーレス）
    ├── artifact_registry/← Docker イメージレジストリ
    └── billing/          ← 予算アラート
```

変数はすべて `TF_VAR_*` 環境変数経由で渡します（`source .env` で自動注入）。

---

## 2. Terraform モジュール

### `modules/github_wif` — Workload Identity Federation

GitHub Actions が GCP にアクセスするためのキーレス認証基盤です。サービスアカウントキーを発行せず、GitHub の OIDC トークンで認証します。

**作成するリソース:**

| リソース | 用途 |
|---|---|
| Workload Identity Pool | GitHub → GCP OIDC 連携のプール |
| Workload Identity Provider | `token.actions.githubusercontent.com` を受け入れ |
| SA `<app>-plan` | `terraform plan` 用（読み取り専用権限） |
| SA `<app>-deploy` | Docker push / Cloud Run deploy 用（書き込み権限） |

**出力値:**

| 出力 | 使途 |
|---|---|
| `wif_provider` | `WIF_PROVIDER` GitHub Secret に登録 |
| `plan_sa_email` | `WIF_SA_PLAN` GitHub Secret に登録 |
| `deploy_sa_email` | `WIF_SA_DEPLOY` GitHub Secret に登録 |

初回 apply 後は `update-wif.sh` で 1Password に書き戻し、GitHub Secrets を手動登録します（詳細は [開発ワークフロー](development-workflow.md#update-wifsh--wif-値を-1password-に書き戻す)）。

---

### `modules/artifact_registry` — Docker イメージレジストリ

バックエンド Docker イメージを保管する GCP リージョナルレジストリです。

- リージョン: `asia-northeast1`（東京）
- イメージ命名規則: `<region>-docker.pkg.dev/<project>/<app>/backend:<sha>`
- `deploy_sa_email`（WIF モジュールの出力）に push 権限を付与

---

### `modules/billing` — 予算アラート

GCP の請求額が閾値を超えたときにメールで通知します。

| 閾値 | 通知タイミング |
|---|---|
| 50% | 予算の半分に達したとき |
| 90% | 予算の 90% に達したとき |
| 100% | 予算超過時 |

`alert_email`（1Password から取得）にアラートを送信します。Cloud Billing Budget API が必要です。

---

## 3. Terraform 状態管理

tfstate は GCS バケットで管理します（ローカルに持たない）。

| 項目 | 値 |
|---|---|
| バケット名 | `${PROJECT_ID}-tfstate` |
| リージョン | `asia-northeast1` |
| 設定 | バージョニング有効、uniform bucket-level access |

バケット自体は「鶏と卵問題」のため Terraform 管理外（初回のみ手動作成）:
```bash
gcloud storage buckets create "gs://${PROJECT_ID}-tfstate" \
  --location=$REGION --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update "gs://${PROJECT_ID}-tfstate" --versioning
```

---

## 4. シークレット管理フロー

```
1Password（真実のソース）
│
├─ ローカル開発
│   bash scripts/setup-env.sh  →  .env（gitignore / aiignore 済み）
│                                    ↓
│                                  source .env  →  terraform / gcloud コマンド
│
├─ CI / GitHub Actions
│   GitHub Secrets（手動登録）
│   ├─ WIF_PROVIDER, WIF_SA_PLAN, WIF_SA_DEPLOY（terraform apply 後に登録）
│   └─ BILLING_ACCOUNT_ID, ALERT_EMAIL, ANTHROPIC_API_KEY
│
└─ 本番（Cloud Run）
    GCP Secret Manager
    └─ gemini-api-key  →  --set-secrets=GEMINI_API_KEY=gemini-api-key:latest
```

**設計原則（[ADR-002](adr/ADR-002-secret-manager.md)）:**
- シークレットのハードコードは `protect-config.sh` フックでブロック
- `.env` は `settings.json` の `permissions.deny` により LLM から読み取り不可

---

## 5. GCP リソース一覧

| リソース | 種別 | 管理方法 |
|---|---|---|
| Cloud Run（`api`） | バックエンド API | terraform apply 後に `ci.yml` が自動デプロイ |
| Cloud Storage（frontend バケット） | フロントエンド SPA | `ci.yml` が `gcloud storage rsync` で更新 |
| Artifact Registry | Docker イメージ | `modules/artifact_registry` |
| Secret Manager | GEMINI_API_KEY | 手動登録（`gcloud secrets create`） |
| Workload Identity Federation | キーレス認証 | `modules/github_wif` |
| Cloud Billing Budget | 予算アラート | `modules/billing` |

**重要:** GCP リソースの手動変更は禁止（Terraform 経由のみ）。誤って手動変更した場合、次回 `terraform plan` で差分が検出されます。

---

## 6. 必要な GCP API

初回セットアップ時に有効化が必要です:

```bash
gcloud services enable \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  cloudresourcemanager.googleapis.com \
  artifactregistry.googleapis.com \
  run.googleapis.com \
  storage.googleapis.com \
  billingbudgets.googleapis.com \
  secretmanager.googleapis.com
```

---

## 7. デプロイフロー（main マージ後）

```
git push origin main
  │
  ├─ [backend 変更あり]
  │   backend-test（ruff / bandit / mypy / pytest / Trivy）
  │     └─ backend-deploy
  │         ├─ docker build + Trivy イメージスキャン
  │         ├─ Artifact Registry push（:sha + :latest タグ）
  │         ├─ Cloud Run デプロイ（0〜3 インスタンス、512 MiB）
  │         └─ backend-smoke（hurl ヘルスチェック）
  │
  └─ [frontend 変更あり]
      frontend-test（oxlint / tsc / vitest / Trivy）
        └─ frontend-deploy
            ├─ Vite ビルド
            └─ GCS rsync（アセット: 長期キャッシュ、HTML: キャッシュ禁止）
```

Cloud Run の設定:
- `--min-instances=0`（コールドスタートあり）
- `--max-instances=3`
- `--concurrency=80`
- `--cpu=1 --memory=512Mi`
- `--allow-unauthenticated`
