# 実装完了後に PR を作成する

## 使い方
/finish-issue <issue番号>

例: /finish-issue 42

## 実行手順（この順番で必ず実行すること）

### 1. 前提確認
```bash
git branch --show-current
cat .claude/state.json
```
- 現在のブランチが `feat/` または `feature/` で始まることを確認する
- main ブランチで実行された場合は即座に中断して「feature ブランチで実行してください」と報告する

### 2. テスト全通過確認（必須）
```bash
cd backend && uv run pytest --tb=short -q
cd ../frontend && npx vitest run
```
- テストが1件でも失敗している場合は、PR 作成せずに「テストを修正してから再実行してください」と報告して中断する
- **テスト失敗時は push しない**

### 2.5. PR_DESCRIPTION.md の品質ゲート確認（必須）
```bash
bash .claude/hooks/pre-finish-gate.sh
```
- `pre-finish-gate.sh` が exit 2 を返した場合は PR 作成せず、指示に従って `PR_DESCRIPTION.md` を修正する
- テンプレート: `.github/PR_DESCRIPTION.md.template` を参照
- 必須セクション: `## 変更内容` / `## 変更理由` / `## テスト方法`（合計 10 行以上）

### 3. Issue の内容確認
```bash
gh issue view $ARGUMENTS
```
Issue タイトル・本文を確認し、PR の説明文に使う。

### 4. 変更内容の確認
```bash
git diff --stat HEAD
git status
```
変更ファイルの一覧を確認する。

### 5. コミット
```bash
git add -A
git commit -m "feat: <変更の要約> (closes #$ARGUMENTS)"
```
コミットメッセージの形式：
- 先頭は `feat:` `fix:` `docs:` `refactor:` `test:` のいずれか
- 末尾に `(closes #<issue番号>)` を付ける
- 日本語・英語どちらでも可
- 例: `feat: ヘルスチェックエンドポイントを追加 (closes #42)`

### 6. feature ブランチへ push
```bash
git push origin HEAD
```
main/master への push は auto-approve-gate.sh でブロックされる。

### 7. PR 作成
```bash
gh pr create \
  --title "<Issue タイトル>" \
  --body "## 変更内容

<変更の要約を3〜5行で記述>

## 関連 Issue
Closes #$ARGUMENTS

## テスト
- [ ] pytest 全通過
- [ ] vitest 全通過
- [ ] 手動動作確認（必要な場合）

## 備考
<ADR の更新・依存パッケージの変更など特記事項があれば記載>" \
  --head $(git branch --show-current)
```

### 8. state.json の更新
`.claude/state.json` を更新する：
- `in_progress`: null に変更
- `completed` 配列の先頭に "Issue #<番号>: <タイトル>" を追加
- `last_session`: 今日の日付
```bash
cat .claude/state.json
```

### 9. 完了報告
作成した PR の URL を報告する。

## 制約
- テスト未通過では絶対に push しない
- `git commit --no-verify` は禁止（hooks が必須）
- main ブランチで実行しない
- PR は必ず `closes #<issue番号>` を本文に含める（CI が Issue を自動クローズするため）
