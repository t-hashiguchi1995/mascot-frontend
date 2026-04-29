# 設計仕様: コンテキスト依存 stop-gate（変更レイヤー検知）

**日付:** 2026-04-11  
**ステータス:** 承認済み  
**関連 ADR:** ADR-005（自動承認ゲート）、ADR-014（stop-gate サーキットブレーカー）

---

## 背景・問題

現行の `stop-gate.sh` はセッション終了時に pytest・vitest・Playwright・Hurl を**無条件で全実行**する。チャットのみ・ドキュメント編集・設定ファイル参照など、コードを一切変更していないセッションでも重いテストが走り、開発体験を損なっている。

---

## 目標

- コードを変更していないセッションではテストを実行しない
- 変更されたレイヤー（frontend / backend / infra）に対応するテストのみ実行する
- 設定ファイル・ドキュメントの変更ではテストをスキップする
- 既存のサーキットブレーカー・無限ループ防止ロジックは維持する

---

## アーキテクチャ

### コンポーネント

```
.claude/hooks/
├── detect-changed-layers.sh   # 新規: 変更レイヤー検知（単一責任）
├── record-session-files.sh    # 新規: PostToolUse でファイルパスを記録
├── stop-gate.sh               # 改修: detect-changed-layers を source してテスト選択
└── (既存 hooks は変更なし)

.claude/
└── settings.json              # 改修: record-session-files の PostToolUse hook 追加

/tmp/
└── claude-session-files-<PROJECT_HASH>  # セッション中のみ存在する一時ファイル
```

### データフロー

```
[PostToolUse: Write|Edit|MultiEdit]
    ↓ record-session-files.sh
    ↓ CLAUDE_TOOL_INPUT から file_path を jq で抽出
    ↓ /tmp/claude-session-files-<hash> に追記

[Stop hook: stop-gate.sh]
    ↓ detect-changed-layers.sh を source
    ↓   ├─ セッションログを読む（未コミット変更）
    ↓   └─ git diff HEAD --name-only（コミット済み変更）
    ↓   → run_frontend / run_e2e / run_backend / run_hurl / run_infra フラグを設定
    ↓ フラグに応じたテストのみ実行
    ↓ セッションログを削除
```

---

## レイヤーマッピング

変更ファイルのパスを以下の優先順で判定する:

| 優先順 | パターン | 動作 |
|--------|----------|------|
| 1 | `docs/**`、`*.md` | スキップ（フラグなし） |
| 2 | `*.json`、`*.toml`、`*.yml`（設定ファイル） | スキップ（設定保護フックが担当） |
| 3 | `frontend/e2e/**` | `run_e2e=1` |
| 4 | `frontend/**` | `run_frontend=1` |
| 5 | `tests/api/**` | `run_backend=1`、`run_hurl=1` |
| 6 | `backend/**` | `run_backend=1` |
| 7 | `infra/**` | `run_infra=1` |

---

## detect-changed-layers.sh 仕様

**入力:** セッションログ（`/tmp/claude-session-files-<hash>`）＋ `git diff HEAD --name-only`  
**出力:** 以下の変数を `source` 経由で stop-gate.sh に渡す

```bash
run_frontend=0   # vitest を実行するか
run_e2e=0        # playwright を実行するか
run_backend=0    # pytest を実行するか
run_hurl=0       # hurl を実行するか（run_backend=1 の場合のみ意味を持つ）
run_infra=0      # terraform チェックを実行するか
```

変更ファイルはセッションログと git diff の**和集合**（重複排除）を使用する。

---

## record-session-files.sh 仕様

**トリガー:** PostToolUse（`Write|Edit|MultiEdit` マッチャー）  
**環境変数:** `CLAUDE_TOOL_INPUT`（JSON）から `file_path` または `path` を抽出  
**処理:** 抽出したパスをセッションログに追記（空の場合は何もしない）

---

## stop-gate.sh 改修仕様

### 変更点

1. セッションログのパス定義を先頭に追加
2. `source detect-changed-layers.sh` を呼び出し
3. 全フラグが `0` の場合は即 `exit 0`（テストなし）
4. 各テストブロックをフラグで条件分岐
5. 末尾でセッションログを削除（成功・失敗・サーキットブレーカー全パス）

### スキップ時の出力例

```
INFO: 変更なし（チャット・ドキュメント・設定のみ）。テストをスキップします。
```

---

## エッジケース

| ケース | 動作 |
|--------|------|
| `backend/` と `frontend/` 両方変更 | 両方のテストを実行 |
| セッションログが存在しない | git diff のみで判定 |
| git diff も空 | テストなし、即 exit 0 |
| `tests/api/` 変更 + バックエンド未起動 | hurl スキップ（INFO メッセージ維持） |
| `frontend/e2e/` のみ変更 | vitest スキップ、playwright のみ実行 |
| 設定ファイルのみ変更 | テストなし（設定保護フックが担当済み） |

---

## 変更ファイル一覧

| ファイル | 変更種別 |
|----------|----------|
| `.claude/hooks/detect-changed-layers.sh` | 新規 |
| `.claude/hooks/record-session-files.sh` | 新規 |
| `.claude/hooks/stop-gate.sh` | 改修 |
| `.claude/settings.json` | 改修（PostToolUse hook 追加） |

---

## 完了条件

- チャットのみのセッションで stop-gate がテストを実行しない
- `frontend/` のみ変更時に pytest が実行されない
- `backend/` のみ変更時に vitest・playwright が実行されない
- `docs/` のみ変更時に全テストがスキップされる
- 既存のサーキットブレーカー（連続3回失敗でバイパス）が引き続き機能する
