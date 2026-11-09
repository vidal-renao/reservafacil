import { NextResponse, type NextRequest } from 'next/server';
import { confirmLink } from '@/lib/auth-confirm';
import { getEnv } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Destino de los enlaces de los correos de Auth (confirmación de cuenta y recuperación de contraseña); la lógica y sus reglas están en
// src/lib/auth-confirm.ts. Las redirecciones se construyen sobre APP_URL, nunca sobre la cabecera Host.
export async function GET(request: NextRequest) {
  const { APP_URL } = getEnv();
  const supabase = await createSupabaseServerClient();
  const path = await confirmLink(request.nextUrl.searchParams, {
    verifyOtp: async (type, tokenHash) => ({ ok: !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error }),
    exchangeCode: async (code) => ({ ok: !(await supabase.auth.exchangeCodeForSession(code)).error }),
    signOut: async () => {
      await supabase.auth.signOut();
    },
  });
  return NextResponse.redirect(new URL(path, APP_URL));
}
