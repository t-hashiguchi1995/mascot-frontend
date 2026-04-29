# インフラセットアップ手順

## ステップ7: Workload Identity Federation（現在のステップ）

```bash
# 前提: DOTENV_PRIVATE_KEY が環境変数に設定済み
# export DOTENV_PRIVATE_KEY="$(grep DOTENV_PRIVATE_KEY .env.keys | cut -d= -f2)"

dotenvx run -- gcloud services enable iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com cloudresourcemanager.googleapis.com \
  artifactregistry.googleapis.com run.googleapis.com \
  storage.googleapis.com billingbudgets.googleapis.com secretmanager.googleapis.com

# Terraform state バケット作成（鶏と卵問題のため手動）
dotenvx run -- sh -c 'gcloud storage buckets create "gs://${PROJECT_ID}-tfstate" \
  --location=$REGION --uniform-bucket-level-access --public-access-prevention'
dotenvx run -- sh -c 'gcloud storage buckets update "gs://${PROJECT_ID}-tfstate" --versioning'

# infra/modules/github_wif/ を作成して apply
cd infra/environments/dev && dotenvx run -- terraform init && dotenvx run -- terraform apply

# WIF 値を dotenvx で更新 → GitHub Secrets 登録
dotenvx run -- bash scripts/update-wif.sh harness-engineering-test-config
dotenvx run -- sh -c 'gh secret set WIF_PROVIDER --body "$WIF_PROVIDER"'
dotenvx run -- sh -c 'gh secret set WIF_SA_PLAN   --body "$WIF_SA_PLAN"'
dotenvx run -- sh -c 'gh secret set WIF_SA_DEPLOY --body "$WIF_SA_DEPLOY"'
```

## ステップ8: Artifact Registry

```bash
# infra/environments/dev/main.tf に module "artifact_registry" を追記してから:
cd infra/environments/dev && terraform apply
terraform output -json | jq -r '.artifact_registry_url.value // empty'
# → 取得した URL を ci.yml の REPOSITORY に反映
```

## ステップ9: 予算アラート

```bash
# infra/modules/billing/main.tf を作成後:
# infra/environments/dev/main.tf に module "billing" を追記してから:
cd infra/environments/dev && terraform apply
```
