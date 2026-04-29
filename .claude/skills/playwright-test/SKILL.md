---
name: playwright-test
description: Playwright Test (E2E) のベストプラクティスとリファレンス。テストの書き方、固定 wait 回避、ネットワークトリガー、DnD、GitHub Actions での shard/retry 設定など。Playwright テストを書く・レビュー・CI 設定するときに使用。
---

# Playwright Test

このプロジェクトの設定: `frontend/playwright.config.ts` / `frontend/e2e/`

## 設定テンプレート

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [['html'], ['github']]
    : [['html']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
```

## GitHub Actions

### Linux フォント（CI 必須）

Ubuntu では日本語・CJK フォントがデフォルトでない。スクリーンショットの文字化けやレイアウト崩れの原因になる:

```yaml
- name: Install fonts
  run: |
    sudo apt-get update
    sudo apt-get install -y fonts-noto-cjk fonts-noto-color-emoji
```

### 基本設定

```yaml
- run: npx playwright install chromium --with-deps
- run: sudo apt-get install -y fonts-noto-cjk fonts-noto-color-emoji
- run: npx playwright test
- uses: actions/upload-artifact@v4
  if: ${{ !cancelled() }}
  with:
    name: playwright-report
    path: playwright-report/
    retention-days: 14
```

### Shard 実行（並列分割）

```yaml
strategy:
  fail-fast: false
  matrix:
    shard: [1/4, 2/4, 3/4, 4/4]
steps:
  - run: npx playwright test --shard=${{ matrix.shard }}
```

shard 用に config で blob reporter を追加:

```ts
reporter: process.env.CI
  ? [['blob'], ['github']]
  : [['html']],
```

## 鉄則: 固定 wait を使わない

```ts
// BAD
await page.waitForTimeout(3000);

// GOOD: 自動待機
await page.getByRole('button', { name: 'Submit' }).click();

// GOOD: web-first assertion（自動リトライ）
await expect(page.getByText('Success')).toBeVisible();
```

**One-shot API は auto-retry しない**:

| 形式 | 挙動 |
|---|---|
| `expect(locator).toBeVisible()` 等 | auto-retry あり（推奨） |
| `await locator.isVisible()` / `count()` | 1 発読み取り、retry なし（避ける） |

明示的な待機が必要なケース:

```ts
await page.waitForURL('**/dashboard');
await page.waitForLoadState('networkidle');
await page.waitForResponse('**/api/data');
```

## ネットワークトリガー

**アクションの前に** Promise をセットアップする:

```ts
const responsePromise = page.waitForResponse('**/api/users');
await page.getByRole('button', { name: 'Save' }).click();
const response = await responsePromise;
expect(response.status()).toBe(200);
```

### API モック

```ts
await page.route('**/api/items', route => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ items: [{ id: 1, name: 'Test' }] }),
}));
```

## ロケーター優先順位

```ts
page.getByRole('button', { name: 'Submit' });  // 1. ロールベース（推奨）
page.getByLabel('Email');                        // 2. ラベル
page.getByText('Welcome');                       // 2. テキスト
page.getByTestId('nav-menu');                    // 3. テスト ID
page.locator('button.btn-primary');              // 4. CSS（避ける）
```

## アサーション

```ts
await expect(page.getByText('Success')).toBeVisible();
await expect(page.getByRole('listitem')).toHaveCount(3);
await expect(page.getByTestId('status')).toHaveText('Done');
await expect(page).toHaveURL(/dashboard/);
```

## Trace / Screenshot の選択基準

| 設定 | 推奨場面 |
|---|---|
| `'on-first-retry'` | **CI デフォルト推奨**。retry 1 回以上の場合 |
| `'retain-on-failure'` | retry なし環境で失敗を即座に確認したい場合 |
| `'off'` | artifact 容量を節約したい大規模 suite |

## 認証の再利用

```ts
// tests/auth.setup.ts
setup('authenticate', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('user@test.com');
  await page.getByLabel('Password').fill('password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('/dashboard');
  await page.context().storageState({ path: 'playwright/.auth/user.json' });
});
```

## デバッグ

```bash
cd frontend
npx playwright test --debug          # Inspector 起動
npx playwright test --ui             # UI モード
npx playwright show-report           # レポート表示
```

## 参照

- `frontend/playwright.config.ts` — プロジェクト設定
- `frontend/e2e/` — E2E テストディレクトリ
- 元スキル: https://github.com/mizchi/skills/tree/main/playwright-test
