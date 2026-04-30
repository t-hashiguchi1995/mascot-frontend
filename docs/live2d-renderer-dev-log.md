# Live2D WebGL レンダラー 開発ログ

Phase 1 実装（2026-04-29）で発生したバグと解決策の記録。
同じ落とし穴を繰り返さないための参照ドキュメント。

---

## バグ一覧

### Bug-01: TypeScript triple-slash reference パスが間違い

**症状**: `tsc` がコンパイルエラー「ファイルが見つからない」  
**原因**: `src/types/live2d.d.ts` 内の `/// <reference path>` に `../../../` (3階層) を指定したが、  
`src/types/` から `public/Core/` までは `../../` (2階層) が正しかった。  
さらに `@typescript-eslint/triple-slash-reference` ルールが `<reference path>` 自体を禁止。  
**解決**: `/// <reference path>` を削除し、`tsconfig.app.json` の `include` 配列に  
`"public/Core/live2dcubismcore.d.ts"` を追加して型を取り込む。

---

### Bug-02: テクスチャが上下逆（UV V 座標未反転）

**症状**: キャラクターのテクスチャが上下逆（服の柄などが天地逆転）  
**原因**: Live2D UV の V 原点（0 = 画像上端）と WebGL テクスチャ UV の V 原点（0 = 画像下端）が逆。  
**解決**: 頂点シェーダーに `vUV = vec2(aUV.x, 1.0 - aUV.y)` を追加。  

```glsl
// 修正前
vUV = aUV;

// 修正後
vUV = vec2(aUV.x, 1.0 - aUV.y);
```

---

### Bug-03: 半透明部分に黒縁（premultipliedAlpha の不一致）

**症状**: キャラクターの輪郭に黒いフリンジが出る  
**原因**: WebGL コンテキストのデフォルト `premultipliedAlpha: true` は、  
レンダラーの出力がプリマルチプライ済みアルファであることを前提とする。  
しかし本実装は素のアルファ（straight alpha）でブレンドしているため、  
ブラウザがキャンバスを合成する際に色が2重にマルチプライされる。  
**解決**: コンテキスト取得時に `premultipliedAlpha: false` を指定。

```typescript
// 修正前
canvas.getContext('webgl', { alpha: true })

// 修正後
canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false })
```

---

### Bug-04: キャラクターが上下逆（Y 軸方向の誤り）

**症状**: キャラクター全体が上下逆さまに表示される  
**原因**: プロジェクション変換の Y スケールを `-2*ppu/ch`（負値）にしていたため  
モデル座標の Y-UP をひっくり返してしまっていた。  
Live2D モデルの座標系は Cubism Editor と同じ **Y-UP**（Y 正方向 = 上）であり、  
WebGL クリップ空間も Y-UP なので反転は不要。  
**解決**: `trans[1]` を正値に変更。

```typescript
// 修正前（誤り）
this.trans[1] = -2 * ppu / ch;

// 修正後（正しい）
this.trans[1] =  2 * ppu / ch;  // Y-UP model → Y-UP clip space, no flip needed
```

**確認方法**: `physics3.json` の重力設定 `"Y": -1.0` が Y-UP 座標系の証拠  
（重力が下 = 負 Y 方向）。

---

### Bug-05: 顔が白紙（クリップマスク未実装）

**症状**: キャラクターの顔に目・眉・口が一切表示されず、のっぺりした白/肌色の顔になる  
**原因（2段階）**:  
1. Live2D の目・口等のパーツは「マスク drawable」でクリッピングされる。  
   マスク drawable（目の輪郭形状など）が普通の drawable としてメインキャンバスに描画されると、  
   顔のパーツ上に不透明な形状が重なり、実際の顔パーツが隠れる。  
2. 「マスク付き drawable」（目白、虹彩、瞳孔等）はクリップマスク処理が必要だが、  
   マスクなしで描画すると正しく表示されない場合がある。  

**解決**: FBO（オフスクリーンフレームバッファ）を使ったクリップマスクを実装。

```
処理フロー:
1. load() 時: 全 drawable のマスクとして使われるインデックスを maskOnlySet に収集
2. render() ループ: maskOnlySet に含まれる drawable はスキップ（メインキャンバス非描画）
3. マスク付き drawable i の描画前:
   a. FBO に切り替え、クリア
   b. d.masks[i] の各マスク drawable をシンプルなシェーダーで FBO に描画（アルファのみ）
   c. メインキャンバスに戻す
   d. masked シェーダーで drawable i を描画（FBO テクスチャをサンプリングして discard）
```

**追加したシェーダー**:
- `MASK_FRAG_SRC`: マスク形状を FBO に焼くシェーダー（アルファ値のみ出力）
- `MASKED_VERT_SRC`: クリップ座標から mask UV (`vMaskUV`) を計算する頂点シェーダー
- `MASKED_FRAG_SRC`: `vMaskUV` でマスクをサンプリングし、`maskA < 0.005` なら `discard`

---

## セキュリティ考慮事項

### S-01: モデルファイルの入力検証なし（低リスク）

`model3.json` のレスポンスを `as Model3Json` でキャストしており、実行時バリデーションなし。  
**影響範囲**: `FileReferences.Moc` と `FileReferences.Textures` が不正な値の場合、  
`fetch()` が失敗してエラーになる（悪意のあるコード実行には至らない）。  
**対処**: モデルファイルは `public/` 以下の同一オリジンファイルのみを参照。  
ユーザー入力から URL を構築していないため SSRF リスクなし。  
将来的にユーザーがモデルをアップロードできる機能を追加する場合は、  
サーバー側で `FileReferences` の値をホワイトリスト検証すること。

### S-02: `moc._release()` は内部 API（SDK バージョン依存）

`Moc` の解放に `_release()` を使用しているが、これは Cubism Core の内部/非公式 API。  
公式の TypeScript 型定義に含まれていない場合がある。  
**影響**: SDK バージョンアップ時に動作しなくなる可能性。  
**対処**: `dispose()` 実装時に SDK のリリースノートを確認すること。

### S-03: 高 DPR 環境でのマスクテクスチャの GPU メモリ消費

マスク FBO テクスチャはキャンバスのピクセルサイズで作成される。  
`devicePixelRatio=3` の端末（一部 Android タブレット）で  
displayH=600px の場合: `450×600×3 = 1350×1800 px` = 約 9.7MB の VRAM 使用。  
**対処**: `dpr = Math.min(window.devicePixelRatio || 1, 2)` で DPR を 2 以下に制限推奨。

### S-04: StrictMode でのリソースリーク（理論上）

React StrictMode はコンポーネントを 2 回マウント/アンマウントする。  
`Live2DViewer.tsx` には `disposed` フラグがあり、cleanup 後の `render()` 呼び出しを防ぐが、  
`load()` が途中でエラーを投げた場合（テクスチャ読み込み失敗等）に  
部分的に初期化された WebGL リソースがリークする可能性がある。  
**対処**: 現状 mascot アプリの用途では許容範囲。本番化時は `load()` に  
try/catch + partial cleanup を追加すること。

---

## 未実装の既知の制限

| 機能 | 状態 | 備考 |
|---|---|---|
| 物理演算（揺れ骨） | **実装済み** (2026-04-30) | `src/lib/physics.ts` — `physics3.json` 解析・ペンデュラムシミュレーション |
| モーションファイル再生 | **実装済み** (2026-04-30) | `src/lib/motion.ts` — Bezier/Linear/Stepped キーフレーム。Idle モーション自動再生 |
| 表情ファイル | 未実装 | `.exp3.json` |
| マスクのフレーム間キャッシュ | 未実装 | 現在は毎フレーム FBO を再描画（許容範囲） |
| 複数モデル表示 | 未実装 | 必要になったら `Live2DRenderer` をインスタンスごと分離 |

### DPR 上限修正（S-03）

`dpr = Math.min(window.devicePixelRatio || 1, 2)` を `live2d.ts` に適用済み（2026-04-30）。

---

## 動作確認済み環境

- Chromium ベースブラウザ（Edge, Chrome）
- Live2D Cubism Core SDK v6（`public/Core/live2dcubismcore.min.js`）
- モデル: Genka-ai (`genk-ai1.2.model3.json`)
