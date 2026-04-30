# 開発ガイドライン

## フィードバックループ（必須）

コード変更後は必ず以下を実行し、エラーを残さないこと：

| チェック | コマンド |
|---------|---------|
| TypeScript型検査 | `npm run build`（`tsc -b && vite build`） |
| ESLint | `npm run lint` |

> `any` 型の追加、型エラーの抑制（`// @ts-ignore`等）は禁止。

---

## `.npmrc` セキュリティ制約（変更禁止）

`.npmrc` にはサプライチェーン攻撃対策として以下が設定されている：

```
min-release-age=7       # リリース後7日未満のパッケージはインストール不可
ignore-scripts=true     # postinstallスクリプトを無効化
save-exact=true         # バージョンを完全固定（^1.2.3は禁止）
strict-peer-deps=true   # peer dependency衝突でインストール失敗
engine-strict=true
audit=true
audit-level=high
```

### インストールエラーが出た場合の対応

**AIツールは `.npmrc` の制約を迂回してはいけない。**

正しい対応手順：
1. エラーメッセージを人間（ユーザー）に伝える
2. 問題のパッケージの安定リリース済みバージョン（`npm info <pkg> versions` で確認可）を調べ、提示する
3. ユーザーが `npm install <pkg>@<stable-version>` で明示的にインストールする

絶対にやってはいけないこと：
- `.npmrc` の設定値を変更・削除する
- `npm install --ignore-scripts=false` 等で制約を回避する
- `--legacy-peer-deps` を使う（承認なしに）

---

## コーディング規約

### TypeScript / React

- **関数コンポーネント + hooks** のみ使用（クラスコンポーネント禁止）
- Props には型定義必須（`interface` または `type`）
- `useState` / `useEffect` の依存配列は省略禁止
- ファイル名: コンポーネントは `PascalCase.tsx`、ユーティリティは `camelCase.ts`

### Live2D実装方針

- Cubism Core SDK は `window.Live2DCubismCore` 経由で使用（`public/Core/live2dcubismcore.min.js` を `index.html` で読込済みを前提）
- `<canvas>` への描画は `useRef` + `useEffect` パターンで実装
- WebGL コンテキストは `canvas.getContext('webgl2')` を優先、フォールバックで `webgl`

### コメント

- 「何をするか」ではなく「なぜそうするか」の非自明な点のみコメントを書く
- JSDoc / 多行コメントブロックは書かない

---

## ADR参照ルール

**コードに影響する変更を行う前に、必ず `docs/adr/` を確認すること。**

特に重要なADR：
- ADR-002: AIツール移行と規約の引き継ぎ（本ファイルの根拠）

新しい技術選定・アーキテクチャ変更を行う場合はADRを起票すること。

---

## 禁止事項

- `git commit --no-verify`
- `git push --force` / `git push origin main`
- `.env` の直接編集（`dotenvx set KEY value` を使用）
- `.npmrc` / `lefthook.yml` / `eslint.config.js` の直接変更
