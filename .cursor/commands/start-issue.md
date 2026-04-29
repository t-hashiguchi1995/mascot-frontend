# Issue からブランチを作成して作業を開始する

## 使い方
start-issue <issue番号>

例: start-issue 42

## 実行手順

### 1. 前提確認
```bash
cat .claude/state.json
git status
git branch --show-current
```
未コミットの変更がある場合は中断して報告する。
現在のブランチが main または前の feature ブランチであることを確認する。

### 2. Issue の内容取得
```bash
gh issue view $ARGUMENTS
```
Issue のタイトル・本文・ラベルを確認する。

### 3. ブランチ作成
- Issue タイトルを英語の kebab-case に変換する
- プレフィックスは必ず `feat/` とする（最大 40 文字）
- 例: "Add health check endpoint" → `feat/add-health-check-endpoint`

```bash
git checkout -b feat/<生成したブランチ名>
```

### 4. state.json の更新
`.claude/state.json` の以下のフィールドを更新する：
- `current_branch`: 作成したブランチ名
- `in_progress`: "Issue #<番号>: <Issueタイトル>"
- `last_session`: 今日の日付（YYYY-MM-DD 形式）

### 5. 作業計画の提示
Issue の内容を分析して以下を提示する：
- 実装方針（箇条書き 3〜5 項目）
- 変更が必要なファイルの候補
- テスト追加が必要な箇所
- ADR が必要な意思決定があれば明記する
- 完了条件（pytest + vitest が通過すること）

## Ralphループ（自律実装）を使う場合

「Ralphループで実装して」と指示された場合は、`ralph-loop` コマンドを参照してください。

## 制約
- ブランチ名は必ず `feat/` プレフィックスを付ける
- main ブランチで直接作業しない
- Issue が存在しない番号を指定された場合はエラーを報告して中断する
