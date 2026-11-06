import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Concurrencia real de la reasignación (REQ-030, REQ-012): llamadas simultáneas desde conexiones distintas, como el owner
// (authenticated con su JWT). Los datos se confirman en la base LOCAL y se borran al terminar (audit_log es de solo inserción).

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) {
  throw new Error('Estas pruebas solo se ejecutan contra la base local');
}

const ROUNDS = 4;
const sql = postgres(dbUrl, { max: 25, connect_timeout: 10 });

const company = randomUUID();
const owner = randomUUID();
const customer = randomUUID();
const service = randomUUID();
const ana = randomUUID();
const berta = randomUUID();

interface Result {
  ok: boolean;
  code: string | null;
  booking_id: string | null;
  changed: boolean;
}

async function asOwner<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: owner, role: 'authenticated' })}, true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  });
}

const reassign = (booking: string, employee: string): Promise<Result> =>
  asOwner(async (tx) => {
    const rows = await tx<{ r: Result }[]>`select public.reassign_booking(${booking}::uuid, ${employee}::uuid) as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });

const bookInternal = (employee: string, start: Date): Promise<Result> =>
  asOwner(async (tx) => {
    const rows = await tx<{ r: Result }[]>`
      select public.book_internal(${company}::uuid, ${service}::uuid, ${employee}::uuid, ${start.toISOString()}::timestamptz,
                                  'Cliente interno', null, null, false) as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });

/** Lunes lejano (dentro del horizonte) a las 10:00 de Zúrich, más `minutes`. Nunca cae en un cambio de hora (son domingos). */
async function mondaySlot(weeksAhead: number, minutes: number): Promise<Date> {
  const rows = await sql<{ t: Date }[]>`
    select (((date_trunc('week', now() at time zone 'Europe/Zurich') + make_interval(weeks => ${weeksAhead}))::date + time '10:00')
            at time zone 'Europe/Zurich') + make_interval(mins => ${minutes}) as t`;
  const row = rows[0];
  if (!row) throw new Error('sin fecha');
  return row.t;
}

async function createBooking(employee: string, start: Date): Promise<string> {
  const id = randomUUID();
  await sql`insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source)
            values (${id}, ${company}, ${customer}, ${employee}, ${service}, tstzrange(${start.toISOString()}::timestamptz, ${new Date(start.getTime() + 30 * 60_000).toISOString()}::timestamptz), 'internal')`;
  return id;
}

beforeAll(async () => {
  await sql`insert into auth.users (id, email, email_confirmed_at) values (${owner}, ${`${owner}@test.local`}, now())`;
  await sql`insert into public.companies (id, slug, name) values (${company}, ${`rc-${company.slice(0, 8)}`}, 'Reasignación')`;
  await sql`insert into public.memberships (company_id, user_id, role) values (${company}, ${owner}, 'owner')`;
  await sql`insert into public.employees (id, company_id, user_id, display_name, sort_order) values
            (${ana}, ${company}, ${owner}, 'Ana', 1), (${berta}, ${company}, null, 'Berta', 2)`;
  await sql`insert into public.services (id, company_id, name, duration_min) values (${service}, ${company}, 'Corte', 30)`;
  await sql`insert into public.employee_services (company_id, employee_id, service_id) values
            (${company}, ${ana}, ${service}), (${company}, ${berta}, ${service})`;
  await sql`insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values
            (${company}, ${ana}, 1, 540, 720), (${company}, ${berta}, 1, 540, 720)`;
  await sql`insert into public.customers (id, company_id, name) values (${customer}, ${company}, 'Cliente')`;
});

afterAll(async () => {
  await sql`delete from public.companies where id = ${company}`;
  await sql`delete from auth.users where id = ${owner}`;
  await sql.end();
});

describe('reasignación simultánea (REQ-030)', () => {
  it('diez reasignaciones de la misma reserva: exactamente una cambia y el resto ve que ya no se puede', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const start = await mondaySlot(2 + round, 0);
      const booking = await createBooking(ana, start);
      const results = await Promise.all(Array.from({ length: 10 }, () => reassign(booking, berta)));
      expect(results.filter((r) => r.ok && r.changed)).toHaveLength(1);
      expect(results.filter((r) => !r.ok).every((r) => r.code === 'not_modifiable')).toBe(true);
      const rows = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings where employee_id = ${berta} and status = 'confirmed' and lower(period) = ${start.toISOString()}::timestamptz`;
      expect(rows[0]?.n).toBe(1);
    }
  });

  it('reasignar contra una reserva interna al mismo hueco: gana exactamente una y nunca hay solape', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const start = await mondaySlot(3 + round, 60);
      const booking = await createBooking(ana, start);
      const [moved, booked] = await Promise.all([reassign(booking, berta), bookInternal(berta, start)]);
      expect([moved.ok, booked.ok].filter(Boolean), JSON.stringify({ moved, booked })).toHaveLength(1);
      if (!moved.ok) expect(moved.code).toBe('slot_taken');
      if (!booked.ok) expect(booked.code).toBe('slot_taken');
      const rows = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings where employee_id = ${berta} and status = 'confirmed' and lower(period) = ${start.toISOString()}::timestamptz`;
      expect(rows[0]?.n).toBe(1);
      // Si perdió la reasignación, la reserva sigue siendo de Ana y confirmada.
      if (!moved.ok) {
        const kept = await sql<{ status: string; employee_id: string }[]>`select status, employee_id from public.bookings where id = ${booking}`;
        expect(kept[0]).toEqual({ status: 'confirmed', employee_id: ana });
      }
    }
  });

  it('intercambio simultáneo A→B y B→A de la misma hora: nunca un error, nunca solapes', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const start = await mondaySlot(3 + round, 90);
      const a = await createBooking(ana, start);
      const b = await createBooking(berta, start);
      const results = await Promise.all([reassign(a, berta), reassign(b, ana)]);
      // Cada reserva sigue ocupando la hora del otro mientras no se mueve: ninguna debería poder cambiar, y si el motor
      // detecta un bloqueo mutuo se devuelve slot_taken, no una excepción (Promise.all no se rechaza).
      for (const result of results) expect(['slot_taken', true].includes(result.ok ? true : (result.code ?? ''))).toBe(true);
      for (const employee of [ana, berta]) {
        const rows = await sql<{ n: number }[]>`
          select count(*)::int as n from public.bookings where employee_id = ${employee} and status = 'confirmed' and lower(period) = ${start.toISOString()}::timestamptz`;
        expect(rows[0]?.n).toBe(1);
      }
    }
  });
});
