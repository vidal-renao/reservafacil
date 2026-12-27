import { afterEach, describe, expect, it, vi } from 'vitest';
import { dbSchema } from '../../src/lib/supabase/schema';

// Producción comparte proyecto de Supabase con otras aplicaciones: ReservaFácil vive en su propio esquema (SUPABASE_DB_SCHEMA) y el
// cliente lo usa en todas las llamadas. En local es `public`.
describe('dbSchema', () => {
  it('por defecto public (desarrollo y pruebas locales)', () => {
    expect(dbSchema({})).toBe('public');
    expect(dbSchema({ SUPABASE_DB_SCHEMA: '' })).toBe('public');
  });

  it('usa el esquema configurado', () => {
    expect(dbSchema({ SUPABASE_DB_SCHEMA: 'reservafacil' })).toBe('reservafacil');
    expect(dbSchema({ SUPABASE_DB_SCHEMA: 'reservafacil_2' })).toBe('reservafacil_2');
  });

  it('rechaza nombres que no sean un identificador simple (nada de comillas, puntos, espacios ni mayúsculas)', () => {
    for (const bad of ['Reservafacil', 'reserva facil', 'a.b', 'a;drop', '"x"', '1abc', 'x'.repeat(64), 'pg_catalog', 'auth', 'storage']) {
      expect(() => dbSchema({ SUPABASE_DB_SCHEMA: bad }), bad).toThrow();
    }
  });
});

describe('dbSchema en producción', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('sin SUPABASE_DB_SCHEMA lanza un error claro', () => {
    expect(() => dbSchema({ NODE_ENV: 'production' })).toThrow(/obligatorio en producción/);
    expect(() => dbSchema({ NODE_ENV: 'production', SUPABASE_DB_SCHEMA: '' })).toThrow(/obligatorio en producción/);
  });

  it('con un esquema válido funciona', () => {
    expect(dbSchema({ NODE_ENV: 'production', SUPABASE_DB_SCHEMA: 'reservafacil' })).toBe('reservafacil');
  });

  it('en desarrollo y test sin variable vuelve a public', () => {
    expect(dbSchema({ NODE_ENV: 'development' })).toBe('public');
    expect(dbSchema({ NODE_ENV: 'test' })).toBe('public');
  });

  it('con process.env por defecto respeta NODE_ENV', () => {
    vi.stubEnv('SUPABASE_DB_SCHEMA', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => dbSchema()).toThrow(/obligatorio en producción/);
    vi.stubEnv('NODE_ENV', 'test');
    expect(dbSchema()).toBe('public');
  });
});
