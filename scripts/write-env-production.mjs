// Escribe deploy/.env.production (ignorado por Git) con las variables de entorno del despliegue, SIN imprimir ningún secreto.
// Las claves del proyecto de Supabase salen de la CLI (ya autenticada) y el secreto del despachador se genera aquí. El propietario
// importa el archivo en Vercel (Settings > Environment Variables > Import .env) y lo borra; la clave SMTP de Resend la añade él.
//
//   node scripts/write-env-production.mjs --project-ref <ref> --app-url https://tu-app.vercel.app [--schema reservafacil]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}
function fail(message) {
  console.error(message);
  process.exit(1);
}

const ref = option('--project-ref');
const appUrl = option('--app-url');
const schema = option('--schema', 'reservafacil');
if (!ref || !/^[a-z]{20}$/.test(ref)) fail('--project-ref no es un identificador de proyecto de Supabase');
if (!appUrl || !/^https:\/\/[^/\s]+$/.test(appUrl)) fail('--app-url debe ser una dirección https sin barra final');
if (!/^[a-z][a-z0-9_]{0,40}$/.test(schema)) fail('--schema no es un nombre de esquema válido');

const raw = execFileSync('supabase', ['projects', 'api-keys', '--project-ref', ref, '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const keys = JSON.parse(raw.slice(raw.indexOf('[')));
const keyOf = (name) => keys.find((k) => k.name === name)?.api_key;
const anon = keyOf('anon');
// Preferible una clave secreta propia de la aplicación (se rota sin afectar a las demás aplicaciones del proyecto): en el panel de Supabase,
// API Keys > Create new secret key, con el nombre «reservafacil». Si no existe se usa la clave service_role heredada del proyecto, que es
// común a todas las aplicaciones y da acceso a todos los esquemas.
const own = keys.find((k) => k.name === 'reservafacil' && k.type === 'secret')?.api_key;
const service = own ?? keyOf('service_role');
if (!anon || !service) fail('No se pudieron leer las claves anon y service_role del proyecto');
console.log(own ? 'Clave secreta propia «reservafacil» encontrada: se usa esa.' : 'AVISO: no hay clave secreta «reservafacil»; se usa la service_role del proyecto (común a todas las aplicaciones).');

const lines = [
  '# GENERADO por scripts/write-env-production.mjs. Contiene secretos: no lo subas a Git; impórtalo en Vercel y bórralo.',
  `NEXT_PUBLIC_SUPABASE_URL=https://${ref}.supabase.co`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
  `SUPABASE_SERVICE_ROLE_KEY=${service}`,
  `SUPABASE_DB_SCHEMA=${schema}`,
  `APP_URL=${appUrl}`,
  'TRUSTED_PROXY_HOPS=1',
  `JOBS_SECRET=${randomBytes(36).toString('base64url')}`,
  'EMAIL_REAL_ENABLED=true',
  'SMTP_HOST=smtp.resend.com',
  'SMTP_PORT=465',
  'SMTP_USER=resend',
  '# Pega aquí la clave de API de Resend (la creas tú en resend.com):',
  'SMTP_PASSWORD=',
  'EMAIL_FROM=ReservaFácil <onboarding@resend.dev>',
  'SMS_PROVIDER=simulated',
  'SMS_REAL_ENABLED=false',
  '',
];
mkdirSync('deploy', { recursive: true });
writeFileSync('deploy/.env.production', lines.join('\n'));
console.log(`deploy/.env.production escrito (${lines.length - 1} líneas; secretos no mostrados)`);
