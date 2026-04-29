---
name: dotenvx
description: dotenvx 環境変数管理のリファレンス。基本コマンド、暗号化、複数環境対応、鍵ローテーション手順、GitHub Actions での使用例。dotenvx の操作・トラブル・鍵ローテ時に使用。
---

# dotenvx

このプロジェクトでの使い方: `dotenvx run -- <command>` でラップして実行。
値の変更: `dotenvx set KEY value`（`.env` を直接編集しない）。

## 基本コマンド

```bash
dotenvx run -- <command>          # .env を読み込んでコマンド実行
dotenvx run -f .env.production -- <command>  # 特定ファイルを指定
dotenvx get KEY                   # 値を取得
dotenvx get                       # 全変数を表示
dotenvx set KEY value             # 値を設定（推奨）
```

## 暗号化

```bash
dotenvx encrypt          # .env を暗号化（DOTENV_PUBLIC_KEY / DOTENV_PRIVATE_KEY を生成）
dotenvx decrypt          # 復号化
```

- `DOTENV_PUBLIC_KEY`: `.env` ファイル内に保存（コミット可）
- `DOTENV_PRIVATE_KEY`: ローカル環境 / CI に設定（**絶対にコミットしない**）
- `.env.keys` は `.gitignore` 済み（`ADR-002` 参照）

## 複数環境

```bash
dotenvx run -f .env.production -- <command>
dotenvx run -f .env -f .env.local -- <command>  # 後が優先
```

環境別の復号キー: `DOTENV_PRIVATE_KEY_PRODUCTION` で自動判定。

## 鍵ローテーション

**CI secret を先に更新してから新暗号文を merge すること**（逆順だと本番が落ちる）。

```bash
# 1. 作業ブランチ作成 + 旧鍵退避
git switch -c chore/rotate-dotenv-key
set +o history
OLD_PRIV="$DOTENV_PRIVATE_KEY"

# 2. 旧鍵で復号（平文に戻す）
DOTENV_PRIVATE_KEY="$OLD_PRIV" dotenvx decrypt

# 3. DOTENV_PUBLIC_KEY を削除して再 encrypt（新しい鍵ペアを生成）
grep -v '^DOTENV_PUBLIC_KEY=' .env > .env.tmp && mv .env.tmp .env
dotenvx encrypt
NEW_PRIV=$(dotenvx get DOTENV_PRIVATE_KEY -f .env.keys)

# 4. CI secret を新鍵に更新（merge より先！）
gh secret set DOTENV_PRIVATE_KEY --body "$NEW_PRIV"

# 5. 新暗号文をコミット・merge
git add .env && git commit -m "chore: rotate dotenv key"
git push && gh pr create --fill

# 6. クリーンアップ
unset OLD_PRIV; set -o history
```

**漏洩時の追加対応**:
- git 履歴の旧暗号文は旧鍵で復号可能 → 暗号化されていた値（DB パスワード・API キー等）も**並行して再発行**
- 履歴から完全除去が必要なら `git filter-repo`（force push 影響大のため慎重に）

## GitHub Actions

```yaml
steps:
  - uses: actions/checkout@v4
  - name: Install dotenvx
    run: curl -sfS https://dotenvx.sh | sh
  - name: Run tests
    env:
      DOTENV_PRIVATE_KEY: ${{ secrets.DOTENV_PRIVATE_KEY }}
    run: dotenvx run -- uv run pytest
```

## 参照

- `ADR-002`: シークレット管理の決定
- `.env.template`: 環境変数テンプレート
- 元スキル: https://github.com/mizchi/skills/tree/main/dotenvx
