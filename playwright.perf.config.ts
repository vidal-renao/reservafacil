import { defineConfig } from '@playwright/test';

// Rendimiento (NFR-003): Lighthouse móvil sobre la build de producción. No forma parte de verify.ps1 (tarda y depende de la máquina):
// se ejecuta con `npm run test:perf` y deja su evidencia en docs/qa/evidence/T-10-lighthouse.json.
try {
  process.loadEnvFile('.env.local');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}

const port = 3101;
const appUrl = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'tests/perf',
  outputDir: 'test-results-perf',
  reporter: [['list']],
  retries: 0,
  workers: 1,
  timeout: 600_000,
  use: { baseURL: appUrl },
  webServer: {
    command: `npm run build && npm run start -- --port ${port}`,
    url: `${appUrl}/de`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: { APP_URL: appUrl },
  },
});
