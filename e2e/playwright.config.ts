import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3100);
const multiPort = Number(process.env.E2E_MULTI_PORT ?? 3101);
// この実行の識別子。2 つのサーバのうち先にロックを取った方だけが画面を再ビルドする(E2E_REBUILD=1 のとき)
const buildEnv = { E2E_BUILD_ID: process.env.E2E_BUILD_ID ?? String(Date.now()) };
/** 複数のナレッジ(KNOWLEDGE_DIR1 / KNOWLEDGE_DIR2)のサーバで動かすテスト */
const MULTI = /-multi\.spec\.ts$/;

export default defineConfig({
  testDir: './tests',
  // 単一の DB を共有するため直列実行する
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'off',
    screenshot: 'only-on-failure',
    locale: 'ja-JP',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'single', testIgnore: MULTI },
    { name: 'multi', testMatch: MULTI, use: { baseURL: `http://127.0.0.1:${multiPort}` } },
  ],
  webServer: [
    {
      command: 'bash scripts/start-server.sh',
      env: buildEnv,
      url: `http://127.0.0.1:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'bash scripts/start-server.sh multi',
      env: buildEnv,
      url: `http://127.0.0.1:${multiPort}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
