// Comprueba que ningún valor secreto de .env.local aparece en el código que se envía al navegador (.next/static) ni en
// public/ (constitución 5: las claves de servicio solo existen en el servidor). Lo ejecuta scripts/verify.ps1 después del
// build de los E2E. Se ejecuta con Node directamente (Node 24 admite TypeScript sin transpilar).
//   node scripts/check-build-secrets.ts
// Salida: 0 sin fugas, 1 con fugas (solo se imprime el NOMBRE del secreto y el archivo, nunca el valor), 2 si no hay build.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MIN_SECRET_LENGTH = 20;

export function parseEnvFile(path: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    const [, name, raw] = match;
    if (name === undefined || raw === undefined) continue;
    values[name] = raw.replace(/^(["'])(.*)\1$/, '$2');
  }
  return values;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

/** Devuelve «NOMBRE en archivo» por cada secreto que aparece en algún archivo. Lanza si el directorio no existe. */
export function findLeaks(dir: string, secrets: Record<string, string>): string[] {
  if (!existsSync(dir)) throw new Error(`No existe ${dir}`);
  const candidates = Object.entries(secrets).filter(([, value]) => value.length >= MIN_SECRET_LENGTH);
  const leaks: string[] = [];
  for (const file of files(dir)) {
    const content = readFileSync(file, 'latin1');
    for (const [name, value] of candidates) {
      if (content.includes(value)) leaks.push(`${name} en ${file}`);
    }
  }
  return leaks;
}

function main(): number {
  const env = existsSync('.env.local') ? parseEnvFile('.env.local') : {};
  const secrets: Record<string, string> = {};
  // Además de los secretos, la clave anónima y la URL de Supabase no deben llegar al navegador: la aplicación no tiene
  // cliente de navegador, y quien las tuviera podría consultar la API pública de Auth (que permite distinguir cuentas
  // existentes) sin pasar por la aplicación. Si T-07 necesita un cliente de navegador, esta comprobación se revisa a propósito.
  for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_DB_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'JOBS_SECRET', 'CRON_SECRET', 'SMTP_PASSWORD']) {
    const value = env[name];
    if (value) secrets[name] = value;
  }
  if (Object.keys(secrets).length === 0) {
    console.error('No hay secretos en .env.local que comprobar');
    return 2;
  }
  if (!existsSync('.next/static')) {
    console.error('No hay build en .next/static');
    return 2;
  }
  const leaks = [...findLeaks('.next/static', secrets), ...(existsSync('public') ? findLeaks('public', secrets) : [])];
  for (const leak of leaks) console.error(`FUGA: ${leak}`);
  if (leaks.length === 0) console.log(`Sin fugas: ${Object.keys(secrets).join(', ')} no aparecen en el código del navegador`);
  return leaks.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-build-secrets.ts')) process.exit(main());
