import { describe, expect, it, vi } from 'vitest';
import { confirmLink, type ConfirmDeps } from '../../src/lib/auth-confirm';

// Destino de los enlaces de los correos de Auth. Dos formas de enlace:
//  · token_hash + type (plantillas propias, local): se verifica en el servidor.
//  · code (flujo PKCE con las plantillas por defecto de Supabase, producción en un proyecto compartido): solo se canjea en el mismo
//    navegador que pidió el correo (cookie code_verifier), así que el enlace de otra persona no abre ninguna sesión (login CSRF).
// Confirmar la cuenta NUNCA deja una sesión abierta; recuperar la contraseña sí (hace falta para cambiarla).

const HASH = 'a'.repeat(40);
const CODE = '5b1c9c0e-6a3f-4c35-9a41-7b0f7d2f6c11';

function deps(overrides: Partial<ConfirmDeps> = {}): ConfirmDeps & { verifyOtp: ReturnType<typeof vi.fn>; exchangeCode: ReturnType<typeof vi.fn>; signOut: ReturnType<typeof vi.fn> } {
  return {
    verifyOtp: vi.fn().mockResolvedValue({ ok: true }),
    exchangeCode: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as never;
}

const q = (query: string) => new URLSearchParams(query);

describe('confirmLink con token_hash', () => {
  it('signup: verifica, cierra la sesión y lleva al inicio de sesión con el aviso', async () => {
    const d = deps();
    const result = await confirmLink(q(`token_hash=${HASH}&type=signup&next=%2Fde%2Faccount`), d);
    expect(d.verifyOtp).toHaveBeenCalledWith('signup', HASH);
    expect(d.signOut).toHaveBeenCalledTimes(1);
    expect(result).toBe('/de/login?confirmed=1&next=%2Fde%2Faccount');
  });

  it('recovery: verifica y lleva a la página de la nueva contraseña con la sesión abierta', async () => {
    const d = deps();
    expect(await confirmLink(q(`token_hash=${HASH}&type=recovery&next=%2Fes%2Freset-password`), d)).toBe('/es/reset-password');
    expect(d.signOut).not.toHaveBeenCalled();
  });

  it('un token inválido o caducado lleva al login con el aviso de enlace', async () => {
    const d = deps({ verifyOtp: vi.fn().mockResolvedValue({ ok: false }) });
    expect(await confirmLink(q(`token_hash=${HASH}&type=signup&next=%2Fde%2Faccount`), d)).toBe('/de/login?linkError=1');
  });
});

describe('confirmLink con code (PKCE)', () => {
  it('recuperación: canjea el código en este navegador y lleva a la nueva contraseña', async () => {
    const d = deps();
    expect(await confirmLink(q(`code=${CODE}&next=%2Fde%2Freset-password`), d)).toBe('/de/reset-password');
    expect(d.exchangeCode).toHaveBeenCalledWith(CODE);
    expect(d.signOut).not.toHaveBeenCalled();
  });

  it('alta: canjea, cierra la sesión y lleva al login con el aviso (no deja sesión)', async () => {
    const d = deps();
    expect(await confirmLink(q(`code=${CODE}&next=%2Fde%2Fonboarding%2Fabc`), d)).toBe('/de/login?confirmed=1&next=%2Fde%2Fonboarding%2Fabc');
    expect(d.signOut).toHaveBeenCalledTimes(1);
  });

  it('el código de otra persona (sin la cookie de este navegador) no abre sesión: la recuperación da error de enlace', async () => {
    const d = deps({ exchangeCode: vi.fn().mockResolvedValue({ ok: false }) });
    expect(await confirmLink(q(`code=${CODE}&next=%2Fde%2Freset-password`), d)).toBe('/de/login?linkError=1');
    expect(d.signOut).not.toHaveBeenCalled();
  });

  it('alta abierta desde otro dispositivo: el canje falla pero la cuenta ya quedó confirmada por Auth; mensaje neutro y sin sesión', async () => {
    const d = deps({ exchangeCode: vi.fn().mockResolvedValue({ ok: false }) });
    expect(await confirmLink(q(`code=${CODE}&next=%2Fde%2Faccount`), d)).toBe('/de/login?confirmedMaybe=1&next=%2Fde%2Faccount');
  });
});

describe('confirmLink rechaza lo raro', () => {
  const cases: [string, string][] = [
    ['dos token_hash', `token_hash=${HASH}&token_hash=${'b'.repeat(40)}&type=signup`],
    ['dos type', `token_hash=${HASH}&type=signup&type=recovery`],
    ['dos code', `code=${CODE}&code=${CODE}`],
    ['code y token_hash a la vez', `code=${CODE}&token_hash=${HASH}&type=signup`],
    ['dos next', `token_hash=${HASH}&type=signup&next=%2Fde%2Fa&next=%2Fde%2Fb`],
    ['type no admitido', `token_hash=${HASH}&type=magiclink`],
    ['sin nada', ''],
    ['code con caracteres raros', 'code=%3Cscript%3E'],
    ['token_hash corto', 'token_hash=abc&type=signup'],
  ];
  for (const [label, query] of cases) {
    it(label, async () => {
      const d = deps();
      expect(await confirmLink(q(query), d)).toBe('/de/login?linkError=1');
      expect(d.verifyOtp).not.toHaveBeenCalled();
      expect(d.exchangeCode).not.toHaveBeenCalled();
    });
  }

  it('next externo o con consulta no se sigue: se usa el destino por defecto', async () => {
    const d = deps();
    expect(await confirmLink(q(`code=${CODE}&next=https%3A%2F%2Fevil.example`), d)).toBe('/de/login?confirmed=1');
    expect(await confirmLink(q(`code=${CODE}&next=%2F%2Fevil.example`), d)).toBe('/de/login?confirmed=1');
  });
});
