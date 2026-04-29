---
name: lock-settings
description: 設定ファイルや hook スクリプトに deny ルールを追加してエージェントによる変更をロックする。新しい hook や設定を追加した PR がマージされた後に実行する。
allowed-tools: []
---

# lock-settings

新しい hook・設定ファイルを追加した後、エージェントが変更できないようにロックする手順。

## 背景

`protect-hooks-config.sh` は hooks セクションのエージェント変更をブロックするが、
`permissions.deny` による明示的なロックは追加の防御層として機能する。

## Step 1 — 保護対象ファイルの特定

以下の場所を起点に、保護すべきファイルを確認する:

```bash
ls .claude/hooks/
cat .claude/settings.json | jq '.permissions.deny'
```

保護候補:
- `.claude/settings.json`（hooks セクション）
- `.claude/hooks/*.sh`
- `lefthook.yml`
- `.github/workflows/*.yml`
- `infra/**/*.tf`

現在 `permissions.deny` に未登録のファイルのみ追加する。

## Step 2 — deny ルールの追加

`settings.json` の `permissions.deny` に各ファイルを追加:

```json
"deny": [
  "Edit(.claude/hooks/new-hook.sh)",
  "Write(.claude/hooks/new-hook.sh)"
]
```

**注意**: ディレクトリ単位ではなくファイル単位で指定する（ディレクトリ指定は新規ファイル作成も防いでしまう）。

`settings.json` の hooks セクションはエージェントが変更できないため、
`permissions.deny` の変更のみ Claude Code で行い、hooks 追加は手動で行う。

## Step 3 — 変更のコミット

```bash
git add .claude/settings.json
git commit -m "chore: add deny rules for <対象ファイル名>"
```

## Step 4 — PR の作成

`/finish-issue` または手動で PR を作成する。
PR 説明にどのファイルをロックしたか・理由を記載する。

## 参照

- `.claude/settings.json` — 現在の deny ルール一覧
- `.claude/hooks/protect-hooks-config.sh` — hooks セクション保護 hook
- `docs/adr/ADR-005-auto-approve-gate.md` — 設計根拠
- 元スキル: https://github.com/sugiyama34/cc_harness
