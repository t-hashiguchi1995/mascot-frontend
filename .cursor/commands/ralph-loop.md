# Ralphループ（自律実装モード）

Cursor の Background Agent で Issue を自律的に実装するためのコマンドです。
Claude Code の Stop Hook ベースの Ralphループに相当する、Cursor 版の自律実装フローです。

## 使い方
ralph-loop <issue番号>

例: ralph-loop 42

## 前提条件
- `feat/` ブランチにいること（`start-issue` を先に実行済みであること）
- `.github/PR_DESCRIPTION.md.template` が存在すること

## 実装ループ

以下のループを、**全ての条件が満たされるまで繰り返す**。
最大 20 回のイテレーションを上限とし、超えた場合は現状を報告して停止する。

```
ループ開始
  ├── [実装フェーズ]
  │   Issue #$ARGUMENTS の内容を確認し、コードを実装する
  │
  ├── [テストフェーズ]
  │   cd backend && uv run pytest --tb=short -q
  │   cd ../frontend && npx vitest run
  │   ├── 失敗 → エラーを分析して修正し、ループ先頭に戻る
  │   └── 成功 → 次へ
  │
  ├── [PR_DESCRIPTION.md 作成フェーズ]
  │   PR_DESCRIPTION.md がなければ .github/PR_DESCRIPTION.md.template をもとに作成する
  │   必須セクション: ## 変更内容 / ## 変更理由 / ## テスト方法 / ## セキュリティ考慮 / ## 関連 ADR・ドキュメント（10行以上）
  │
  ├── [品質ゲートフェーズ]
  │   bash .claude/hooks/pre-finish-gate.sh
  │   ├── exit 2 → PR_DESCRIPTION.md を修正し、ループ先頭に戻る
  │   └── exit 0 → 次へ
  │
  └── [完了フェーズ]
      コミット → push → PR 作成 → ループ終了
```

## 完了フェーズの実行手順

### コミット
```bash
git add -A
git commit -m "feat: <変更の要約> (closes #$ARGUMENTS)"
```

### Push
```bash
git push -u origin $(git branch --show-current)
```

### PR 作成
`PR_DESCRIPTION.md` の内容を使い、`.cursor/rules/pr-message-format.mdc` のフォーマットに従って PR を作成する。

```bash
gh pr create \
  --title "<Issue タイトル>" \
  --body "$(cat PR_DESCRIPTION.md)

Closes #$ARGUMENTS" \
  --head $(git branch --show-current)
```

## 安全機構

- **最大イテレーション数**: 20回（超えたら停止して現状報告）
- **テスト連続失敗**: 3回同じ修正を試みて改善しない場合は停止して人間に報告
- **main への push 禁止**: auto-approve-gate.sh が自動ブロック
- **設定ファイル変更禁止**: protect-config.sh が自動ブロック

## 注意事項

Claude Code の Stop Hook と異なり、Cursor には自動ループ機構がありません。
このコマンドは Background Agent が **一度に最後まで実行する** ことを前提としています。
途中で止まった場合は、残ったステップから再開してください。
