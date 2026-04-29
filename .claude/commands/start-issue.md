# Issue からブランチを作成して作業を開始する

## 使い方
/start-issue <issue番号>

例: /start-issue 42

## 実行手順（この順番で必ず実行すること）

### 1. 前提確認
```bash
source .env
cat .claude/state.json
git status
git branch --show-current
```
現在のブランチが main または前の feature ブランチであることを確認する。
未コミットの変更がある場合は中断して報告する。

### 2. Issue の内容取得
```bash
gh issue view $ARGUMENTS
```
Issue のタイトル・本文・ラベルを確認する。

### 3. ブランチ名の生成ルール
- Issue タイトルを英語の kebab-case に変換する
- プレフィックスは必ず `feat/` とする
- 最大 40 文字に収める
- 記号は `-` のみ使用（`/` は使わない）
- 例: "Add health check endpoint" → `feat/add-health-check-endpoint`
- 例: "Fix CORS error in prod" → `feat/fix-cors-error-in-prod`

### 4. ブランチ作成
```bash
git checkout -b feat/<生成したブランチ名>
```

### 5. state.json の更新
`.claude/state.json` の以下のフィールドを更新する：
- `current_branch`: 作成したブランチ名
- `in_progress`: "Issue #<番号>: <Issueタイトル>"
- `last_session`: 今日の日付（YYYY-MM-DD 形式）
```bash
# 更新後に確認
cat .claude/state.json
```

### 6. 作業計画の提示
Issue の内容を分析して以下を提示する：
- 実装方針（箇条書き 3〜5 項目）
- 変更が必要なファイルの候補
- テスト追加が必要な箇所
- ADR が必要な意思決定があれば明記する
- 完了条件（pytest + vitest が通過すること）

### 7. Ralphループ（自律実装モード）の起動

ユーザーから **「Ralphループで実装して」** または **「自律的に実装して」** と指示された場合のみ、
以下のプロンプトを使って claude CLI を呼び出す：

```bash
claude --max-iterations 20 "$(cat <<'RALPH_PROMPT'
Issue #$ARGUMENTS の実装を完了させてください。

## タスク
1. Issue の内容を確認して実装方針を決定する
2. コードを実装する
3. テストを実行する（stop-gate.sh が自動的にブロック）
4. テストが全て通過したら PR_DESCRIPTION.md を作成する
   - テンプレート: .github/PR_DESCRIPTION.md.template を参照
   - 必須: 変更内容・変更理由・テスト方法セクション（10行以上）
5. pre-finish-gate.sh が通過するまでループを続ける
6. 全ゲート通過後に /finish-issue $ARGUMENTS を実行する

## 完了条件
- pytest 全通過
- vitest 全通過
- PR_DESCRIPTION.md 作成済み（10行以上、必須セクションあり）
- /finish-issue 実行済み
RALPH_PROMPT
)"
```

**Ralphループを使わない場合**（デフォルト）：ステップ6で作業計画を提示して終了する。

## 制約
- ブランチ名は必ず `feat/` または `feature/` プレフィックスを付ける
- main ブランチで直接作業しない
- Issue が存在しない番号を指定された場合はエラーを報告して中断する
- `source .env` が未実行で環境変数が空の場合は警告を出す
