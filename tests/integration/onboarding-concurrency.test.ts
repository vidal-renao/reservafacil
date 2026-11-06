import { createHash, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Aceptaciones simultáneas de una misma invitación (REQ-001, REQ-002): exactamente un ganador. Se ejecutan como
// service_role en conexiones distintas sobre la base LOCAL, y los datos se borran al terminar.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) {
  throw new Error('Estas pruebas solo se ejecutan contra la base local');
}

const sql = postgres(dbUrl, { max: 20, connect_timeout: 10 });
const run = randomUUID().slice(0, 8);
const users = Array.from({ length: 10 }, () => randomUUID());
const tokenHash = (token: string): Buffer => createHash('sha256').update(token, 'utf8').digest();

interface Result {
  ok: boolean;
  code: string | null;
}

async function asServiceRole<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`set local role service_role`;
    return fn(tx);
  });
}

async function acceptCompany(token: string, user: string, slug: string): Promise<Result> {
  return asServiceRole(async (tx) => {
    const rows = await tx<{ r: Result }[]>`select public.accept_company_invitation(${token}, ${user}::uuid, ${slug}, 'Concurrente') as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });
}

async function acceptStaff(token: string, user: string): Promise<Result> {
  return asServiceRole(async (tx) => {
    const rows = await tx<{ r: Result }[]>`select public.accept_staff_invitation(${token}, ${user}::uuid, 'Empleado') as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });
}

beforeAll(async () => {
  for (const [i, id] of users.entries()) {
    await sql`insert into auth.users (id, email, email_confirmed_at) values (${id}, ${`conc-${run}-${String(i)}@test.local`}, now())`;
  }
});

afterAll(async () => {
  await sql`delete from public.companies where slug like ${'conc-' + run + '%'}`;
  await sql`delete from private.company_invitations where token_hash = any(${[tokenHash('inv-' + run + '-a'), tokenHash('inv-' + run + '-b')]})`;
  await sql`delete from auth.users where id = any(${users}::uuid[])`;
  await sql.end({ timeout: 5 });
});

describe('aceptación simultánea de invitaciones', () => {
  it('REQ-001: 10 cuentas aceptan a la vez la misma invitación de empresa: gana exactamente una', async () => {
    await sql`insert into private.company_invitations (token_hash, expires_at) values (${tokenHash('inv-' + run + '-a')}, now() + interval '7 days')`;

    const results = await Promise.all(users.map((user, i) => acceptCompany('inv-' + run + '-a', user, `conc-${run}-${String(i)}`)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.code === 'invalid_invitation')).toHaveLength(9);
    const created = await sql<{ n: number }[]>`select count(*)::int as n from public.companies where slug like ${'conc-' + run + '-%'}`;
    expect(created[0]?.n).toBe(1);
  });

  it('REQ-001: el mismo slug pedido a la vez por dos invitaciones distintas: solo una empresa, la otra pide otro slug', async () => {
    await sql`insert into private.company_invitations (token_hash, expires_at) values (${tokenHash('inv-' + run + '-b')}, now() + interval '7 days')`;
    const slug = `conc-${run}-igual`;
    // Dos invitaciones distintas con el mismo slug: la segunda es de otra empresa.
    await sql`insert into private.company_invitations (token_hash, expires_at) values (${tokenHash('inv-' + run + '-b2')}, now() + interval '7 days')`;

    const [first, second] = await Promise.all([
      acceptCompany('inv-' + run + '-b', users[0] ?? '', slug),
      acceptCompany('inv-' + run + '-b2', users[1] ?? '', slug),
    ]);

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
    const loser = first.ok ? second : first;
    expect(loser.code).toBe('slug_taken');
    // La invitación que perdió sigue disponible para otro slug.
    const still = await sql<{ n: number }[]>`
      select count(*)::int as n from private.company_invitations
      where token_hash = any(${[tokenHash('inv-' + run + '-b'), tokenHash('inv-' + run + '-b2')]}) and used_at is null`;
    expect(still[0]?.n).toBe(1);
    await sql`delete from private.company_invitations where token_hash = ${tokenHash('inv-' + run + '-b2')}`;
  });

  it('REQ-002: 10 aceptaciones simultáneas de la misma invitación de empleado con la misma cuenta crean una sola membresía', async () => {
    const owner = users[2] ?? '';
    const invited = users[3] ?? '';
    await sql`insert into public.companies (id, slug, name) values (${run + '-0000-4000-8000-000000000001'}::uuid, ${'conc-' + run + '-staff'}, 'Staff')`;
    const company = run + '-0000-4000-8000-000000000001';
    await sql`insert into public.memberships (company_id, user_id, role) values (${company}::uuid, ${owner}::uuid, 'owner')`;
    const email = (await sql<{ email: string }[]>`select email::text as email from auth.users where id = ${invited}::uuid`)[0]?.email ?? '';
    await sql`insert into public.staff_invitations (company_id, email, token_hash, expires_at)
              values (${company}::uuid, ${email}, ${tokenHash('inv-' + run + '-staff')}, now() + interval '7 days')`;

    const results = await Promise.all(Array.from({ length: 10 }, () => acceptStaff('inv-' + run + '-staff', invited)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.code === 'invalid_invitation')).toHaveLength(9);
    const members = await sql<{ n: number }[]>`select count(*)::int as n from public.memberships where company_id = ${company}::uuid and user_id = ${invited}::uuid`;
    const employees = await sql<{ n: number }[]>`select count(*)::int as n from public.employees where company_id = ${company}::uuid and user_id = ${invited}::uuid`;
    expect(members[0]?.n).toBe(1);
    expect(employees[0]?.n).toBe(1);
  });
});
