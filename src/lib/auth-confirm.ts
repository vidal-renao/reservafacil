import { safeNextPath } from './safe-redirect';
import { confirmParamsSchema } from './schemas';

// Destino de los enlaces de los correos de Auth (confirmar la cuenta y recuperar la contraseña). Dos formas de enlace:
//  · token_hash + type: plantillas propias (local). Se verifica en el servidor, así que sirve desde cualquier dispositivo.
//  · code: flujo PKCE con las plantillas por defecto de Supabase (producción en un proyecto compartido con otras aplicaciones, cuyas
//    plantillas no se tocan). Solo se canjea en el mismo navegador que pidió el correo (cookie code_verifier): el enlace de otra
//    persona no abre ninguna sesión (login CSRF). La confirmación de la cuenta ya la hizo Auth al abrir el enlace.
// Confirmar la cuenta NUNCA deja una sesión abierta (login CSRF); recuperar la contraseña sí, hace falta para cambiarla.
// Devuelve la ruta (relativa a APP_URL) a la que redirigir. Nada de lo que llega en la dirección se usa sin validar.

export interface ConfirmDeps {
  verifyOtp: (type: 'signup' | 'recovery', tokenHash: string) => Promise<{ ok: boolean }>;
  exchangeCode: (code: string) => Promise<{ ok: boolean }>;
  signOut: () => Promise<void>;
}

const CODE = /^[A-Za-z0-9_-]{10,100}$/;

export async function confirmLink(params: URLSearchParams, deps: ConfirmDeps): Promise<string> {
  const next = safeNextPath(params.get('next'), '/de/login');
  const locale = next.split('/')[1] ?? 'de';
  const failure = `/${locale}/login?linkError=1`;
  const loginWith = (key: string): string => `/${locale}/login?${key}=1${next.endsWith('/login') ? '' : `&next=${encodeURIComponent(next)}`}`;

  // Un enlace legítimo lleva exactamente un token_hash y un type, o exactamente un code. Si un atacante consigue que el redirect_to de
  // la petición a Auth ya traiga el suyo, el correo auténtico llegaría con dos: se rechaza en lugar de usar el primero.
  for (const name of ['token_hash', 'type', 'code', 'next']) if (params.getAll(name).length > 1) return failure;
  const hasHash = params.has('token_hash');
  const hasCode = params.has('code');
  if (hasHash === hasCode) return failure;

  if (hasHash) {
    const parsed = confirmParamsSchema.safeParse({ token_hash: params.get('token_hash'), type: params.get('type') });
    if (!parsed.success) return failure;
    const verified = await deps.verifyOtp(parsed.data.type, parsed.data.token_hash);
    if (!verified.ok) return failure;
    if (parsed.data.type === 'recovery') return next;
    await deps.signOut();
    return loginWith('confirmed');
  }

  const code = params.get('code') ?? '';
  if (!CODE.test(code) || params.has('type')) return failure;
  const recovery = next.endsWith('/reset-password');
  const exchanged = await deps.exchangeCode(code);
  if (recovery) return exchanged.ok ? next : failure;
  // Alta: se abra donde se abra el enlace, Auth ya confirmó la cuenta; aquí solo se canjea el código si es este navegador.
  if (exchanged.ok) {
    await deps.signOut();
    return loginWith('confirmed');
  }
  return loginWith('confirmedMaybe');
}
