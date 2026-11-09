// Genera el SQL de producción: las mismas migraciones, pero en un esquema propio en lugar de `public` y `private`.
//
// Producción comparte el proyecto de Supabase con otras aplicaciones (el plan gratuito limita a dos proyectos). ReservaFácil vive en
// `reservafacil` (lo que en local es `public`) y `reservafacil_private` (lo que en local es `private`), sin tocar nada de las demás.
// Las migraciones calificaban siempre los nombres (`public.x`, `private.x`) y las funciones fijan `search_path = ''`, por eso el cambio
// es una sustitución de nombres; lo que NO se puede traducir (cambios globales de privilegios por defecto) se quita o se acota.
//
//   node scripts/build-schema-sql.mjs [--schema reservafacil] [--out deploy/supabase] [--tests .tmp-schema-tests]
//
// --out    escribe las migraciones traducidas (una por fichero, en orden).
// --tests  escribe también las pruebas pgTAP traducidas, para ejecutarlas contra el esquema nuevo en local.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const schema = option('--schema', 'reservafacil');
if (!/^[a-z][a-z0-9_]{0,40}$/.test(schema)) throw new Error('Nombre de esquema no válido');
const priv = `${schema}_private`;
const outDir = option('--out', 'deploy/supabase');
const testsDir = process.argv.includes('--tests') ? option('--tests', '.tmp-schema-tests') : null;

const normalize = (text) => text.split('\r\n').join('\n');

/** Traduce un fichero SQL de `public`/`private` a los esquemas propios. */
export function translate(sql, { forTests = false } = {}) {
  let out = normalize(sql);

  // Cambio global de privilegios por defecto (sin `in schema`): afectaría a las demás aplicaciones del proyecto. Se quita.
  out = out.replace(/^alter default privileges for role postgres revoke execute on functions from public;\n/gm, '-- (quitado en producción: afectaría a los demás esquemas del proyecto; cada función ya se revoca a public de forma explícita)\n');

  // Referencias calificadas y declaraciones de esquema.
  out = out.replace(/\bcreate schema if not exists private;/g, `create schema if not exists ${schema};\ncreate schema if not exists ${priv};`);
  out = out.replace(/\bschema private\b/g, `schema ${priv}`);
  out = out.replace(/\bschema public\b/g, `schema ${schema}`);
  out = out.replace(/\bpublic\.(?=[a-z_"(])/g, `${schema}.`);
  out = out.replace(/\bprivate\.(?=[a-z_"(])/g, `${priv}.`);

  // Los trabajos de pg_cron son globales al proyecto: se prefijan para no chocar con los de otras aplicaciones.
  out = out.replace(/cron\.schedule\('([a-z_]+)'/g, `cron.schedule('${schema}_$1'`);

  if (forTests) {
    out = out.replace(/jobname = '([a-z_]+)'/g, `jobname = '${schema}_$1'`);
    out = out.replace(/table_schema = 'public'/g, `table_schema = '${schema}'`);
    out = out.replace(/schemaname = 'public'/g, `schemaname = '${schema}'`);
    out = out.replace(/nspname in \('public', 'private'\)/g, `nspname in ('${schema}', '${priv}')`);
    out = out.replace(/nspname = 'public'/g, `nspname = '${schema}'`);
    out = out.replace(/relnamespace = 'public'::regnamespace/g, `relnamespace = '${schema}'::regnamespace`);
    out = out.replace(/pronamespace = 'public'::regnamespace/g, `pronamespace = '${schema}'::regnamespace`);
    out = out.replace(/'public', '(\w+)', '/g, `'${schema}', '$1', '`);
  }
  return out;
}

const prologue = `-- ReservaFácil: esquemas propios dentro del proyecto compartido de Supabase.
-- PostgREST cambia al rol anon, authenticated o service_role: necesitan USAGE en el esquema público de la aplicación. El esquema
-- interno solo lo usa authenticated (las políticas de RLS llaman a sus funciones auxiliares); el resto de privilegios son los de
-- cada migración.
create schema if not exists ${schema};
create schema if not exists ${priv};
comment on schema ${schema} is 'ReservaFácil: reservas online para peluquerías (esquema propio; no tocar desde otras aplicaciones)';
comment on schema ${priv} is 'ReservaFácil: funciones y tablas internas (sin acceso desde la API)';
grant usage on schema ${schema} to anon, authenticated, service_role;
-- En public, Supabase concede estos privilegios por defecto; aquí se pide lo mismo que queda en local tras las migraciones (service_role solo
-- lee las tablas; no escribe, ver T-10). Sin esto un esquema propio no los tendría.
alter default privileges for role postgres in schema ${schema} grant select on tables to service_role;
`;

if (process.argv[1]?.endsWith('build-schema-sql.mjs')) {
  const migrations = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, '00000000000000_reservafacil_schemas.sql'), prologue);
  for (const file of migrations) {
    const translated = translate(readFileSync(join('supabase/migrations', file), 'utf8'));
    writeFileSync(join(outDir, file), `-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/${file}. No editar a mano.\n${translated}`);
  }
  console.log(`${migrations.length + 1} ficheros en ${outDir}`);

  if (testsDir) {
    mkdirSync(testsDir, { recursive: true });
    for (const file of readdirSync('supabase/tests').filter((f) => f.endsWith('.sql')).sort()) {
      writeFileSync(join(testsDir, file), translate(readFileSync(join('supabase/tests', file), 'utf8'), { forTests: true }));
    }
    console.log(`pruebas traducidas en ${testsDir}`);
  }
}
