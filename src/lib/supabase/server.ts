import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getEnv } from '../env';
import { sessionCookieOptions } from './cookies';
import { dbSchema } from './schema';

/**
 * Cliente de Supabase con la sesión del usuario (cookies). Usa la clave anónima, así que todo pasa por RLS.
 * Para autorizar siempre se usa getUser(), que valida el token en el servidor de Auth; nunca getSession().
 */
export async function createSupabaseServerClient() {
  const env = getEnv();
  const store = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    db: { schema: dbSchema() },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          // La aplicación no tiene cliente de navegador: la sesión nunca debe ser legible desde JavaScript.
          for (const { name, value, options } of list) store.set(name, value, sessionCookieOptions(options));
        } catch {
          // Desde un Server Component no se pueden escribir cookies; el proxy ya refresca la sesión.
        }
      },
    },
  });
}

export type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;
