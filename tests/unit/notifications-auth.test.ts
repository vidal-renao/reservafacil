import { describe, expect, it } from 'vitest';
import { authorizeJob } from '../../src/lib/notifications/auth';

const secret = 'a'.repeat(32) + 'secreto-de-prueba';
const other = 'b'.repeat(40);

describe('autorización del despachador periódico', () => {
  it('sin ningún secreto válido está desactivado (también con uno demasiado corto)', () => {
    expect(authorizeJob('Bearer x', [])).toBe('disabled');
    expect(authorizeJob('Bearer x', [undefined, undefined])).toBe('disabled');
    expect(authorizeJob('Bearer corto', ['corto'])).toBe('disabled');
    expect(authorizeJob(`Bearer ${'c'.repeat(31)}`, ['c'.repeat(31)])).toBe('disabled');
  });

  it('acepta «Bearer <secreto>» exacto', () => {
    expect(authorizeJob(`Bearer ${secret}`, [secret])).toBe('ok');
    expect(authorizeJob(`Bearer ${'d'.repeat(32)}`, ['d'.repeat(32)])).toBe('ok');
  });

  it('acepta cualquiera de los dos secretos (JOBS_SECRET o CRON_SECRET)', () => {
    expect(authorizeJob(`Bearer ${secret}`, [secret, other])).toBe('ok');
    expect(authorizeJob(`Bearer ${other}`, [secret, other])).toBe('ok');
    expect(authorizeJob(`Bearer ${other}`, [undefined, other])).toBe('ok');
  });

  it.each([null, '', 'Bearer ', 'Bearer', secret, `Basic ${secret}`, `bearer ${secret}`, `Bearer ${secret}x`, `Bearer x${secret}`, `Bearer ${secret.toUpperCase()}`, `Bearer  ${secret}`])('rechaza %j', (header) => {
    expect(authorizeJob(header, [secret])).toBe('unauthorized');
  });

  it('un secreto corto configurado no sirve para entrar aunque se envíe tal cual', () => {
    expect(authorizeJob('Bearer corto', ['corto', secret])).toBe('unauthorized');
  });
});
