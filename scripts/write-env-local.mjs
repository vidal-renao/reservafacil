// Escribe .env.local solo con las claves del Supabase LOCAL (supabase status -o env).
// Lo usan bootstrap.ps1 y la CI. Sin dependencias.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
const values = {};
for (const line of raw.split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)="?([^"]*)"?$/.exec(line.trim());
  if (match) values[match[1]] = match[2];
}

const url = values.API_URL;
const anon = values.ANON_KEY ?? values.PUBLISHABLE_KEY;
const service = values.SERVICE_ROLE_KEY ?? values.SECRET_KEY;
const db = values.DB_URL;
if (!url || !anon || !service || !db) {
  console.error('La salida de supabase status no tiene las variables esperadas.');
  process.exit(1);
}
for (const value of [url, db]) {
  const host = new URL(value).hostname;
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    console.error(`Se niega a escribir un host que no es local: ${host}`);
    process.exit(1);
  }
}

const lines = [
  `NEXT_PUBLIC_SUPABASE_URL=${url}`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
  `SUPABASE_SERVICE_ROLE_KEY=${service}`,
  `SUPABASE_DB_URL=${db}`,
  'APP_URL=http://localhost:3000',
  'EMAIL_PROVIDER=local-smtp',
  'EMAIL_REAL_ENABLED=false',
  'SMTP_HOST=127.0.0.1',
  'SMTP_PORT=54325',
  'SMS_PROVIDER=simulated',
  'SMS_REAL_ENABLED=false',
  // Secreto del despachador de avisos (/api/jobs/dispatch): aleatorio y solo local.
  `JOBS_SECRET=${randomBytes(24).toString('hex')}`,
];
writeFileSync('.env.local', `${lines.join('\n')}\n`, { encoding: 'utf8' });
console.log('.env.local escrito con claves locales.');
