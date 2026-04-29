---
name: report-doc-conflict
description: ドキュメント間の矛盾した指示が作業を妨げたとき GitHub Issue を作成する。CLAUDE.md・ADR・スキルファイル間の競合を発見したときに使用。使い方: /report-doc-conflict "競合の説明"
allowed-tools: Bash, Read, Glob
---

# report-doc-conflict

引数: `{{args}}` （例: `"CLAUDE.md の禁止事項と ADR-005 の auto-approve-gate 設計が矛盾している"`）

## 手順

### Step 1 — 競合箇所の特定

会話のコンテキストと引数をもとに、矛盾している箇所を特定する。

1. **ファイル A** — パスと該当箇所（行番号付き）
2. **ファイル B** — パスと該当箇所（行番号付き）
3. **矛盾の内容** — 2つの指示がどう相反するかを明確に

照合先:
- `CLAUDE.md` / `.claude/sessions/latest-summary.md`
- `.claude/skills/*/SKILL.md`
- `docs/adr/ADR-*.md`
- `.cursor/rules/*.mdc`

ファイルを実際に読んで確認すること（記憶だけで判断しない）。

### Step 2 — 影響の評価

- どのタスクを実行中に競合を発見したか
- どちらの指示に従ったか / 従わなかったか
- 手戻り・誤実装・作業ブロックが発生したか

### Step 3 — 解決案の起草

- **ファイル A を更新**: 理由付きで
- **ファイル B を更新**: 理由付きで
- **両方を更新**: 新しい一貫した指示に
- **議論が必要**: 正解が不明な場合

### Step 4 — GitHub Issue の作成

```bash
# ラベルが存在しない場合は先に作成
gh label create docs-conflict \
  --description "プロジェクトドキュメントの矛盾した指示" \
  --color 0075CA 2>/dev/null || true

gh issue create \
  --title "docs-conflict: <矛盾の短い概要>" \
  --label docs-conflict \
  --body-file - <<'EOF'
## 競合した指示

### 箇所 1
**ファイル:** `<file-path>` (行 X–Y)

    <引用テキスト、4スペースインデント>

### 箇所 2
**ファイル:** `<file-path>` (行 X–Y)

    <引用テキスト、4スペースインデント>

## 矛盾の内容

<2つの指示がどう相反するかの説明>

## 影響

<どのタスクがブロックされたか / 手戻りが発生したか>

## 解決案

<具体的な修正提案。可能なら修正後のテキストを引用>
EOF
```

Issue URL を表示して完了。

### Step 5 — 暫定対応の合意

Issue 作成後、どちらの指示に従って作業を継続するかをユーザーに確認する。

## 参照

- `docs/adr/` — ADR 一覧
- `CLAUDE.md` — プロジェクトルール
- `.claude/skills/` — スキル定義
- 元スキル: https://github.com/sugiyama34/cc_harness
