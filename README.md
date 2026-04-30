# mascot-frontend

Androidデスクトップマスコットアプリのフロントエンド。  
Live2DキャラクターをWebGLでリアルタイムレンダリングするReactアプリケーションです。

## 概要

| 項目 | 値 |
|---|---|
| フレームワーク | React 19 + TypeScript + Vite |
| Live2D 実装 | Cubism Core SDK 直接実装（Framework 非使用） |
| レンダリング | WebGL（カスタムシェーダー） |
| モデル | Genka-ai（デフォルト）、Haru / Hiyori / Mao 等も同梱 |

## ディレクトリ構成

```
src/
  App.tsx                    ← ルートコンポーネント（モデルURL指定）
  components/
    Live2DViewer.tsx          ← React コンポーネント（ライフサイクル管理）
  lib/
    live2d.ts                ← WebGL レンダラー本体
    physics.ts               ← physics3.json 物理演算シミュレーター
    motion.ts                ← motion3.json キーフレームアニメーション
  types/
    live2d.d.ts              ← Cubism Core 型定義（tsconfig 経由）

public/
  Core/                      ← Cubism Core SDK（live2dcubismcore.min.js）
  Resources/
    Genka-ai/                ← デフォルトモデル
    Haru/ Hiyori/ Mao/ ...   ← サンプルモデル

docs/
  adr/                       ← Architecture Decision Records
  live2d-renderer-dev-log.md ← Phase 1 実装時のバグ記録
  project-history.md         ← 全実装履歴・意思決定の記録
```

## 開発コマンド

```bash
npm run dev       # 開発サーバー起動
npm run build     # 本番ビルド
npx tsc --noEmit  # 型チェック
npm run lint      # ESLint
```

## 実装済み機能

- WebGLレンダラー（頂点変換・UV・ブレンド・クリップマスクFBO）
- マウス追従（視線・頭部・体）
- 物理演算（`physics3.json` ペンデュラムシミュレーション）
- モーション再生（`motion3.json` Bezier/Linear/Steppedキーフレーム）

## 詳細ドキュメント

- [全実装履歴と意思決定の記録](docs/project-history.md)
- [Live2D レンダラー開発ログ（バグ記録）](docs/live2d-renderer-dev-log.md)
- [ADR-003: Core SDK 直接実装の決定](docs/adr/ADR-003-live2d-webgl-renderer.md)
- [Android Studio再インストール後のセットアップ（Capacitor/Android）](docs/android-studio-and-capacitor-android.md)
- [Androidリリース手順（Capacitor）](docs/android-release.md)
