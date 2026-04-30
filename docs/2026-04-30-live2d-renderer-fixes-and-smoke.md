# 2026-04-30 Live2D レンダラー修正ログ＆自律スモーク（引き継ぎ）

このドキュメントは、`mascot-frontend` の Live2D（Cubism Core直叩き）WebGL レンダラーについて、
表示崩れ（のっぺらぼう、手が増える等）を調査・修正した内容と、Playwright による自律スクショ確認手順をまとめた引き継ぎメモ。

## 目的

- **ブラウザ上でモデルが正しく見える**こと（特に顔のパーツ・差分パーツの切替）
- **自律的に検証できる**こと（dev server 起動→ポート検出→モデル切替→スクショ保存）
- 次回作業時に、何を直し、何が未解決かを追えること

---

## 追加した自律検証（Playwright）

### 依存追加

- `playwright`（devDependency）
- `npx playwright install chromium` 済み

### 実行コマンド

```bash
cd mascot-frontend
npm run smoke:screenshots
```

### 何をするか

`scripts/smoke-screenshots.mjs` が以下を実行する。

- `npm run dev -- --host 127.0.0.1` を **スクリプトから起動**
- Vite のログから `Local: http://localhost:XXXX/` を **自動検出**
- ブラウザを headless 起動し、UI のモデルselectを順番に切り替え
- スクショ保存
- dev server を **確実に停止**（Windowsは `taskkill /T /F` でプロセスツリーまで落とす）

### 出力

- **スクショ**: `artifacts/screenshots/*.png`
  - `single_<Model>.png`
  - `double_<ModelA>_<ModelB>.png`（2体表示ONの1枚）
  - `closeup_Haru.png`（Haruの顔アップを切り出し）
- **ブラウザ console ログ**: `artifacts/logs/smoke-console.log`

### 追加オプション

- `SMOKE_QUERY` 環境変数でクエリ付与できる
  - 例（PowerShell）: `$env:SMOKE_QUERY='debug=1'; npm run smoke:screenshots`
  - 例: `nomask=1`（マスク無効で切り分け）

---

## 表示崩れの主な原因と対応内容

### 1) 反転マスク（Inverted Mask）

- **対応**: `hasIsInvertedMaskBit` を見てマスクαを反転

### 2) ブレンドモード

- **対応**: `drawables.blendModes` を優先してブレンドを選択（0=Normal,1=Add,2=Multiply 想定）
- `constantFlags` 由来のビット判定はフォールバックとして残す

### 3) まばたき/目パラメータ

- Genka-ai がデフォルトで閉眼になりやすいケースがあったため、**Genka-aiのみ**開眼を補正
  - `setParam01()` を導入し、パラメータの min/max に正規化して適用

### 4) `.exp3.json`（表情）

- **対応**: `src/lib/expression.ts` を追加し、表情をロード/適用できるようにした
- UI上で表情selectを表示（モデル側がExpressionsを持つ場合）

### 5) Idle モーション関連

- Idleモーションを複数ロードし、**10〜18秒おきにランダム切り替え**
- motion3.json のフェード in/out を **重みで混ぜる**方式で実装

### 6) `pose3.json`（差分パーツ切替の要）

- **重要**: `pose3.json` の `Groups` 形式がモデルによって異なる
  - A形式: `Groups: [{ Parts: [...] }, ...]`
  - B形式（サンプルで多い）: `Groups: [[{Id,Link}, ...], ...]`
- **対応**: `src/lib/pose.ts` で両形式をサポート
- Poseは主に「手が4つ」「差分パーツが全部出る」系の原因になりやすい

### 7) motion3.json の `Target: "PartOpacity"`

- **重要**: これが未対応だと、部品切替（腕/手など）が正しく動かず表示崩れしやすい
- **対応**: `src/lib/motion.ts` を拡張して `PartOpacity` を `parts.opacities` に適用

---

## 変更した主なファイル

- `src/lib/live2d.ts`
  - クリップマスク/ブレンド/モーション統合/デバッグログゲート（`?debug=1`）など
- `src/lib/motion.ts`
  - fade in/out（重み） + `PartOpacity` 対応
- `src/lib/expression.ts`（新規）
- `src/lib/pose.ts`（新規）
- `scripts/smoke-screenshots.mjs`
  - dev起動→ポート検出→スクショ→停止の自動化
  - Haru顔アップスクショ追加
- `src/App.tsx` / `src/components/Live2DViewer.tsx` / `src/App.css`
  - モデル切替UI、2体表示、表情selectなど

---

## 現状のステータス（2026-04-30時点）

### 改善済み（大きな崩れが減った）

- **Genka-ai**: のっぺらぼう（目が出ない）を補正で改善
- **Hiyori / Natori / Rice / Haru**: 「手が増える」「差分パーツが同時に出る」系は **Pose + PartOpacity対応**で改善傾向

### 残課題

- **Haru**: ユーザー所見として「目が不自然」  
  - `ParamEyeLOpen/ROpen` 自体は正常値（debugログで確認）  
  - それでも「白目/黒目が出ない（線だけに見える）」という症状が残る可能性がある
  - 次アクション案:
    - Haruの目相当のdrawable IDは `Eye*` ではない可能性が高いので、drawablesのID/テクスチャ領域/座標から候補抽出して特定し、マスク/ブレンド/順序を再点検する

- **Mao**: 下半身欠けなどの症状が残る可能性があるが、今回は **スコープ外（無視でOK）** とした

---

## 再開時チェックリスト

1. `npm run smoke:screenshots` を実行し、`artifacts/screenshots/` を確認
2. Haruの目を追う場合は `closeup_Haru.png` を比較
3. 必要なら `SMOKE_QUERY=debug=1` で `artifacts/logs/smoke-console.log` を見る

