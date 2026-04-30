# プロジェクト全実装履歴・意思決定の記録

最終更新: 2026-04-30  
対象リポジトリ: `mascot-frontend`（Android デスクトップマスコット フロントエンド）

---

## 目次

1. [プロジェクトの背景と目的](#1-プロジェクトの背景と目的)
2. [リポジトリ構成の設計意図](#2-リポジトリ構成の設計意図)
3. [技術スタック選定の理由](#3-技術スタック選定の理由)
4. [Phase 1: React + Vite 初期セットアップ](#4-phase-1-react--vite-初期セットアップ)
5. [Phase 2: Live2D WebGL レンダラー実装](#5-phase-2-live2d-webgl-レンダラー実装)
   - 5.1 [なぜ Cubism Core SDK 直接実装なのか](#51-なぜ-cubism-core-sdk-直接実装なのか)
   - 5.2 [WebGL シェーダーの設計](#52-webgl-シェーダーの設計)
   - 5.3 [座標系と変換行列](#53-座標系と変換行列)
   - 5.4 [バグと解決の記録（Phase 1）](#54-バグと解決の記録phase-1)
6. [Phase 3: クリップマスク（FBO）実装](#6-phase-3-クリップマスクfbo実装)
7. [Phase 4: 物理演算の実装](#7-phase-4-物理演算の実装)
   - 7.1 [なぜ必要なのか](#71-なぜ必要なのか)
   - 7.2 [physics3.json の構造](#72-physics3json-の構造)
   - 7.3 [ペンデュラムシミュレーションのアルゴリズム](#73-ペンデュラムシミュレーションのアルゴリズム)
   - 7.4 [旧実装（hairSwing）からの移行](#74-旧実装hairswingからの移行)
8. [Phase 5: モーション再生の実装](#8-phase-5-モーション再生の実装)
   - 8.1 [motion3.json のセグメント形式](#81-motion3json-のセグメント形式)
   - 8.2 [Bezier 曲線の評価方法](#82-bezier-曲線の評価方法)
9. [セキュリティ上の考慮事項と対処](#9-セキュリティ上の考慮事項と対処)
10. [render ループの実行順序と設計意図](#10-render-ループの実行順序と設計意図)
11. [ADR 一覧と意思決定の背景](#11-adr-一覧と意思決定の背景)
12. [既知の制限と今後の課題](#12-既知の制限と今後の課題)
13. [ファイル別の役割まとめ](#13-ファイル別の役割まとめ)

---

## 1. プロジェクトの背景と目的

**Android デスクトップマスコット**は、Android アプリ上でデスクトップ常駐型の Live2D キャラクターを動作させるプロジェクトです。

このフロントエンドリポジトリ（`mascot-frontend`）は、**Web ブラウザ上での Live2D キャラクター表示・操作**を担当します。目的は以下の通りです：

- ユーザーがマウスでキャラクターと対話できるインタラクティブな Live2D ビューア
- 物理演算による自然な髪・衣装の揺れ
- モーションファイルによるアニメーション再生
- 将来的なバックエンド API 連携に向けたフロントエンド基盤の整備

本リポジトリはフロントエンドに特化しており、バックエンド（FastAPI + Gemini 統合）は `mascot-backend/` という別リポジトリで管理されています。

---

## 2. リポジトリ構成の設計意図

```
android-desktop-mascot/        ← ローカル整理用ディレクトリ（git リポジトリではない）
  mascot-frontend/             ← このリポジトリ
  mascot-backend/              ← 別リポジトリ（編集・参照しない）
```

**フロントエンドを独立リポジトリにした理由：**

1. **デプロイサイクルの分離**：フロントエンドと API を独立してデプロイできる
2. **技術スタックの差異**：フロントエンドは Node.js/npm エコシステム、バックエンドは Python/uv
3. **AI ツールのコンテキスト管理**：Claude Code が同一 git repo 内でのみ操作できるようにすることで、バックエンドコードへの意図しない変更を防ぐ
4. **ADR-002 の方針**：「バックエンドとの連携は API 仕様（OpenAPI spec 等）を介して行う」

---

## 3. 技術スタック選定の理由

### React 19 + TypeScript + Vite

| 選択 | 理由 |
|---|---|
| React 19 | 最新の React（`use()` フック等）を使える。Live2D の WebGL ライフサイクルは `useEffect` で管理する設計が自然 |
| TypeScript | Live2D SDK の型定義が提供されており、型安全なレンダラー実装が可能 |
| Vite 8 | HMR が高速。`public/` ディレクトリで Live2D モデルファイルを静的配信するのが容易 |

### Live2D Cubism Core SDK（直接実装）

Framework（`CubismFramework.initialize` 等を使う高レイヤー）を使わず、**Core SDK のみを直接使用してカスタム WebGL レンダラーを実装**しました。詳細は [Phase 2](#5-phase-2-live2d-webgl-レンダラー実装) と [ADR-003](#11-adr-一覧と意思決定の背景) を参照。

---

## 4. Phase 1: React + Vite 初期セットアップ

**実施日**: 2026-04-29  
**内容**: `npm create vite@latest` で React + TypeScript + SWC テンプレートを作成し、以下を整備：

| 項目 | 内容 |
|---|---|
| `package.json` | React 19、Vite 8、TypeScript 6 を依存関係に設定 |
| `tsconfig.app.json` | `public/Core/live2dcubismcore.d.ts` を `include` に追加（`/// <reference>` 禁止の回避策） |
| `index.html` | `<script src="/Core/live2dcubismcore.min.js">` でグローバルに Cubism Core を読み込み |
| `public/Core/` | Cubism Core SDK v6 の配置 |
| `public/Resources/` | Genka-ai / Haru / Hiyori / Mao 等のモデルファイル配置 |

**TypeScript triple-slash 禁止問題（Bug-01 対処）：**  
`@typescript-eslint/triple-slash-reference` ルールが `/// <reference path>` を禁止しているため、`tsconfig.app.json` の `include` 配列で型ファイルを直接参照する方式に切り替えた。

---

## 5. Phase 2: Live2D WebGL レンダラー実装

**実施日**: 2026-04-29  
**ファイル**: `src/lib/live2d.ts`

### 5.1 なぜ Cubism Core SDK 直接実装なのか

Cubism SDK には 2 つの層があります：

- **Cubism Core SDK**：C++/WASM の低レイヤー API。`Moc`・`Model`・`Drawables`・`Parameters` を提供。レンダラーは含まない。
- **Cubism Framework (Web)**：Core 上の TypeScript フレームワーク。フルレンダラーを含む。

**Framework を使わなかった理由（[ADR-003](adr/ADR-003-live2d-webgl-renderer.md) 参照）：**

1. **バンドルサイズ**：Framework 全体で約 300KB 増加。Core + 独自レンダラーは最小限に収まる
2. **React 統合の複雑さ**：Framework の独自ライフサイクル（`CubismFramework.initialize` / `.dispose`）が React の `useEffect` cleanup と競合する
3. **制御性**：カスタムシェーダーの追加（将来の視線エフェクト等）が Framework なしの方が容易
4. **学習コスト**：Framework の抽象レイヤーが多く、React プロジェクトへの組み込みが煩雑

### 5.2 WebGL シェーダーの設計

4 種類のシェーダープログラムを実装しました：

| プログラム | 用途 |
|---|---|
| `VERT_SRC` + `FRAG_SRC` | 通常の drawable の描画（マスクなし） |
| `VERT_SRC` + `MASK_FRAG_SRC` | マスク形状を FBO に焼き込む |
| `MASKED_VERT_SRC` + `MASKED_FRAG_SRC` | FBO マスクを参照してクリッピング描画 |

**すべてのシェーダーに `uMulColor`（乗算カラー）と `uScrColor`（スクリーンカラー）ユニフォームを持たせている理由：**  
Live2D の drawable には色変調機能があり、Cubism の `multiplyColors` / `screenColors` API から値を読み取ってシェーダーに渡す必要があるため。

**attrib location を `bindAttribLocation` で明示指定している理由：**  
GPU ドライバーによって attribute の割り当て順が異なる可能性があり、複数のシェーダープログラム間で `aPos=0, aUV=1` を統一するため。

### 5.3 座標系と変換行列

**Y-UP モデル座標系を採用：**  
Live2D の Cubism モデルは Cubism Editor と同じ Y-UP（Y 正方向 = 上）座標系。WebGL クリップ空間も Y-UP。両者が一致するため、プロジェクション変換で Y 軸を反転する必要がない。

```typescript
this.trans[0] =  2 * ppu / cw;  // X スケール
this.trans[1] =  2 * ppu / ch;  // Y スケール（正値。負にすると上下反転する）
this.trans[2] = 2 * ox / cw - 1; // X オフセット
this.trans[3] = 1 - 2 * oy / ch; // Y オフセット
```

**UV V 座標の反転：**  
Live2D の UV 原点は画像左上（V=0 → 上端）だが、WebGL テクスチャの UV 原点は左下（V=0 → 下端）。頂点シェーダーで `vUV = vec2(aUV.x, 1.0 - aUV.y)` として反転している。

**premultipliedAlpha: false の理由：**  
WebGL コンテキストのデフォルト `premultipliedAlpha: true` はレンダラー出力がプリマルチプライ済みであることを前提とするが、本実装はストレートアルファでブレンドしているため、ブラウザが合成する際に黒縁（フリンジ）が発生する。`premultipliedAlpha: false` で回避。

### 5.4 バグと解決の記録（Phase 1）

Phase 1 の実装では 5 つの主要バグが発生しました。詳細は [live2d-renderer-dev-log.md](live2d-renderer-dev-log.md) に記録。

| バグ | 症状 | 原因 | 解決 |
|---|---|---|---|
| Bug-01 | tsc エラー | `/// <reference path>` の階層誤り + ESLint 禁止 | `tsconfig.app.json` の `include` で解決 |
| Bug-02 | テクスチャ上下逆 | UV V 座標の原点の違い | シェーダーで `1.0 - aUV.y` |
| Bug-03 | 輪郭に黒縁 | `premultipliedAlpha` の不一致 | コンテキスト取得時に `premultipliedAlpha: false` |
| Bug-04 | キャラが上下逆 | Y スケールを負値にしていた | `trans[1]` を正値に修正 |
| Bug-05 | 顔が白紙 | クリップマスク未実装 | FBO によるマスク実装（Phase 3） |

---

## 6. Phase 3: クリップマスク（FBO）実装

**実施日**: 2026-04-29  
**ファイル**: `src/lib/live2d.ts`（`renderMaskToFBO` メソッド）

### なぜ FBO が必要なのか

Live2D の目・口・眉などのパーツは「マスク形状」でクリッピングされます。マスク drawable（目の輪郭形状など）をメインキャンバスに直接描画すると、顔のパーツの上に不透明な形状が重なって顔が白紙になります（Bug-05）。

### 実装方針

```
load() 時:
  maskOnlySet ← 他の drawable のマスクとして使われる drawable を収集

render() ループ、マスク付き drawable i の描画前:
  1. FBO に切り替え + クリア
  2. masks[i] の各マスク drawable を MASK_FRAG_SRC（アルファのみ）で FBO に焼く
  3. メインキャンバスに戻す
  4. MASKED_FRAG_SRC で drawable i を描画（FBO テクスチャを vMaskUV でサンプリングし
     maskA < 0.005 なら discard）
```

**maskOnlySet の意義：**  
マスクとして使われる drawable は**メインキャンバスには描画しない**。これを事前に収集しておくことで、描画ループ内でスキップできる。

**FBO テクスチャサイズ：**  
マスク FBO はキャンバスのピクセルサイズと同一（`createEmptyTexture(canvas.width, canvas.height)`）で作成。精度を保つために縮小しない。

---

## 7. Phase 4: 物理演算の実装

**実施日**: 2026-04-30  
**ファイル**: `src/lib/physics.ts`

### 7.1 なぜ必要なのか

Phase 2 完了時点では、髪の揺れを以下の**手動近似**で実装していました：

```typescript
// 旧実装（hairSwing）
this.hairSwing = this.hairSwing * 0.93 + this.mouseX * 30 * 0.07;
this.setParam('ParamHairFront', this.hairSwing);
this.setParam('ParamHairSide', this.hairSwing * 0.8);
this.setParam('ParamHairBack', this.hairSwing * 0.6);
```

これはマウス X 位置の指数移動平均に過ぎず、以下の問題がありました：

- 重力による自然な下垂がない
- 振り子の慣性（行き過ぎて戻る動き）がない
- モデルごとに固有の `physics3.json` の設定（重さ・弾性・減衰）が無視される

Genka-ai モデルは `genk-ai1.2.physics3.json` を持っており、このファイルを使った正確な物理シミュレーションが必要でした。

### 7.2 physics3.json の構造

```json
{
  "PhysicsSettings": [{
    "Input": [
      { "Source": {"Id": "ParamAngleX"}, "Weight": 60, "Type": "X" },
      ...
    ],
    "Output": [
      { "Destination": {"Id": "ParamHairFront"}, "VertexIndex": 1, "Scale": 2.683, "Type": "Angle" },
      ...
    ],
    "Vertices": [
      { "Position": {0,0},  "Radius": 0,  "Mobility": 1,    "Delay": 1,   "Acceleration": 1   },
      { "Position": {0,15}, "Radius": 15, "Mobility": 0.95, "Delay": 0.8, "Acceleration": 1.5 }
    ],
    "Normalization": {
      "Position": {"Minimum": -10, "Default": 0, "Maximum": 10},
      "Angle":    {"Minimum": -10, "Default": 0, "Maximum": 10}
    }
  }]
}
```

**各フィールドの意味：**

- **Input**: どのパラメータが物理系の「入力」か（頭の角度や体の傾きがアンカーを動かす）
- **Output**: 物理演算の結果をどのパラメータに書き込むか（髪の揺れ量）
- **Vertices**: ペンデュラムの各ノード（index 0 = アンカー固定点、index 1 以降 = 自由端）
  - `Radius`: 親ノードからの距離（ロッドの長さ）
  - `Mobility`: 速度の減衰係数（1.0 = 減衰なし、0 = 即停止）
  - `Delay`: 応答の遅れ・質量感
  - `Acceleration`: 重力に対する感度
- **Normalization**: パラメータ値を物理系の内部単位（-10〜10）に変換する範囲

### 7.3 ペンデュラムシミュレーションのアルゴリズム

**ステップ 1：入力パラメータ → アンカー変位**

```typescript
// 各入力パラメータを正規化して[-normMax, +normMax]に変換
normalizedInput = (value - defaultValue) / (maxValue - defaultValue) * normPos.max  // 正方向
normalizedInput = (value - defaultValue) / (defaultValue - minValue) * normPos.max  // 負方向

// 型（X/Y/Angle）に応じてアンカー変位に加算
anchorX += normalizedInput * weight / 100  // type "X"
anchorY += normalizedInput * weight / 100  // type "Y"
anchorX += normalizedInput * weight / 100  // type "Angle"（近似的に X として扱う）
```

**type "Angle" を X として近似する理由：** Angle 型は本来、重力方向を回転させる効果だが、小角度近似（sin θ ≈ θ）では水平方向の変位と等価。Genka-ai の Angle 入力（`ParamAngleZ`, `ParamBodyAngleZ`）は現在の render ループで設定されないため実装上の差異が出ない。

**ステップ 2：ペンデュラムシミュレーション（各フレーム）**

```typescript
// 頂点 i (i >= 1) の更新
delay = vertex.delay * dt * 30.0       // フレームレート非依存化

// 重力による加速度
fx = gravity.x * vertex.acceleration
fy = gravity.y * vertex.acceleration   // gravity.y = -1（Y-UP で下方向）

// 指数減衰で速度を更新
damp = Math.pow(vertex.mobility, delay)   // delay が大きいほど強く減衰
velocity.x = velocity.x * damp + fx * delay
velocity.y = velocity.y * damp + fy * delay

// 位置を更新
position.x += velocity.x * delay
position.y += velocity.y * delay

// ロッド長を維持（親からの距離を radius に固定）
direction = position - parent.position
position = parent.position + normalize(direction) * radius
```

**指数減衰（`Math.pow(mobility, delay)`）を使う理由：**  
dt が変動するフレームレート環境で、単純な `velocity * mobility` だとフレームレートによって減衰速度が変わる。指数形式にすることでフレームレート非依存の一貫した減衰が得られる。

**初期位置を重力方向に設定する理由：**  
`physics3.json` の `Position: {0, 15}` はモデル座標系での初期位置。これをそのまま使うと、最初のフレームでペンデュラムが大きく振れる（Y-UP で 15 上方から重力に引っ張られて弧を描く）。代わりに「重力方向 × radius」で平衡位置に初期化することでウォームアップ不要になる。

**ステップ 3：ペンデュラム角度 → 出力パラメータ**

```typescript
// ペンデュラムの振れ角（「真下」方向からのずれ）
// Y-UP かつ "真下" = -Y なので atan2(dx, -dy)
rawDeg = Math.atan2(dx, -dy) * (180 / Math.PI)

// scale で「何度が正規化最大値に対応するか」を変換
// scale = 2.683 の場合: 26.83° → normAngle.max(10) に対応
normValue = rawDeg / output.scale

// 正規化値→パラメータ値（線形補間）
paramValue = denormalize(normValue, normAngle, paramMin, paramMax, paramDefault)
```

**output.scale の意味：** `scale` は「何度の振れがパラメータの正規化最大値（normAngle.max = 10）に対応するか」を表す係数。`scale = 2.683` の場合、26.83° の振れがパラメータ最大値にマップされる。

### 7.4 旧実装（hairSwing）からの移行

物理演算の実装により、`live2d.ts` から以下を削除しました：

```typescript
// 削除されたコード
private hairSwing = 0;
this.hairSwing = this.hairSwing * 0.93 + this.mouseX * 30 * 0.07;
this.setParam('ParamHairFront', this.hairSwing);
this.setParam('ParamHairSide', this.hairSwing * 0.8);
this.setParam('ParamHairBack', this.hairSwing * 0.6);
```

代わりに `physics.update(dt, model.parameters)` が `ParamHairFront/Side/Back` を書き込む。

---

## 8. Phase 5: モーション再生の実装

**実施日**: 2026-04-30  
**ファイル**: `src/lib/motion.ts`

### 8.1 motion3.json のセグメント形式

Cubism の `.motion3.json` は**セグメント配列**でキーフレームを表現します。

```
Segments: [startT, startV, segType, ...segData, segType, ...segData, ...]
```

セグメントタイプ：

| 値 | 種類 | 追加データ | 説明 |
|---|---|---|---|
| 0 | Linear | [endT, endV] | 直線補間 |
| 1 | Bezier | [cp1T, cp1V, cp2T, cp2V, endT, endV] | 3 次ベジェ曲線 |
| 2 | Stepped | [endT, endV] | ステップ（前の値を維持して即ジャンプ） |
| 3 | InverseStepped | [endT, endV] | 逆ステップ（終点の値を即適用） |

**実際の例（Haru idle モーション、ParamAngleX）：**

```json
"Segments": [
  0, 0,         // 開始点: t=0, v=0
  1,            // Bezier セグメント開始
  0.178, 0,     // 制御点1: t=0.178, v=0
  0.356, -4,    // 制御点2: t=0.356, v=-4
  0.533, -4,    // 終点: t=0.533, v=-4
  ...
]
```

### 8.2 Bezier 曲線の評価方法

Bezier セグメントは時間 t から値 v を取得するために 2 段階の処理が必要です：

**ステップ 1：時間成分から u を求める（逆写像）**

3 次ベジェの時間成分 `B_t(u) = (1-u)³p0.t + 3u(1-u)²cp1.t + 3u²(1-u)cp2.t + u³end.t` は u について単調増加なので、バイナリサーチで u を求めます：

```typescript
function solveBezierParam(t0, t1, t2, t3, targetT):
  lo = 0, hi = 1
  for 20 iterations:
    mid = (lo + hi) / 2
    if cubicBezier(t0, t1, t2, t3, mid) < targetT: lo = mid
    else: hi = mid
  return (lo + hi) / 2
```

**20 回のイテレーションで精度 1/(2^20) ≈ 1μs 相当**。モーションの fps が 30 で dt が最大 1/15 なので十分な精度です。

**ステップ 2：u から値成分を評価**

```typescript
value = cubicBezier(p0.v, cp1.v, cp2.v, end.v, u)
```

### Idle モーションの自動開始

`model3.json` の `FileReferences.Motions.Idle` に定義された最初のモーションファイルを `load()` 時に読み込み、`startIdleMotion()` が呼ばれた時点から再生を開始します。

```typescript
// Live2DViewer.tsx
renderer.load(canvas, model).then(() => {
  const startSec = performance.now() / 1000;
  renderer.startIdleMotion(startSec);  // ← Idle モーション開始
  // ... render ループ開始
});
```

---

## 9. セキュリティ上の考慮事項と対処

**S-01: モデルファイルの入力検証なし（低リスク）**  
`model3.json` の `FileReferences` を実行時バリデーションなしで使用。モデルファイルは `public/` 以下の同一オリジンファイルのみを参照しており、ユーザー入力から URL を構築していないため SSRF リスクなし。

**S-02: `moc._release()` は内部 API（SDK バージョン依存）**  
`Moc` の解放に非公式の `_release()` を使用。公式型定義に含まれない場合がある。SDK バージョンアップ時に要確認。

**S-03: 高 DPR 環境での GPU メモリ消費 → 対処済み**  
`devicePixelRatio=3` の端末でマスク FBO テクスチャが 1350×1800px = 約 9.7MB の VRAM を消費する問題。`Math.min(window.devicePixelRatio || 1, 2)` で DPR を 2 に制限することで対処。（2026-04-30 実装済み）

**S-04: StrictMode でのリソースリーク（理論上）**  
React StrictMode は 2 回マウント/アンマウントする。`disposed` フラグで対処済みだが、`load()` が途中でエラーになった場合の部分的なリークは許容範囲として未対処。本番化時は `try/catch + partial cleanup` を追加すること。

---

## 10. render ループの実行順序と設計意図

```typescript
render(timeSec: number): void {
  // 1. dt の計算（フレームレート非依存化）
  const dt = Math.min(timeSec - prevTimeSec, 1/15);  // 最大 66ms でキャップ

  // 2. マウス入力からベースパラメータを設定
  setParam('ParamBreath', breath);
  setParam('ParamAngleX', mouseX * 30);
  setParam('ParamAngleY', mouseY * 30);
  setParam('ParamBodyAngleX', mouseX * 10);
  setParam('ParamEyeBallX', mouseX);
  setParam('ParamEyeBallY', mouseY * 0.5);

  // 3. モーション → 一部パラメータを上書き
  motion?.update(timeSec, model.parameters);

  // 4. 物理演算 → 入力パラメータを読んで出力パラメータ（hair 等）に書き込む
  physics?.update(dt, model.parameters);

  // 5. Cubism Model の内部状態を更新
  model.update();

  // 6. WebGL 描画
  ...
}
```

**この順序が重要な理由：**

- **3 → 4 の順序**：モーションが ParamAngleX を動かし、それを物理演算が読んで髪を動かす連鎖が成立する
- **4 → 5 の順序**：物理演算が書き込んだパラメータ値を `model.update()` が反映するため、逆順は不可
- **dt のキャップ（1/15）**：タブが背面になって復帰した際に巨大な dt が渡されると物理演算が発散するため

---

## 11. ADR 一覧と意思決定の背景

### ADR-002: 開発 AI ツールの移行と規約の引き継ぎ

**日付**: 2026-04-29  
**決定**: 初期フェーズは Claude Code（CLI）で実施し、実装フェーズは Cursor（GUI AI ツール）に移行する

**背景**: Claude Code は ADR 作成・メモリ管理・セキュリティレビューに優れる。Cursor はマルチファイル編集・コンテキスト全体参照に優れる。役割分担することで両者の長所を活かす。

**CLAUDE.md との関係**: `.cursor/rules/` との競合時は `CLAUDE.md` が優先される。共通の真実のソース（Single Source of Truth）として維持。

---

### ADR-003: Live2D WebGL レンダラーを Core SDK 直接実装とする

**日付**: 2026-04-29  
**決定**: Cubism Framework を使わず、Core SDK + カスタム WebGL レンダラーで実装する

**決定理由**:
1. バンドルサイズ軽量化（Framework 非使用で ~300KB 削減）
2. React のクリーンアップサイクルとの整合（Framework の独自ライフサイクルが不要）
3. カスタムシェーダーの自由度（将来の視線エフェクト・グロー等の追加が容易）

**トレードオフ（デメリット）**:
- クリップマスク・物理演算・モーション再生を自前実装する必要がある
- SDK バージョンアップへの追従コストが高い

**実装上の重要決定事項（バグ対処から生まれたルール）**:
1. `premultipliedAlpha: false` で黒縁を防ぐ
2. UV V 座標は `1.0 - aUV.y` で反転
3. Y スケールは正値（Y-UP 座標系。負にすると上下逆）
4. クリップマスクは FBO（オフスクリーンフレームバッファ）で実装

---

## 12. 既知の制限と今後の課題

| 機能 | 状態 | 実装コスト | 優先度 |
|---|---|---|---|
| 表情ファイル（.exp3.json） | 未実装 | 低（パラメータ加算） | 中 |
| マスクのフレーム間キャッシュ | 未実装 | 中 | 低（現状でも許容範囲） |
| 複数モデル同時表示 | 未実装 | 低（renderer をインスタンスごと分離） | 低 |
| モーションの fade in/out | 未実装 | 低 | 中 |
| モーションのランダム切り替え（Idle 複数） | 未実装 | 低 | 中 |
| 物理演算の Angle 型入力（回転） | 近似実装 | 中 | 低（Genka-ai では未使用） |
| `moc._release()` の公式 API 移行 | 未対応 | 低 | 高（SDK 更新時に対応） |

### 表情ファイルの実装方針（次のステップ）

`.exp3.json` の形式：

```json
{
  "Parameters": [
    { "Id": "ParamEyeLOpen", "Value": 0, "Blend": "Multiply" }
  ]
}
```

実装時の注意点：
- `Blend` は `Add`（加算）/ `Multiply`（乗算）/ `Overwrite`（上書き）の 3 種類
- motion との優先度：表情は motion の上に重ねる（motion 後に適用）
- `Live2DMotion` と同様の `Live2DExpression` クラスを作成して実装できる

---

## 13. ファイル別の役割まとめ

### ソースファイル

| ファイル | 役割 | 主な実装内容 |
|---|---|---|
| `src/App.tsx` | ルートコンポーネント | モデル URL の指定、`Live2DViewer` の呼び出し |
| `src/components/Live2DViewer.tsx` | React コンポーネント | useEffect でレンダラーライフサイクル管理、マウスイベント、アニメーションループ |
| `src/lib/live2d.ts` | WebGL レンダラー | Moc 読み込み、シェーダー・FBO・描画処理、physics/motion の統合 |
| `src/lib/physics.ts` | 物理演算 | `physics3.json` パース、ペンデュラムシミュレーション、パラメータ読み書き |
| `src/lib/motion.ts` | モーション再生 | `motion3.json` パース、Bezier/Linear/Stepped キーフレーム評価 |
| `src/types/live2d.d.ts` | 型定義コメント | Cubism Core 型は tsconfig.app.json から読み込まれる旨を記載 |

### 設定ファイル

| ファイル | 役割 |
|---|---|
| `tsconfig.app.json` | TypeScript 設定。`public/Core/live2dcubismcore.d.ts` を `include` に追加 |
| `vite.config.ts` | Vite 設定。`public/` から Live2D モデルを静的配信 |
| `index.html` | Cubism Core の `<script>` タグでグローバルロード |

### ドキュメント

| ファイル | 内容 |
|---|---|
| `docs/project-history.md` | このファイル。全実装履歴と意思決定の記録 |
| `docs/live2d-renderer-dev-log.md` | Phase 1 のバグ記録と解決策。同じ落とし穴を踏まないための参照 |
| `docs/adr/ADR-002-*.md` | AI ツール移行の決定記録 |
| `docs/adr/ADR-003-*.md` | Live2D Core SDK 直接実装の決定記録 |
| `docs/development-workflow.md` | Issue 駆動開発フロー、カスタムコマンド説明 |
| `docs/infrastructure.md` | GCP インフラ構成（バックエンド側との連携インフラ） |
| `docs/cicd-and-hooks.md` | GitHub Actions・Claude Hooks の解説 |
| `.claude/state.json` | セッション間の開発状態引き継ぎ |
