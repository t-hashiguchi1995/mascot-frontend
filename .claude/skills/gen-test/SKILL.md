---
name: gen-test
description: 指定ファイルのユニットテストを生成する。pytest（backend）または vitest（frontend）を自動判別し、既存テストパターンを参照して 80% カバレッジを目標にする。
---

# gen-test スキル

対象ファイル: {{args}}

## 手順

1. **対象ファイルの確認**
   - `{{args}}` が `backend/` 配下なら pytest（Python）、`frontend/` 配下なら vitest（TypeScript）を使用
   - ファイルを読んで実装内容・関数・クラスを把握する

2. **既存テストのパターン把握**
   - backend の場合: `backend/tests/` 配下の既存テストを読む
   - frontend の場合: `frontend/src/**/*.test.ts` または `frontend/src/**/*.spec.ts` を読む
   - 命名規則・fixture の使い方・モックのパターンを確認する

3. **カバレッジギャップの特定**
   - backend: `cd backend && uv run pytest --cov=src --cov-report=term-missing {{args}} 2>/dev/null | grep -A 50 "TOTAL"` でカバレッジを確認
   - 未カバーの分岐・エラーパス・エッジケースをリストアップする

4. **テストを生成・追記**
   - 既存テストファイルがあれば追記、なければ新規作成
   - ハッピーパス・エラーパス・エッジケースをすべてカバーする
   - モックは最小限に留め、実際の動作に近いテストを優先する

5. **動作確認**
   - backend: `cd backend && uv run pytest tests/ -k "対象テスト名" --tb=short`
   - frontend: `cd frontend && npx vitest run 対象テストファイル`
   - テストがすべてグリーンになることを確認する

6. **カバレッジ再確認**
   - backend: `cd backend && uv run pytest --cov=src --cov-report=term-missing --cov-fail-under=80`
   - 80% を下回る場合は追加テストを生成する

## 注意事項

- `pyproject.toml` / `vitest.config.ts` の設定を変更しない
- テスト対象ファイルは変更しない（テストファイルのみ編集）
- 外部 API（Google Gemini 等）はモックする（`unittest.mock` または `vi.mock`）
