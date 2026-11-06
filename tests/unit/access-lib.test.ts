import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assertEmailHostAllowed, isLocalHost } from '../../src/lib/email/guard';
import { safeNextPath } from '../../src/lib/safe-redirect';
import {
  acceptCompanySchema,
  acceptStaffSchema,
  inviteStaffSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
} from '../../src/lib/schemas';

function keys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}
const load = (locale: string): unknown => JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8'));

describe('paridad de idiomas (REQ-022)', () => {
  it('de, en y es tienen exactamente las mismas claves', () => {
    const de = keys(load('de')).sort();
    expect(keys(load('en')).sort()).toEqual(de);
    expect(keys(load('es')).sort()).toEqual(de);
  });

  it('ninguna traducción está vacía y los marcadores {…} coinciden entre idiomas', () => {
    const flat = (obj: unknown, prefix = ''): [string, string][] =>
      typeof obj === 'object' && obj !== null
        ? Object.entries(obj).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k))
        : [[prefix, String(obj)]];
    const de = new Map(flat(load('de')));
    for (const locale of ['en', 'es']) {
      for (const [key, value] of flat(load(locale))) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
        // Argumentos ICU de primer nivel ({name} o {count, plural, …}); el texto de las ramas de un plural no cuenta.
        const placeholders = (s: string) => {
          const names: string[] = [];
          let depth = 0;
          for (let i = 0; i < s.length; i += 1) {
            if (s[i] === '{') {
              if (depth === 0) names.push(/^\w+/.exec(s.slice(i + 1))?.[0] ?? '');
              depth += 1;
            } else if (s[i] === '}') depth -= 1;
          }
          return names.sort().join(',');
        };
        expect(placeholders(value), `${locale}:${key}`).toBe(placeholders(de.get(key) ?? ''));
      }
    }
  });
});

describe('safeNextPath: solo rutas internas con idioma', () => {
  it.each([
    ['/de/account', '/de/account'],
    ['/en/dashboard', '/en/dashboard'],
    ['/es/reset-password', '/es/reset-password'],
    ['/de/onboarding/abc_DEF-123', '/de/onboarding/abc_DEF-123'],
  ])('admite %s', (input, expected) => {
    expect(safeNextPath(input, '/de/login')).toBe(expected);
  });

  it.each([
    'https://evil.example/de/account',
    '//evil.example',
    '/\\evil.example',
    '/de//evil.example',
    '/fr/account',
    '/de/../admin',
    'javascript:alert(1)',
    '/de/account?x=1#y',
    '',
    '   ',
  ])('rechaza %j', (input) => {
    expect(safeNextPath(input, '/de/login')).toBe('/de/login');
  });

  it('null y undefined dan la ruta por defecto', () => {
    expect(safeNextPath(null, '/de/login')).toBe('/de/login');
    expect(safeNextPath(undefined, '/de/login')).toBe('/de/login');
  });
});

describe('esquemas Zod de las acciones (constitución 4)', () => {
  it('login: exige un email válido y una contraseña no vacía', () => {
    expect(loginSchema.safeParse({ email: 'a@b.ch', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'no', password: 'x' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.ch', password: '' }).success).toBe(false);
  });

  it('signup: contraseña de al menos 10 caracteres y nombre acotado', () => {
    expect(signupSchema.safeParse({ email: 'a@b.ch', password: '1234567890', name: 'Ana', locale: 'de' }).success).toBe(true);
    expect(signupSchema.safeParse({ email: 'a@b.ch', password: '123456789', name: 'Ana', locale: 'de' }).success).toBe(false);
    expect(signupSchema.safeParse({ email: 'a@b.ch', password: '1234567890', name: 'x'.repeat(121), locale: 'de' }).success).toBe(false);
    expect(signupSchema.safeParse({ email: 'a@b.ch', password: '1234567890', name: 'Ana', locale: 'fr' }).success).toBe(false);
  });

  it('el email se normaliza a minúsculas sin espacios', () => {
    const parsed = loginSchema.parse({ email: '  Ana@Test.CH ', password: 'x' });
    expect(parsed.email).toBe('ana@test.ch');
  });

  it('reset: contraseña de al menos 10 caracteres', () => {
    expect(resetPasswordSchema.safeParse({ password: '1234567890' }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ password: 'corta' }).success).toBe(false);
  });

  it('alta de empresa: slug en minúsculas con guiones y nombre de 1 a 120', () => {
    const ok = { token: 'abc', slug: 'salon-nuevo', name: 'Salón' };
    expect(acceptCompanySchema.safeParse(ok).success).toBe(true);
    expect(acceptCompanySchema.safeParse({ ...ok, slug: 'Salon' }).success).toBe(false);
    expect(acceptCompanySchema.safeParse({ ...ok, slug: 'ab' }).success).toBe(false);
    expect(acceptCompanySchema.safeParse({ ...ok, slug: 'a'.repeat(41) }).success).toBe(false);
    expect(acceptCompanySchema.safeParse({ ...ok, name: '   ' }).success).toBe(false);
    expect(acceptCompanySchema.safeParse({ ...ok, token: '' }).success).toBe(false);
  });

  it('invitar y aceptar personal', () => {
    expect(inviteStaffSchema.safeParse({ email: 'x@y.ch' }).success).toBe(true);
    expect(inviteStaffSchema.safeParse({ email: 'x' }).success).toBe(false);
    expect(acceptStaffSchema.safeParse({ token: 'abc', displayName: 'Ana' }).success).toBe(true);
    expect(acceptStaffSchema.safeParse({ token: 'abc', displayName: 'x'.repeat(81) }).success).toBe(false);
  });

  it('un campo desconocido se ignora y no llega a los datos', () => {
    const parsed = loginSchema.parse({ email: 'a@b.ch', password: 'x', role: 'owner' });
    expect(parsed).not.toHaveProperty('role');
  });
});

describe('guarda del servidor de correo (constitución 9)', () => {
  it.each(['127.0.0.1', 'localhost', '::1', '[::1]'])('%s es local', (host) => {
    expect(isLocalHost(host)).toBe(true);
  });

  it.each(['smtp.ejemplo.com', '10.0.0.5', '192.168.1.2', 'localhost.evil.com', ''])('%s no es local', (host) => {
    expect(isLocalHost(host)).toBe(false);
  });

  it('un servidor no local se rechaza si el envío real no está habilitado', () => {
    expect(() => assertEmailHostAllowed('smtp.ejemplo.com', false)).toThrow();
    expect(() => assertEmailHostAllowed('smtp.ejemplo.com', true)).not.toThrow();
    expect(() => assertEmailHostAllowed('127.0.0.1', false)).not.toThrow();
  });
});
