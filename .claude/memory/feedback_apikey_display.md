---
name: APIキー表示は先頭10文字まで
description: APIキーを確認・表示する際は必ず先頭10文字に切り詰める
type: feedback
---

APIキーを確認・表示する際は先頭10文字のみ表示する（例: `echo ${GEMINI_API_KEY:0:10}...`）。

**Why:** セキュリティ上の理由でキー全体を露出させない。

**How to apply:** `echo`, ログ出力, デバッグ表示など、APIキーの値を確認するすべての場面で適用する。
