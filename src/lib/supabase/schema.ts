// Esquema de PostgreSQL de la aplicación. En local (y en las pruebas) es `public`. En producción el proyecto de Supabase se comparte con
// otras aplicaciones, así que ReservaFácil vive en su propio esquema (`reservafacil`, con `reservafacil_private` para lo interno) y todas
// las llamadas lo usan: SUPABASE_DB_SCHEMA. Solo se admite un identificador simple y nunca un esquema del sistema ni de Supabase.

const SIMPLE = /^[a-z][a-z0-9_]{0,62}$/;
const FORBIDDEN = new Set(['pg_catalog', 'information_schema', 'auth', 'storage', 'realtime', 'extensions', 'vault', 'cron', 'net', 'graphql', 'graphql_public']);

export function dbSchema(env: Record<string, string | undefined> = process.env): string {
  const value = env.SUPABASE_DB_SCHEMA;
  if (value === undefined || value === '') {
    // En producción el proyecto es compartido: sin esquema propio la app apuntaría al esquema public de las demás aplicaciones.
    if (env.NODE_ENV === 'production') {
      throw new Error('SUPABASE_DB_SCHEMA es obligatorio en producción: sin él la app apuntaría al esquema public del proyecto compartido');
    }
    return 'public';
  }
  if (!SIMPLE.test(value) || FORBIDDEN.has(value) || value.startsWith('pg_')) throw new Error('SUPABASE_DB_SCHEMA no es un nombre de esquema válido');
  return value;
}
