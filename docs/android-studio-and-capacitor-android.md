# Android Studio 再インストール後のセットアップ（Capacitor / Android）

このドキュメントは、`mascot-frontend` を Capacitor で Android アプリとして起動/デバッグするための手順をまとめたものです。  
Android Studio を再インストールした直後に SDK 設定画面が出ない場合の導線も含みます。

---

## 1. Android SDK の場所（SDK Location）

Windows の標準パス（推奨）:

- `C:\Users\<あなたのユーザー名>\AppData\Local\Android\Sdk`

このプロジェクトでは、Android Studio から求められたら **上記フォルダ**を指定します。  
（例: この環境なら `C:\Users\hassy\AppData\Local\Android\Sdk`）

---

## 2. 「Select SDKs」画面が出ない / SDK の設定画面を開きたい

Android Studio で次のいずれかを開きます。

- `File` → `Settings` → `Appearance & Behavior` → `System Settings` → `Android SDK`
- もしくは `Tools` → `SDK Manager`

ここで **Android SDK Location** が設定できます。

---

## 3. 最低限インストールする SDK コンポーネント

`SDK Manager` で以下を入れておけば、このプロジェクトの起動まで進められます。

- **SDK Platforms**
  - 最新の安定版（例: Android 15 / API 35）
- **SDK Tools**
  - Android SDK **Platform-Tools**
  - Android SDK **Build-Tools**
  - Android SDK **Command-line Tools (latest)**（推奨）
  - Android **Emulator**（エミュレータを使う場合のみ）

---

## 4. このリポジトリ（Capacitor）のワークフロー

`mascot-frontend/` で実行します。

### 4.1 Web ビルド → Android へ同期

```bash
npm run cap:sync:android
```

### 4.2 Android Studio で開く

```bash
npm run android:open
```

---

## 5. Android Studio からデプロイ（推奨）

1. Android Studio で `android/` プロジェクトが開けていることを確認
2. 右上のデバイス選択で **エミュレータ**または**実機**を選ぶ
3. **Run ▶** を押す

---

## 6. よくある詰まりどころ

### 6.1 `JAVA_HOME is not set` が出る（CLI で `gradlew` を叩いた時）

Android Studio 経由のビルド/Run は内蔵 JDK で通ることが多いです。  
CLI でもビルドしたい場合は、JDK を入れて `JAVA_HOME` を設定してください。

### 6.2 画面が真っ白 / アセットが読めない

Capacitor は `file://` URL で配信されるため、Web 側が絶対パス（`/assets/...` など）だと壊れます。  
このプロジェクトは以下の前提で動作します。

- `vite.config.ts` が `base: './'`
- `index.html` 内の静的参照が相対パス（`./Core/...` など）

---

## 7. リリース（署名）について

このドキュメントは「デバッグ実行」までを対象にしています。  
Play ストア向けのリリースには、署名鍵（Keystore）・`release` ビルド設定・バージョン管理（versionCode/versionName）の運用が必要です。

