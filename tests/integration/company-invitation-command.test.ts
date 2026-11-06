import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// REQ-001: el «comando de servidor» con el que Vidal genera una invitación de alta de peluquería (scripts/create-company-invitation.mjs).
// Se ejecuta de verdad contra la base LOCAL; las invitaciones y datos de prueba se borran al terminar.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
const sql = postgres(dbUrl, { max: 2 });
const hash = (token: string): Buffer => createHash('sha256').update(token, 'utf8').digest();
const createdHashes: Buffer[] = [];
const user = randomUUID();
const slug = `cmd-${randomUUID().slice(0, 8)}`;

function run(args: string[], env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync('node', ['scripts/create-company-invitation.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

beforeAll(async () => {
  await sql`insert into auth.users (id, email, email_confirmed_at) values (${user}, ${`cmd-${slug}@test.local`}, now())`;
});

afterAll(async () => {
  await sql`delete from public.companies where slug = ${slug}`;
  await sql`delete from private.company_invitations where token_hash = any(${createdHashes})`;
  await sql`delete from auth.users where id = ${user}::uuid`;
  await sql.end({ timeout: 5 });
});

describe('comando de alta de invitaciones de empresa (REQ-001)', () => {
  it('genera un token de 256 bits, guarda solo su hash y caduca a los 7 días', async () => {
    const out = run(['--json']);
    expect(out.status, out.stderr).toBe(0);
    const parsed = JSON.parse(out.stdout) as { token: string; expires_at: string; url: string };
    createdHashes.push(hash(parsed.token));

    expect(parsed.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(parsed.url).toBe(`${process.env.APP_URL ?? 'http://localhost:3000'}/de/onboarding/${parsed.token}`);
    const rows = await sql<{ days: number; used_at: string | null }[]>`
      select extract(epoch from (expires_at - now())) / 86400 as days, used_at
      from private.company_invitations where token_hash = ${hash(parsed.token)}`;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.days)).toBeGreaterThan(6.99);
    expect(Number(rows[0]?.days)).toBeLessThan(7.01);
    expect(rows[0]?.used_at).toBeNull();
    // El token en claro no está en la base de datos.
    const plain = await sql`select 1 from private.company_invitations where encode(token_hash, 'hex') = ${parsed.token}`;
    expect(plain).toHaveLength(0);
  });

  it('la invitación generada sirve para dar de alta una empresa, una sola vez', async () => {
    const parsed = JSON.parse(run(['--json']).stdout) as { token: string };
    createdHashes.push(hash(parsed.token));

    const first = await sql<{ r: { ok: boolean } }[]>`select public.accept_company_invitation(${parsed.token}, ${user}::uuid, ${slug}, 'Comando') as r`;
    expect(first[0]?.r.ok).toBe(true);
    const again = await sql<{ r: { ok: boolean; code: string } }[]>`select public.accept_company_invitation(${parsed.token}, ${user}::uuid, ${slug + '-2'}, 'Otra') as r`;
    expect(again[0]?.r.code).toBe('invalid_invitation');
  });

  it('cada ejecución genera un token distinto', () => {
    const a = JSON.parse(run(['--json']).stdout) as { token: string };
    const b = JSON.parse(run(['--json']).stdout) as { token: string };
    createdHashes.push(hash(a.token), hash(b.token));
    expect(a.token).not.toBe(b.token);
  });

  it('--days cambia la caducidad y rechaza valores fuera de rango', () => {
    const ok = run(['--json', '--days', '2']);
    expect(ok.status, ok.stderr).toBe(0);
    createdHashes.push(hash((JSON.parse(ok.stdout) as { token: string }).token));
    for (const bad of ['0', '31', 'abc', '-1']) {
      const out = run(['--json', '--days', bad]);
      expect(out.status, `--days ${bad}`).toBe(1);
      expect(out.stdout).toBe('');
    }
  });

  it('se niega a ejecutarse contra una base de datos que no es local, sin conectarse', () => {
    const out = run(['--json'], { SUPABASE_DB_URL: 'postgresql://postgres:secreto@db.ejemplo.supabase.co:5432/postgres' });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('no es local');
    expect(out.stdout).toBe('');
    expect(out.stderr).not.toContain('secreto');
  });

  it('el comando es ejecutable con node sin dependencias de la aplicación', () => {
    expect(() => execFileSync('node', ['--check', 'scripts/create-company-invitation.mjs'])).not.toThrow();
  });
});
