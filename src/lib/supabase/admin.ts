import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getEnv } from '../env';
import { dbSchema } from './schema';

/**
 * Cliente con la clave de servicio (rol service_role). Solo existe en el servidor (import 'server-only') y solo se usa
 * a través de src/lib/rpc.ts, que fija qué funciones se llaman con él. No se usa para leer ni escribir tablas.
 */
export function createSupabaseAdminClient() {
  const env = getEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: dbSchema() },
  });
}
