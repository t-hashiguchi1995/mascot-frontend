# ディレクトリ構成

```
android-desktop-mascot/
└── mascot-frontend/          ← フロントエンドルート（作業ディレクトリ）
    ├── .cursor/
    │   ├── rules/            ← Cursorルールファイル群
    │   ├── agents/           ← エージェント定義
    │   └── commands/         ← スラッシュコマンド
    ├── docs/
    │   └── adr/              ← アーキテクチャ決定記録
    ├── public/
    │   ├── Core/             ← Cubism Core SDK（live2dcubismcore.min.js）
    │   └── Resources/
    │       ├── Genka-ai/     ← プライマリLive2Dモデル
    │       ├── Haru/         ← サンプルモデル
    │       ├── Hiyori/       ← サンプルモデル
    │       ├── Mao/          ← サンプルモデル
    │       ├── Mark/         ← サンプルモデル
    │       └── Natori/       ← サンプルモデル
    ├── src/
    │   ├── components/       ← Reactコンポーネント（Live2DViewer等）
    │   ├── App.tsx
    │   └── main.tsx
    ├── .npmrc                ← セキュリティ制約（編集禁止）
    ├── CLAUDE.md             ← ルールの真実のソース（優先順位最高）
    ├── vite.config.ts
    └── package.json
```

## 重要なファイル

- `CLAUDE.md`: すべてのルールの起点。`.cursor/rules/` のファイルと競合する場合は `CLAUDE.md` が優先。
- `.npmrc`: サプライチェーン対策設定。直接編集は禁止（`developerguide.md` 参照）。
- `public/Core/live2dcubismcore.min.js`: Live2Dエンジン本体。
- `public/Resources/Genka-ai/genk-ai1.2.model3.json`: プライマリモデルの設定ファイル。

## Phase別追加予定

- `src/components/Live2DViewer.tsx` — Phase 1
- `src/components/ChatBubble.tsx` — Phase 1
- `backend/` — Phase 2（FastAPI + Gemini）
- `android/` — Phase 4（Capacitor生成）
