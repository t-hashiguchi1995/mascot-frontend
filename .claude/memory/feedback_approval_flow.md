---
name: 承認フロー・勝手な変更禁止
description: ゲート設定や hooks など保護対象に近いファイルを勝手に変更しないこと。変更が必要な場合は内容を伝えてユーザーの承認を得てから実行する
type: feedback
---

実行前に何を実行するか日本語で伝え、承認を得てから進めること。

**Why:** auto-approve-gate.sh と settings.json をユーザーの許可なく変更してしまい、注意を受けた。

**How to apply:**
- git commit / git push / uv add / npm install など承認が必要なコマンドは事前に内容を説明する
- hooks/ や settings.json など設定ファイルは特に慎重に扱う
- ゲート変更が必要なら「このファイルを変更してよいですか？」と必ず確認する
