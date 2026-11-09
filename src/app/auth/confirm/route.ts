import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/lib/env';
import { safeNextPath } from '@/lib/safe-redirect';
import { confirmParamsSchema } from '@/lib/schemas';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Destino de los enlaces de los correos de Auth (confirmación de cuenta y recuperación de contraseña). Las plantillas
// (supabase/templates) apuntan aquí con token_hash y type; así el enlace funciona desde cualquier dispositivo, no solo
// desde el navegador en el que se pidió. Las redirecciones se construyen sobre APP_URL, nunca sobre la cabecera Host.
export async function GET(request: NextRequest) {
  const { APP_URL } = getEnv();
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get('next'), '/de/login');
  const locale = next.split('/')[1] ?? 'de';
  const failure = NextResponse.redirect(new URL(`/${locale}/login?linkError=1`, APP_URL));

  // Un enlace legítimo lleva exactamente un token_hash y un type. Si un atacante consigue que el redirect_to de la
  // petición a Auth ya traiga el suyo, el correo auténtico llegaría con dos: se rechaza en lugar de usar el primero
  // (fijación de sesión: la víctima quedaría dentro de la cuenta del atacante).
  if (params.getAll('token_hash').length !== 1 || params.getAll('type').length !== 1 || params.getAll('next').length > 1) {
    return failure;
  }
  const parsed = confirmParamsSchema.safeParse({ token_hash: params.get('token_hash'), type: params.get('type') });
  if (!parsed.success) return failure;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ type: parsed.data.type, token_hash: parsed.data.token_hash });
  if (error) return failure;
  if (parsed.data.type === 'signup') {
    // Confirmar la cuenta NO abre sesión: con un enlace ajeno (de la cuenta de un atacante) la víctima quedaría dentro de la
    // cuenta del atacante (login CSRF, revisión de seguridad de T-10). Quien confirma entra después con su contraseña.
    await supabase.auth.signOut();
    const target = new URL(`/${locale}/login`, APP_URL);
    target.searchParams.set('confirmed', '1');
    if (!next.endsWith('/login')) target.searchParams.set('next', next);
    return NextResponse.redirect(target);
  }
  return NextResponse.redirect(new URL(next, APP_URL));
}
