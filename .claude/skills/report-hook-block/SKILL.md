---
name: report-hook-block
description: PreToolUse hook が正当な操作をブロックしたとき GitHub Issue を作成してポリシー見直しを依頼する。auto-approve-gate や block-add-all が過剰ブロックしたときに使用。使い方: /report-hook-block "何をしようとしていたか"
allowed-tools: Bash, Read
---

# report-hook-block

引数: `{{args}}` （例: `"uv run ruff check . && uv run mypy src/ を実行しようとしていた"`）

## 手順

### Step 1 — ブロック内容の特定

会話のコンテキストから以下を確認する:

1. **どの hook がブロックしたか** — スクリプト名（例: `auto-approve-gate.sh`, `block-add-all.sh`）
2. **試みたコマンド** — ブロックされた正確なコマンド
3. **エラーメッセージ** — hook が出力した BLOCKED メッセージ全文

### Step 2 — hook の現行ルールを確認

対象 hook を読んでブロック理由を特定する:

```bash
# auto-approve-gate.sh: BLOCK_REASONS と split_and_validate_compound_command を確認
cat .claude/hooks/auto-approve-gate.sh

# block-add-all.sh: git add パターンを確認
cat .claude/hooks/block-add-all.sh
```

どの正規表現パターンがマッチしてブロックされたかを特定する。

### Step 3 — 修正案の起草

具体的な提案を作成する（例）:
- `auto-approve-gate.sh`: BLOCK_REASONS から削除すべきパターン、または `split_and_validate_compound_command` への例外追加
- `block-add-all.sh`: 正当な一括ステージングのユースケースがある場合の除外条件

### Step 4 — GitHub Issue の作成

```bash
# ラベルが存在しない場合は先に作成
gh label create hook-policy \
  --description "hook ルールが厳しすぎる / 更新が必要" \
  --color D93F0B 2>/dev/null || true

gh issue create \
  --title "hook-policy: <hook名> が <操作の概要> をブロック" \
  --label hook-policy \
  --body-file - <<'EOF'
## ブロックされた操作

**Hook:** `<hook-script-name>`
**試みたコマンド:** `<the command>`
**エラーメッセージ:**

    <エラーメッセージ全文、4スペースインデント>

## 問題の説明

<なぜこのブロックが現在のユースケースで過剰なのか 1〜2 文>

## 提案する修正

<具体的な変更案 — 正規表現パターン、除外ルール、ポリシー変更など>

## 発生したコンテキスト

<どのような作業中にこのブロックが発生したか>
EOF
```

Issue URL を表示して完了。

### Step 5 — 代替手段の提案

Issue 作成後、ブロックされた操作の代替アプローチをユーザーに提案して作業を継続できるようにする。

## 参照

- `.claude/hooks/auto-approve-gate.sh` — メインゲート
- `.claude/hooks/block-add-all.sh` — git add 一括ブロック
- `docs/adr/ADR-005-auto-approve-gate.md` — 設計根拠
- 元スキル: https://github.com/sugiyama34/cc_harness
