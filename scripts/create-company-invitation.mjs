// Comando de servidor con el que Vidal (platform_admin) genera una invitación de alta de peluquería (REQ-001, D-1).
// No hay interfaz: el plan lo define como un comando. Guarda SOLO el hash SHA-256 del token en private.company_invitations
// y escribe el enlace de alta una única vez.
//
//   node scripts/create-company-invitation.mjs [--days 7] [--json]
//
// Usa SUPABASE_DB_URL (de .env.local). Se niega a ejecutarse contra una base de datos que no sea local: en producción la
// ejecuta Vidal con su propio acceso, tras decidir cómo (puerta 3). Salida: 0 correcto, 1 error.
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function option(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

// Modo producción: no se conecta a ninguna base de datos. Genera el token, imprime el SQL (solo con el hash SHA-256) para ejecutarlo
// en el proyecto de Supabase y el enlace de alta, que se muestra una sola vez.
//   node scripts/create-company-invitation.mjs --print-sql --app-url https://tu-dominio [--days 7]
if (process.argv.includes('--print-sql')) {
  const appUrlArg = option('--app-url');
  if (!appUrlArg || !/^https:\/\/[^/\s]+$/.test(appUrlArg)) fail('--app-url debe ser una dirección https sin barra final');
  const daysText = option('--days') ?? '7';
  if (!/^\d+$/.test(daysText) || Number(daysText) < 1 || Number(daysText) > 30) fail('--days debe ser un entero entre 1 y 30');
  const printedToken = randomBytes(32).toString('base64url');
  const printedHash = createHash('sha256').update(printedToken, 'utf8').digest('hex');
  console.log('-- Ejecutar en el SQL del proyecto de producción (solo guarda el hash del token):');
  console.log(`insert into private.company_invitations (token_hash, expires_at) values (decode('${printedHash}', 'hex'), now() + interval '${daysText} days');`);
  console.log(`
Enlace de alta (se muestra una sola vez; entrégalo al dueño del salón):
${appUrlArg}/de/onboarding/${printedToken}`);
  process.exit(0);
}

try {
  process.loadEnvFile('.env.local');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) fail('SUPABASE_DB_URL no está definida (ver .env.local)');
let host;
try {
  host = new URL(dbUrl).hostname;
} catch {
  fail('SUPABASE_DB_URL no es una URL válida');
}
if (!LOCAL_HOSTS.has(host)) fail(`La base de datos (${host}) no es local: este comando solo se ejecuta contra la base local`);

const daysArg = option('--days') ?? '7';
const days = Number(daysArg);
if (!/^\d+$/.test(daysArg) || !Number.isInteger(days) || days < 1 || days > 30) fail('--days debe ser un entero entre 1 y 30');

const token = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(token, 'utf8').digest();

const sql = postgres(dbUrl, { max: 1, connect_timeout: 10 });
try {
  const rows = await sql`
    insert into private.company_invitations (token_hash, expires_at)
    values (${hash}, now() + make_interval(days => ${days}))
    returning expires_at`;
  const expiresAt = rows[0]?.expires_at;
  const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
  const url = `${appUrl}/de/onboarding/${token}`;
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ token, expires_at: expiresAt, url }));
  } else {
    console.log(`Enlace de alta (se muestra una sola vez, caduca el ${new Date(expiresAt).toISOString()}):\n${url}`);
  }
} catch {
  fail('No se pudo guardar la invitación');
} finally {
  await sql.end({ timeout: 5 });
}
