# トラブルシューティング

| 症状                               | 確認箇所                                      | 対処                                      |
|------------------------------------|-----------------------------------------------|-------------------------------------------|
| `terraform plan` が認証エラー      | `$WIF_PROVIDER` が空                          | `dotenvx run -- terraform plan` を使用しているか確認 |
| Hook が `BLOCKED` を返す           | `protect-config.sh` のパターンに合致          | シークレットを Secret Manager に移行      |
| CI で `WIF_PROVIDER not found`     | GitHub Secrets 未登録                         | `gh secret set` を再実行                 |
| Docker build が失敗                | `hadolint` / `docker build --check` の出力    | Dockerfile を修正してから再 push          |
| `terraform apply` でリソース削除提案 | `prevent_destroy` ブロックを確認             | 削除意図がないなら `plan` を中止          |
