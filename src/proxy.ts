import { createServerClient } from '@supabase/ssr';
import createIntlMiddleware from 'next-intl/middleware';
import type { NextRequest } from 'next/server';
import { routing } from './i18n/routing';
import { sessionCookieOptions } from './lib/supabase/cookies';

// Next.js 16: el antiguo «middleware» se llama «proxy» (ADR-0003). Un único proxy hace dos cosas: enrutar por idioma
// (next-intl) y refrescar la sesión de Supabase en cada petición. No toma decisiones de autorización: cada página y cada
// acción comprueba el usuario con getUser() en el servidor.
const intl = createIntlMiddleware(routing);

const SESSION_COOKIE = /^sb-.*-auth-token/;

export async function proxy(request: NextRequest) {
  const response = intl(request);

  const hasSession = request.cookies.getAll().some((cookie) => SESSION_COOKIE.test(cookie.name));
  if (hasSession) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && anonKey) {
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (list) => {
            for (const { name, value, options } of list) response.cookies.set(name, value, sessionCookieOptions(options));
          },
        },
      });
      await supabase.auth.getUser();
    }
  }

  response.headers.set('x-reservafacil-proxy', '1');
  return response;
}

export const config = {
  // Todo menos la API, los archivos internos de Next, los archivos con extensión y la ruta de confirmación de enlaces.
  matcher: ['/((?!api|auth|_next|_vercel|.*\\..*).*)'],
};
