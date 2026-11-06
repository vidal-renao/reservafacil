import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';

// Estas pruebas FALLAN si Supabase local no responde. Nunca se omiten (un skip sería evidencia falsa).
const dbUrl = process.env.SUPABASE_DB_URL;
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

describe('Supabase local', () => {
  it('tiene configuradas las variables locales', () => {
    expect(dbUrl, 'SUPABASE_DB_URL').toBeTruthy();
    expect(apiUrl, 'NEXT_PUBLIC_SUPABASE_URL').toBeTruthy();
  });

  it('solo apunta a la máquina local', () => {
    for (const value of [dbUrl, apiUrl]) {
      const host = new URL(value ?? 'invalid://').hostname;
      expect(['127.0.0.1', 'localhost', '[::1]', '::1']).toContain(host);
    }
  });

  const sql = postgres(dbUrl ?? 'postgres://invalid', { max: 1, connect_timeout: 5 });
  afterAll(async () => {
    await sql.end({ timeout: 2 });
  });

  it('PostgreSQL 17 responde', async () => {
    const rows = await sql<{ major: number }[]>`select current_setting('server_version_num')::int / 10000 as major`;
    expect(rows[0]?.major).toBe(17);
  });

  it('la extensión btree_gist se puede instalar (la necesita la restricción anti solape)', async () => {
    const rows = await sql<{ name: string }[]>`select name from pg_available_extensions where name = 'btree_gist'`;
    expect(rows).toHaveLength(1);
  });

  it('Auth responde', async () => {
    const response = await fetch(`${apiUrl}/auth/v1/health`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '' },
    });
    expect(response.status).toBe(200);
  });
});
