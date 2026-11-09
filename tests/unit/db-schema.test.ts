import { describe, expect, it } from 'vitest';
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
