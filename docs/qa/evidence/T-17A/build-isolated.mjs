// Reproducible local build: no .env files, no real credentials, no migrations.
import { cpSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const target = resolve(root, 'test-results/t17a-app');
mkdirSync(target, { recursive: true });
for (const item of ['src', 'public', 'messages', 'package.json', 'package-lock.json', 'tsconfig.json', 'next.config.ts']) {
  cpSync(resolve(root, item), resolve(target, item), { recursive: true });
}
if (!existsSync(resolve(target, 'node_modules'))) symlinkSync(resolve(root, 'node_modules'), resolve(target, 'node_modules'), 'junction');
const env = {
  ...Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'COMSPEC', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'].filter((key) => process.env[key]).map((key) => [key, process.env[key]])),
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:59999',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 't17a-local-placeholder-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 't17a-local-placeholder-service-key',
  SUPABASE_DB_URL: 'postgresql://unused:unused@127.0.0.1:59998/unused',
  SUPABASE_DB_SCHEMA: 'public',
  APP_URL: 'http://127.0.0.1:3171',
  SMTP_HOST: '127.0.0.1', SMTP_PORT: '59997',
  EMAIL_REAL_ENABLED: 'false', SMS_REAL_ENABLED: 'false', SMS_PROVIDER: 'simulated',
  NEXT_TELEMETRY_DISABLED: '1',
};
const start = process.argv.includes('--start');
console.log(JSON.stringify({ target, mode: start ? 'start' : 'build', database: 'loopback placeholders; no database', realDelivery: false }));
const result = spawnSync(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), ...(start ? ['start', '--hostname', '127.0.0.1', '--port', '3171'] : ['build'])], { cwd: target, env, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
