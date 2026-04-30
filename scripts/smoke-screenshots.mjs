import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'artifacts', 'screenshots');
const LOG_DIR = path.join(ROOT, 'artifacts', 'logs');

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.mkdir(LOG_DIR, { recursive: true });

  const dev = spawnDevServer();
  let url;
  try {
    url = await waitForViteUrl(dev, 30_000);
  } catch (e) {
    dev.kill('SIGTERM');
    throw e;
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 900, height: 1400 },
    deviceScaleFactor: 1,
  });

  const consoleLines = [];
  page.on('console', (msg) => {
    const t = msg.type();
    const text = msg.text();
    consoleLines.push(`[${t}] ${text}`);
  });

  const querySuffix = process.env.SMOKE_QUERY ?? '';
  const targetUrl = querySuffix ? `${url}${url.includes('?') ? '&' : '?'}${querySuffix.replace(/^\?/, '')}` : url;

  // Be tolerant: some assets load async; wait for the first canvas to appear.
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('canvas', { timeout: 30_000 });
  await page.waitForTimeout(800);

  const models = await getModelOptions(page);
  if (models.length === 0) {
    throw new Error('モデル選択肢が取得できませんでした（selectが見つからない）');
  }

  // Single model screenshots.
  for (const m of models) {
    consoleLines.push(`--- MODEL ${m.label} ---`);
    await selectModel(page, m.value);
    // Some models animate PartOpacity early; wait a bit longer for stability.
    const waitMs = m.label === 'Mao' ? 3000 : 1400;
    await page.waitForTimeout(waitMs);
    await page.screenshot({ path: path.join(OUT_DIR, `single_${sanitize(m.label)}.png`) });

    // If the model exposes expressions, cycle them and capture proof screenshots.
    const exprs = await getExpressionOptions(page);
    if (exprs.length > 0) {
      consoleLines.push(`Expressions: ${exprs.map(x => x.label).join(', ')}`);
      for (const e of exprs) {
        await selectExpression(page, e.value);
        await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(OUT_DIR, `expr_${sanitize(m.label)}_${sanitize(e.label)}.png`) });
      }
      // Reset to "none" for next model.
      await selectExpression(page, '');
      await page.waitForTimeout(300);
    }

    if (m.label === 'Haru') {
      const canvas = page.locator('canvas').first();
      const box = await canvas.boundingBox();
      if (box) {
        const clip = {
          x: Math.max(0, box.x + box.width * 0.20),
          y: Math.max(0, box.y + box.height * 0.02),
          width: box.width * 0.60,
          height: box.height * 0.45,
        };
        await page.screenshot({ path: path.join(OUT_DIR, 'closeup_Haru.png'), clip });
      }
    }
  }

  // Two-model screenshots: enable and pick two distinct ones (first two if available).
  if (models.length >= 2) {
    await setTwoBody(page, true);
    await page.waitForTimeout(600);
    await selectSecondModel(page, models[1].value);
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(OUT_DIR, `double_${sanitize(models[0].label)}_${sanitize(models[1].label)}.png`) });
    await setTwoBody(page, false);
  }

  await browser.close();
  await stopDevServer(dev, 10_000);

  await fs.writeFile(path.join(LOG_DIR, 'smoke-console.log'), `${consoleLines.join('\n')}\n`, 'utf8');

  // Print output location for humans/CI logs.
  console.log(`[smoke:screenshots] saved to ${OUT_DIR}`);
}

function spawnDevServer() {
  // On Windows, spawning npm directly can throw EINVAL in some environments.
  // Use cmd.exe shim for robustness.
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return spawn(comspec, ['/d', '/s', '/c', 'npm run dev -- --host 127.0.0.1'], {
      cwd: ROOT,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  }

  return spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1'], {
    cwd: ROOT,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function waitForViteUrl(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      cleanup();
      reject(new Error(`Viteの起動URLを ${timeoutMs}ms 以内に検出できませんでした`));
    }, timeoutMs);

    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString();
      // Vite prints: "Local:   http://localhost:5173/"
      // or "Local:   http://127.0.0.1:5173/"
      const m = buf.match(/Local:\s*(http:\/\/(?:localhost|127\.0\.0\.1):\d+\/)/);
      if (m?.[1]) {
        cleanup();
        resolve(m[1]);
      }
    };

    const onExit = (code) => {
      cleanup();
      reject(new Error(`Viteが起動前に終了しました (code=${code})\n${buf}`));
    };

    const cleanup = () => {
      clearTimeout(deadline);
      child.stdout?.off('data', onData);
      child.stderr?.off('data', onData);
      child.off('exit', onExit);
    };

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', onExit);
  });
}

async function stopDevServer(child, timeoutMs) {
  if (child.exitCode != null) return;
  // Best-effort graceful stop.
  child.kill('SIGTERM');

  const start = Date.now();
  while (child.exitCode == null && Date.now() - start < timeoutMs) {
    await sleep(150);
  }

  if (child.exitCode != null) return;

  // On Windows, Vite is often a grandchild (cmd -> npm -> node).
  // Kill the entire process tree to avoid leaving watchers running.
  if (process.platform === 'win32' && child.pid) {
    await new Promise((resolve) => {
      const killer = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `taskkill /PID ${child.pid} /T /F`], {
        cwd: ROOT,
        env: process.env,
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('exit', resolve);
      killer.on('error', resolve);
    });
  } else {
    child.kill('SIGKILL');
  }

  child.stdout?.destroy();
  child.stderr?.destroy();
}

async function getModelOptions(page) {
  // First toolbar select is the main model select.
  return page.$$eval('.stage-toolbar select.viewer-select option', (opts) =>
    opts.map(o => ({ label: o.textContent?.trim() ?? '', value: o.value })).filter(x => x.value),
  );
}

async function selectModel(page, value) {
  const selects = page.locator('.stage-toolbar select.viewer-select');
  await selects.nth(0).selectOption(value);
}

async function setTwoBody(page, enabled) {
  const checkbox = page.locator('.stage-toolbar input[type="checkbox"]');
  const current = await checkbox.isChecked();
  if (current === enabled) return;
  await checkbox.click();
}

async function selectSecondModel(page, value) {
  const selects = page.locator('.stage-toolbar select.viewer-select');
  // When 2体表示 is enabled, second select appears after the checkbox label.
  await selects.nth(1).selectOption(value);
}

async function getExpressionOptions(page) {
  // Expression control only appears when the current model has expressions.
  const exprSelect = page.locator('.viewer-controls select.viewer-select');
  const count = await exprSelect.count();
  if (count === 0) return [];

  return exprSelect.first().locator('option').evaluateAll((opts) =>
    opts.map(o => ({ label: o.textContent?.trim() ?? '', value: o.value })).filter(x => x.value),
  );
}

async function selectExpression(page, value) {
  const exprSelect = page.locator('.viewer-controls select.viewer-select').first();
  await exprSelect.selectOption(value);
}

function sanitize(s) {
  return s.replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

