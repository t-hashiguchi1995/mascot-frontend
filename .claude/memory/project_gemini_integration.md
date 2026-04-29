---
name: Gemini API デモアプリ統合の進捗
description: バックエンド実装済み・フロントエンド未着手。GEMINI_API_KEY が期限切れ
type: project
---

2026-03-15 時点の状況。

**完了:**
- `backend/` に FastAPI + uv (Python 3.12) でバックエンド構築
- routers: text, image, video, audio, embedding, function_calling, structured_output, document, agent（9本）
- pytest ✓ / ruff ✓ / mypy ✓ 全パス
- ADR-006（Gemini API 統合設計）、ADR-007（セッション管理暫定対応）作成
- コミット済み（main ブランチ）

**未着手:**
- フロントエンド（`frontend/` ディレクトリが存在しない）
- モデル一覧の実確認（API キー期限切れのため未実施）

**Why:** rate limit により 2026-03-15 のセッションを中断。翌日再開予定。

**How to apply:**
- 次のセッション開始時は GEMINI_API_KEY の再発行から始める
- `uv` は `.python-version` 削除済みのためそのまま実行可能（PYENV_VERSION=system 不要）
- フロントエンドは `cd /root/workspace/harness-engineering-test` で npm create vite から開始
