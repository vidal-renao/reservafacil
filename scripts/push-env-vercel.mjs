// Sube a Vercel (entorno Production) las variables de deploy/.env.production con la CLI de Vercel ya autenticada, SIN imprimir ningún valor.
// Las variables con secreto se crean como «sensitive» (no se pueden volver a leer desde Vercel). Las vacías se saltan y se avisa.
//
//   node scripts/push-env-vercel.mjs --scope <equipo-vercel>  (o variable VERCEL_SCOPE)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}
const scope = option('--scope', process.env.VERCEL_SCOPE);
if (!scope) throw new Error('Indica el equipo de Vercel con --scope <equipo> o la variable VERCEL_SCOPE.');
const SENSITIVE = new Set(['SUPABASE_SERVICE_ROLE_KEY', 'JOBS_SECRET', 'SMTP_PASSWORD', 'NEXT_PUBLIC_SUPABASE_ANON_KEY']);

const entries = readFileSync('deploy/.env.production', 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => {
    const index = line.indexOf('=');
    return [line.slice(0, index), line.slice(index + 1)];
  });

let pushed = 0;
const skipped = [];
for (const [key, value] of entries) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`Nombre de variable no válido: ${key}`);
  if (value === '') {
    skipped.push(key);
    continue;
  }
  const args = ['env', 'add', key, 'production', '--force', '--scope', scope, ...(SENSITIVE.has(key) ? ['--sensitive'] : [])];
  const result = spawnSync('vercel', args, { input: value, encoding: 'utf8', shell: true });
  if (result.status !== 0) {
    console.error(`Falló ${key}: ${(result.stderr || '').split('\n').filter((l) => l.trim() !== '').slice(-1)[0] ?? 'error'}`);
    process.exit(1);
  }
  pushed += 1;
  console.log(`ok ${key}${SENSITIVE.has(key) ? ' (sensitive)' : ''}`);
}
console.log(`${pushed} variables subidas${skipped.length ? `; vacías, sin subir: ${skipped.join(', ')}` : ''}`);
