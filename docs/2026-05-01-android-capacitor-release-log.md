# 2026-05-01 Android（Capacitor）対応ログと検証項目

このドキュメントは、`mascot-frontend` を **CapacitorでAndroidアプリ化**し、**署名付きAABを生成**するまでに実施した内容と、Android端末での検証項目をまとめたものです。  
（Google Play Consoleの審査/公開操作そのものはコンソール権限が必要なため、生成物アップロード以降は手動）

---

## 実施内容（時系列）

### 1) Live2Dモデル（Genka-ai）の表情追加とテスト

- **追加**: `public/Resources/Genka-ai/expressions/*.exp3.json`
- **反映**: `public/Resources/Genka-ai/genk-ai1.2.model3.json` に `FileReferences.Expressions` を追加
  - `angry / happy / sad / shy / surprised`
- **UI確認**: アプリ側の表情セレクトは、`model3.json` に `Expressions` がある場合のみ表示される設計
  - `src/components/Live2DViewer.tsx` → `getExpressionNames()` で表示
  - `src/lib/live2d.ts` → `FileReferences.Expressions` をロードして `setExpression()` で適用

#### 自動テスト（スクショ）

Playwrightのスモークスクリプトを拡張し、表情が存在するモデルは **全表情を順番に選択してスクショ保存**するようにした。

- スクリプト: `scripts/smoke-screenshots.mjs`
- 実行: `npm run smoke:screenshots`
- 生成物: `artifacts/screenshots/expr_Genka-ai_*.png`（※`artifacts/`はgitignore）

---

### 2) CapacitorでAndroidアプリ化（Web→Android）

#### 2.1 `file://` 配下で壊れないように調整

WebView（Capacitor）は`file://`URLで配信されるため、Web側で絶対パス参照（`/assets/...`など）があると壊れやすい。

- `vite.config.ts` に `base: './'` を追加
- `index.html` の参照を相対パスに変更
  - `./Core/live2dcubismcore.min.js`
  - `./favicon.svg`

#### 2.2 Capacitor導入

- 依存追加: `@capacitor/core`, `@capacitor/android`, `@capacitor/cli`
- 初期化: `capacitor.config.ts` を作成（`webDir: dist`）
- Android追加: `npx cap add android`
- 同期: `npx cap sync android`

`package.json` に補助コマンドを追加:

- `cap:sync:android`: `build` → `cap sync android`
- `android:open`: Android Studioで `android/` を開く

---

### 3) Android Studio再インストール後のSDK設定

Android Studioの「Select SDKs」でSDKパスが要求される場合の標準例:

- `C:\Users\<user>\AppData\Local\Android\Sdk`

SDK Managerを開く導線も含め、以下に手順をまとめた:

- `docs/android-studio-and-capacitor-android.md`

---

### 4) リリース成果物（AAB）生成と署名

#### 4.1 AAB生成（Gradle）

Playストア向けは **AAB** が基本。

- 生成タスク: `android/app:bundleRelease`
- 生成物: `android/app/build/outputs/bundle/release/app-release.aab`

#### 4.2 詰まりどころと対処

- **`JAVA_HOME is not set`**
  - Android Studio同梱JDK（`jbr`）を利用してGradleを実行
- **`SDK location not found`**
  - `android/local.properties` に `sdk.dir=...` を設定（ファイルはgitignore）

#### 4.3 署名（アップロードキー）

AABが未署名だとアップロードで弾かれるため、**アップロード用keystore**を用意して署名する。

- keystore生成（ローカルのみ、gitignore）
  - 例: `android/keystores/mascot-upload.jks`
- 署名設定: `android/keystore.properties`（gitignore）
- `app-release.aab` 内に `META-INF/*.RSA` / `*.SF` が含まれることを確認

リリース手順の本体は以下に集約:

- `docs/android-release.md`

---

## Androidアプリでの検証項目（チェックリスト）

### A. 起動/描画

- [ ] アプリ起動直後にクラッシュしない
- [ ] 初回起動でモデルが表示される（真っ白/透明にならない）
- [ ] `Genka-ai` が表示され、目が開いた状態で見える（閉眼固定にならない）

### B. Live2D操作

- [ ] 視線/頭部が入力に追従する
  - Androidではマウスではなく、画面上をドラッグ/タップ移動での挙動を確認
- [ ] Idleモーションが再生される（動きが止まらない）

### C. 表情切替

- [ ] 「表情」セレクトが表示される（Genka-ai）
- [ ] `angry/happy/sad/shy/surprised` を切り替えると見た目が変わる
- [ ] 「（なし）」に戻すと表情が解除される

### D. 端末/OS挙動

- [ ] ホームへ戻る→復帰で描画が壊れない（WebGLコンテキスト復帰）
- [ ] 画面回転（縦/横）でレイアウトや描画が破綻しない
- [ ] バックグラウンド中のCPU/GPU使用率が異常に上がらない

### E. パフォーマンス

- [ ] 端末が熱くなりすぎない（数分表示）
- [ ] カクつきが許容範囲（極端なフレーム落ちがない）

### F. リリース前チェック

- [ ] `app-release.aab` が生成できる
- [ ] 署名が入っている（AAB内に `META-INF/*.RSA` / `*.SF`）
- [ ] keystore/パスワードが **Gitに含まれていない**（重要）

