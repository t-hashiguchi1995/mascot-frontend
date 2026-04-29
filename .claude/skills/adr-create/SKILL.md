---
name: adr-create
description: ADRを新規作成する。次のADR番号を自動採番し、docs/adr/ にテンプレートファイルを生成する。使い方: /adr-create "タイトル"
---

# adr-create

引数: `{{args}}` （例: `"複合コマンドガードの導入"`）

## 手順

1. **次のADR番号を採番**
   ```bash
   ls docs/adr/ADR-*.md | sort | tail -1 | grep -oP 'ADR-\K\d+' | awk '{printf "%03d", $1+1}'
   ```

2. **ファイル名を決定**
   - タイトル（`{{args}}`）をkebab-caseに変換
   - 例: `"複合コマンドガードの導入"` → `compound-command-guard`
   - ファイル名: `docs/adr/ADR-{番号}-{kebab-case}.md`

3. **ADRファイルを作成**

以下のテンプレートで生成してください：

```markdown
# ADR-{番号}: {タイトル}

## ステータス
Proposed

## コンテキスト
<!-- なぜこの決定が必要になったか。背景・問題・制約を記述 -->

## 決定
<!-- 何を決定したか。具体的な実装方針を記述 -->

## 結果
- 良い点: 
- 悪い点: 
- トレードオフ: 
```

4. **完了報告**
   - 作成したファイルパスを報告
   - 次のステップ（内容を埋めてステータスを Accepted に更新）を案内

## 参照

- 既存ADR: `docs/adr/`
- ADRステータス: Proposed → Accepted / Rejected / Superseded
