# 技術スタック

## フロントエンド

| 技術 | バージョン | 役割 |
|------|-----------|------|
| React | 19 | UIフレームワーク |
| TypeScript | ~6.0 | 型安全性 |
| Vite | 8 | バンドラー・開発サーバー |
| Capacitor | （未追加） | Web→Androidブリッジ |

## Live2D

| 技術 | 場所 | 役割 |
|------|------|------|
| Cubism Core SDK | `public/Core/live2dcubismcore.min.js` | Live2Dレンダリングエンジン |
| モデルデータ | `public/Resources/<ModelName>/` | `.moc3` / `.model3.json` / `.motion3.json` |
| プライマリモデル | `public/Resources/Genka-ai/` | `genk-ai1.2.moc3` |
| サンプルモデル | Haru, Hiyori, Mao, Mark, Natori | 開発・テスト用 |

## バックエンド（Phase 2）

| 技術 | 役割 |
|------|------|
| Python + uv | パッケージ管理（pipは禁止） |
| FastAPI | APIフレームワーク |
| Google GenAI (Gemini) | マルチモーダルAI推論 |

## パッケージ管理（フロントエンド）

`.npmrc` にセキュリティ制約あり（詳細は `developerguide.md`）。

- `npm install` / `npm ci` を使用
- `pnpm` / `yarn` は使用しない
- パッケージ追加時は必ず安定リリースのバージョンを明示的に指定

## デプロイ・インフラ（Phase 3-4）

- Docker / docker-compose でバックエンドをコンテナ化
- Android: Capacitor + Android Studio
