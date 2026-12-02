import { defineConfig, devices } from '@playwright/test';

// Las variables locales (claves del Supabase local) se leen de .env.local, que escribe scripts/write-env-local.mjs.
try {
  process.loadEnvFile('.env.local');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}

const port = 3100;
const appUrl = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: appUrl,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${port}`,
    url: `${appUrl}/de`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    // Los enlaces de los correos se construyen desde APP_URL: en las pruebas, el puerto de Playwright.
    env: { APP_URL: appUrl },
  },
});
