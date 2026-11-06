import type { CookieOptions } from '@supabase/ssr';

/**
 * Atributos de la cookie de sesión. @supabase/ssr usa por defecto httpOnly=false y no pone Secure; aquí se fuerza
 * httpOnly (la aplicación no usa cliente de navegador) y SameSite=Lax, y Secure cuando APP_URL es https (producción).
 */
export function sessionCookieOptions(options: CookieOptions | undefined): CookieOptions {
  return {
    ...options,
    httpOnly: true,
    sameSite: 'lax',
    secure: (process.env.APP_URL ?? '').startsWith('https:'),
  };
}
