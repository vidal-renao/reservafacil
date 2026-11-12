// Programa el despachador de avisos en el proyecto de Supabase de producción: pg_cron llama cada 5 minutos a /api/jobs/dispatch con pg_net.
// El secreto (JOBS_SECRET) se guarda en el Vault del proyecto y el trabajo lo lee de allí: no queda escrito en ningún comando de cron.
// No imprime el secreto. Pensado para ejecutarse una vez, con la CLI de Supabase ya enlazada (`supabase link`) en el directorio de trabajo.
//
//   node scripts/schedule-dispatcher.mjs --env <archivo .env.production> --app-url https://tu-app.vercel.app --workdir <dir enlazado>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function option(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}
function fail(message) {
  console.error(message);
  process.exit(1);
}

const envFile = option('--env');
const appUrl = option('--app-url');
const workdir = option('--workdir');
if (!envFile || !appUrl || !workdir) fail('Uso: --env <archivo> --app-url <https://...> --workdir <directorio enlazado>');
if (!/^https:\/\/[^/\s']+$/.test(appUrl)) fail('--app-url debe ser una dirección https sin barra final');

const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
);
const secret = env.JOBS_SECRET;
if (!secret || secret.length < 32 || !/^[A-Za-z0-9_-]+$/.test(secret)) fail('JOBS_SECRET no es válido');

const tag = '$cmd$';
const command = `select net.http_post(url := '${appUrl}/api/jobs/dispatch', headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reservafacil_jobs_secret'), 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 20000)`;
const sql = [
  'create extension if not exists pg_net;',
  `select vault.create_secret('${secret}', 'reservafacil_jobs_secret', 'ReservaFácil: secreto del despachador de avisos');`,
  `select cron.schedule('reservafacil_dispatch', '*/5 * * * *', ${tag} ${command} ${tag});`,
  '',
].join('\n');

const dir = mkdtempSync(join(tmpdir(), 'rf-schedule-'));
const file = join(dir, 'schedule.sql');
try {
  writeFileSync(file, sql);
  execFileSync('supabase', ['db', 'query', '--linked', '-f', file], { cwd: workdir, stdio: ['ignore', 'ignore', 'inherit'] });
  console.log('Despachador programado: reservafacil_dispatch cada 5 minutos (secreto en el Vault, no mostrado)');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
