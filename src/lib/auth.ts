import 'server-only';
import { createSupabaseServerClient } from './supabase/server';

/**
 * Usuario autenticado, comprobado contra el servidor de Auth (getUser), nunca desde la cookie (getSession).
 * Devuelve null si no hay sesión válida.
 */
export async function getCurrentUser() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export function isEmailVerified(user: { email_confirmed_at?: string | null }): boolean {
  return Boolean(user.email_confirmed_at);
}
