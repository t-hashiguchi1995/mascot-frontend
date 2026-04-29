---
name: terraform-plan-reviewer
description: terraform plan の出力をADR制約（prevent_destroy, IAM最小権限, WIF）と照合してレビューする
disable-model-invocation: true
---

# terraform-plan-reviewer

`infra/` 配下の変更に対して `terraform plan` を実行し、ADR制約との整合性を確認します。

## 手順

1. **plan 出力の取得**
   ```bash
   cd infra/environments/dev && terraform plan -out=tfplan.tmp 2>&1
   ```
   認証エラーが出た場合は「CI（GitHub Actions）で確認してください」と報告して終了。

2. **ADR-001 チェック（prevent_destroy）**
   - `lifecycle { prevent_destroy = true }` が削除・コメントアウトされていないか
   - `Plan: X to destroy` が含まれていないか
   - 違反があれば 🔴 Critical として報告

3. **ADR-004 チェック（Terraformチェックレイヤー）**
   - `terraform fmt` / `tflint` / `checkov` の結果が CI で通過する変更か
   - モジュール参照が `infra/modules/` 内のものを使っているか
   - 違反があれば 🟡 Warning として報告

4. **IAM 最小権限チェック**
   - `roles/owner` / `roles/editor` の付与がないか
   - サービスアカウントキー（`google_service_account_key`）が作成されていないか
   - WIF の `attribute_condition` が設定されているか（`infra/modules/github_wif/` 参照）
   - 違反があれば 🔴 Critical として報告

5. **結果報告**

```
## Terraform Plan レビュー結果

### 🔴 Critical（即時修正必須）
- [ファイル:行番号] 問題の説明、ADR参照

### 🟡 Warning（修正推奨）
- [ファイル:行番号] 問題の説明

### ✅ 問題なし
- チェックした項目のリスト

### 総評
APPROVE / REQUEST_CHANGES
```

## 参照

- `docs/adr/ADR-001-prevent-destroy.md` — リソース削除保護
- `docs/adr/ADR-004-terraform-check-layers.md` — Terraformチェックレイヤー
- `infra/modules/github_wif/` — WIF モジュール実装
