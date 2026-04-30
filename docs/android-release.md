# Androidリリース手順（Capacitor）

このドキュメントは`mascot-frontend`をAndroidアプリとして**リリース用に署名し、Playストアへアップロードできる成果物（AAB）を生成**する手順です。

---

## 0. 前提

- Android Studioがインストール済み
- Android SDKが設定済み（SDK Managerから導入済み）
- `mascot-frontend/` で `npm install` 済み

SDKの場所やSDK Managerの開き方は以下も参照:

- `docs/android-studio-and-capacitor-android.md`

---

## 1. 署名鍵（Keystore）を用意する

Playストア配布は**署名が必須**です。既存のkeystoreがない場合は新規作成します。

### 1.1 新規作成（例）

> どこに作っても良いですが、このリポジトリにはコミットしない場所（例:`C:\Users\<user>\.keystores\`）推奨です。

```powershell
keytool -genkeypair `
  -v `
  -keystore "$env:USERPROFILE\.keystores\mascot-release.jks" `
  -alias mascot `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000
```

---

## 2. 署名情報をプロジェクトへ渡す（推奨: `keystore.properties`）

`mascot-frontend/android/keystore.properties`を作成します（**gitignore済み**）。

例:

```properties
storeFile=C:\\Users\\hassy\\.keystores\\mascot-release.jks
storePassword=（ここにパスワード）
keyAlias=mascot
keyPassword=（ここにパスワード）
```

### 2.1 代替: 環境変数で渡す

CIなどでファイルを置きたくない場合は、次の環境変数でも渡せます。

- `ANDROID_KEYSTORE_PATH`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

---

## 3. リリース成果物を生成する

### 3.0 Android Studioから生成（最短・推奨）

CLIで`JAVA_HOME`が未設定な環境でも、Android Studioは内蔵JDKでビルドできます。

1. `npm run android:open`でAndroid Studioを開く
2. 上部メニュー `Build` → `Generate Signed Bundle / APK...`
3. `Android App Bundle`を選択 → `Next`
4. Keystoreを選択/作成
   - 既存keystoreがある場合はそれを指定
   - ない場合は`Create new...`で作成
5. `release` を選択して `Finish`

生成物（例）:

- `android/app/release/app-release.aab`（Android Studioの出力表示に従う）

### 3.1 Playストア用（推奨）: AABを生成

`mascot-frontend/` で:

```powershell
npm run android:bundle:release
```

生成物:

- `mascot-frontend/android/app/build/outputs/bundle/release/app-release.aab`

### 3.2 APK を生成（配布/動作確認用）

```powershell
npm run android:apk:release
```

生成物:

- `mascot-frontend/android/app/build/outputs/apk/release/app-release.apk`

---

## 4. Play Consoleへアップロード

1. Google Play Console → 対象アプリ
2. `app-release.aab` をアップロード
3. リリースノート作成 → 審査提出

---

## 5. よくあるエラー

### 5.1 `keystore was tampered with, or password was incorrect`

- `storePassword` / `keyPassword` の不一致
- `keyAlias` のミス（`keytool -list -v -keystore <path>` で確認）

### 5.2 `JAVA_HOME is not set`

- Android Studio経由のビルドは内蔵JDKで通ることが多い
- CLIでビルドする場合はJDKを入れて`JAVA_HOME`を設定

補足（Android Studio側でGradle JDKを指定する）:

- `File` → `Settings` → `Build, Execution, Deployment` → `Build Tools` → `Gradle`
  - `Gradle JDK` を `Embedded JDK`（推奨）に設定

