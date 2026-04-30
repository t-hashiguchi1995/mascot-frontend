# ADR-003: Live2D WebGL レンダラーを Core SDK 直接実装とする

- **ステータス**: 承認済み
- **日付**: 2026-04-29
- **決定者**: 開発チーム

---

## コンテキスト

Live2D キャラクターを Web ブラウザで表示するために、Live2D Cubism SDK の WebGL レンダラーを実装する必要がある。
SDK には 2 層が存在する:

- **Cubism Core SDK**: C++/WASM の低レイヤーAPI。`Moc`・`Model`・`Drawables`・`Parameters` などを提供。レンダラーは含まない。
- **Cubism Framework (Web)**: Core 上のフレームワーク。TypeScript 製のフル機能レンダラーを含むが、バンドルサイズが大きく、React との統合が複雑。

---

## 決定

**Core SDK を直接使用し、WebGL レンダラーをスクラッチ実装する。**

---

## 理由

1. **バンドルサイズ**: Framework 全体を取り込むと ~300KB 増加。Core + 独自レンダラーは最小限。
2. **React 統合の単純さ**: Framework のライフサイクル管理と React の cleanup サイクルが競合する。
3. **学習コスト**: Framework は独自抽象（CubismFramework.initialize 等）が多く、React プロジェクトへの組み込みが煩雑。
4. **制御性**: 独自実装ならシェーダーのカスタマイズ（将来の視線エフェクト等）が容易。

---

## トレードオフ

| メリット | デメリット |
|---|---|
| バンドル軽量 | クリップマスク等を自前実装する必要あり |
| React との疎結合 | SDK バージョンアップ追従コストが高い |
| シェーダーカスタマイズ自由 | 物理演算・モーション再生は別途実装必要 |

---

## 実装上の重要決定事項

### 1. `premultipliedAlpha: false`

WebGL コンテキストを `{ alpha: true, premultipliedAlpha: false }` で取得する。

**理由**: デフォルト (`premultipliedAlpha: true`) は、ブラウザが出力色をプリマルチプライ済みと解釈する。  
しかし本実装は素のアルファ（straight alpha）でブレンドするため、デフォルトのままだと  
半透明部分の色がズレてフリンジ（黒縁）が発生する。

### 2. UV V 座標の反転

頂点シェーダーで `vUV = vec2(aUV.x, 1.0 - aUV.y)` を行う。

**理由**: Live2D の UV 原点は画像の左上（V=0 → 上端）。WebGL のテクスチャ UV 原点は左下（V=0 → 下端）。
反転しないとテクスチャが上下逆になる。Cubism Framework の公式シェーダーも同様の反転を実施している。

### 3. Y 軸方向（Y-UP モデル座標系）

プロジェクション変換の Y スケールは **正値** `+2*ppu/ch`。

**理由**: Cubism のモデル座標系は Y-UP（Cubism Editor に対応）。  
WebGL のクリップ空間も Y-UP。両者が一致するため Y 軸の反転は不要。  
`physics3.json` の重力 `Y: -1`（下方向 = 負 Y）でも Y-UP が確認できる。

誤って `-2*ppu/ch`（負値）にするとキャラクターが上下逆になる。

### 4. クリップマスクの FBO 実装

マスク drawables をメインキャンバスに描画しない。代わりにオフスクリーン FBO で処理する。

**理由**: Live2D の目・口等の部位は「マスク形状」でクリッピングされる。  
マスク drawable をメインキャンバスに描画すると、顔の上に不透明なマスク形状が重なり  
顔のパーツが見えなくなる（白紙の顔になる）。

**実装**:
1. `maskOnlySet`: 他の drawable のマスクとして使われる drawable インデックスを事前収集
2. メインレンダリングループでは `maskOnlySet` に含まれる drawable をスキップ
3. マスク付き drawable を描画する前に `renderMaskToFBO()` でマスク形状を FBO に焼く
4. マスク付き drawable のシェーダーで FBO テクスチャをサンプリングし `discard` でクリッピング

---

## 参照

- Cubism Core SDK ドキュメント: `public/Core/README.md`
- 実装: `src/lib/live2d.ts`
- コンポーネント: `src/components/Live2DViewer.tsx`
