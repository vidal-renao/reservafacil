import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Concurrencia real (REQ-012, REQ-028, REQ-033): peticiones simultáneas desde conexiones distintas, ejecutadas como
// service_role (la vía que usará el servidor). Los datos se confirman en la base LOCAL y se borran al terminar.
// Solo queda su rastro en audit_log, que es de solo inserción por diseño.
// Los escenarios se repiten en varias rondas porque las carreras raras (por ejemplo un deadlock de la restricción
// EXCLUDE) no aparecen en todas las ejecuciones.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) {
  throw new Error('Estas pruebas solo se ejecutan contra la base local');
}

const ROUNDS = 6;
const sql = postgres(dbUrl, { max: 25, connect_timeout: 10 });

const run = randomUUID();
const company = randomUUID();
const service = randomUUID();
const accountUser = randomUUID();
const employees = [randomUUID(), randomUUID(), randomUUID()];

interface BookingResult {
  ok: boolean;
  code: string | null;
  booking_id: string | null;
  employee_id: string | null;
  token: string | null;
  changed: boolean;
}

// 12:00 UTC, 3 días después de hoy y a un múltiplo de 15 minutos: lejos de cualquier cambio de hora.
function slot(minutesFromNoon: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 3);
  return new Date(d.getTime() + minutesFromNoon * 60_000).toISOString();
}

let counter = 0;
function unique(): string {
  counter += 1;
  return `${run}-${counter}`;
}

async function asServiceRole<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`set local role service_role`;
    return fn(tx);
  });
}

async function book(params: {
  employee: string | null;
  start: string;
  ip?: string;
  email?: string;
  user?: string;
}): Promise<BookingResult> {
  const email = params.email ?? `${unique()}@test.local`;
  const ip = params.ip ?? `ip-${unique()}`;
  const user = params.user ?? null;
  return asServiceRole(async (tx) => {
    const rows = await tx<{ r: BookingResult }[]>`
      select public.book_public(
        ${company}::uuid, ${service}::uuid, ${params.employee}::uuid, ${params.start}::timestamptz,
        'Cliente', ${email}, null, 'de', false, ${user}::uuid, ${ip}) as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });
}

async function rescheduleByToken(token: string, start: string): Promise<BookingResult> {
  return asServiceRole(async (tx) => {
    const rows = await tx<{ r: BookingResult }[]>`
      select public.reschedule_as_customer(${start}::timestamptz, ${token}, null, null, null) as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });
}

async function rescheduleById(user: string, bookingId: string, start: string): Promise<BookingResult> {
  return asServiceRole(async (tx) => {
    const rows = await tx<{ r: BookingResult }[]>`
      select public.reschedule_as_customer(${start}::timestamptz, null, ${user}::uuid, ${bookingId}::uuid, null) as r`;
    const row = rows[0];
    if (!row) throw new Error('sin respuesta');
    return row.r;
  });
}

const count = (results: BookingResult[], code: string | null) => results.filter((r) => r.code === code).length;
function codes(results: BookingResult[]): string {
  const tally: Record<string, number> = {};
  for (const r of results) {
    const key = r.code ?? 'ok';
    tally[key] = (tally[key] ?? 0) + 1;
  }
  return JSON.stringify(tally);
}

beforeAll(async () => {
  await sql`insert into auth.users (id, email) values (${accountUser}, ${'conc-' + run.slice(0, 8) + '@test.local'})`;
  await sql`insert into public.companies (id, slug, name) values (${company}, ${'conc-' + run.slice(0, 8)}, 'Concurrencia')`;
  await sql`insert into public.services (id, company_id, name, duration_min) values (${service}, ${company}, 'Corte', 30)`;
  for (const [i, id] of employees.entries()) {
    await sql`insert into public.employees (id, company_id, display_name, sort_order) values (${id}, ${company}, ${'E' + String(i)}, ${i})`;
    await sql`insert into public.employee_services (company_id, employee_id, service_id) values (${company}, ${id}, ${service})`;
    for (let d = 1; d <= 7; d += 1) {
      await sql`insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (${company}, ${id}, ${d}, 0, 1440)`;
    }
  }
});

afterAll(async () => {
  await sql`delete from private.rate_limit_hits where scope = 'ip' and key_hash in (
    select sha256(convert_to(ip, 'UTF8')) from (
      select 'ip-' || ${run} || '-' || n::text as ip from generate_series(1, 2000) n
      union all select 'ip-fija-' || ${run} || '-' || r::text from generate_series(0, 20) r) t)`;
  await sql`delete from public.companies where id = ${company}`;
  await sql`delete from auth.users where id = ${accountUser}`;
  await sql.end({ timeout: 5 });
});

describe('concurrencia de reservas', () => {
  it('REQ-012: 20 peticiones simultáneas al mismo empleado y hueco crean exactamente una reserva (varias rondas)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const start = slot(round * 60);
      const results = await Promise.all(Array.from({ length: 20 }, () => book({ employee: employees[0] ?? null, start })));

      expect(results.filter((r) => r.ok), `ronda ${String(round)}`).toHaveLength(1);
      expect(count(results, 'slot_taken'), `ronda ${String(round)}`).toBe(19);
      const rows = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings
        where employee_id = ${employees[0] ?? ''} and lower(period) = ${start}::timestamptz and status = 'confirmed'`;
      expect(rows[0]?.n).toBe(1);
    }
  });

  it('REQ-012: con «cualquier empleado» se crean tantas reservas como empleados libres, cada una con uno distinto (varias rondas)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const start = slot(540 + round * 60);
      const results = await Promise.all(Array.from({ length: 20 }, () => book({ employee: null, start })));

      const ok = results.filter((r) => r.ok);
      expect(ok, `ronda ${String(round)}`).toHaveLength(employees.length);
      expect(new Set(ok.map((r) => r.employee_id)).size).toBe(employees.length);
      expect(count(results, 'slot_taken')).toBe(20 - employees.length);
      const rows = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings where company_id = ${company} and lower(period) = ${start}::timestamptz and status = 'confirmed'`;
      expect(rows[0]?.n).toBe(employees.length);
    }
  });

  it('REQ-028: 25 peticiones simultáneas desde la misma IP crean como mucho 10 reservas (varias rondas)', async () => {
    for (let round = 0; round < 3; round += 1) {
      const ip = `ip-fija-${run}-${String(round)}`;
      const results = await Promise.all(
        Array.from({ length: 25 }, (_, i) => book({ employee: null, start: slot(1005 + round * 60 + i * 1440), ip })),
      );

      expect(results.filter((r) => r.ok), `ronda ${String(round)}: ${codes(results)}`).toHaveLength(10);
      expect(count(results, 'rate_limited')).toBe(15);
    }
  });

  it('REQ-028: 10 peticiones simultáneas del mismo email (IP distintas) crean como mucho 3 reservas activas', async () => {
    const email = `${unique()}@limite.local`;
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => book({ employee: null, start: slot(5010 + i * 30), email })),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(count(results, 'too_many_active')).toBe(7);
  });

  it('REQ-033: 20 modificaciones simultáneas de la MISMA reserva (por id) crean exactamente una reserva nueva', async () => {
    for (let round = 0; round < 3; round += 1) {
      const original = await book({ employee: employees[1] ?? null, start: slot(6000 + round * 600), user: accountUser, email: `${unique()}@cuenta.local` });
      expect(original.ok, `ronda ${String(round)}`).toBe(true);
      const id = original.booking_id;
      if (!id) throw new Error('la reserva original no se creó');

      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => rescheduleById(accountUser, id, slot(6030 + round * 600 + i * 15))),
      );

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(count(results, 'not_modifiable')).toBe(19);
      const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where rescheduled_from_id = ${id}`;
      expect(rows[0]?.n).toBe(1);
      const old = await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`;
      expect(old[0]?.status).toBe('rescheduled');
    }
  });

  it('REQ-033: con el mismo enlace, las modificaciones simultáneas forman una cadena y solo queda una reserva confirmada', async () => {
    const original = await book({ employee: employees[2] ?? null, start: slot(9000) });
    const token = original.token;
    if (!token || !original.booking_id) throw new Error('la reserva original no se creó');
    const customer = await sql<{ customer_id: string }[]>`select customer_id from public.bookings where id = ${original.booking_id}`;
    const customerId = customer[0]?.customer_id ?? '';

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => rescheduleByToken(token, slot(9060 + i * 30))),
    );

    // Cada petición que llega tras el commit de otra modifica la reserva que el enlace señala ya: es una cadena válida.
    const ok = results.filter((r) => r.ok).length;
    expect(ok).toBeGreaterThanOrEqual(1);
    for (const r of results) expect(['slot_taken', 'not_modifiable', null]).toContain(r.code);
    const rows = await sql<{ status: string; n: number }[]>`
      select status, count(*)::int as n from public.bookings where customer_id = ${customerId} group by status`;
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    expect(byStatus.confirmed).toBe(1);
    expect(byStatus.rescheduled).toBe(ok);
  });

  it('REQ-033: modificar a un hueco que otro reserva a la vez deja un único ganador y la antigua intacta si pierde (varias rondas)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const original = await book({ employee: employees[2] ?? null, start: slot(12000 + round * 120) });
      const token = original.token;
      if (!token || !original.booking_id) throw new Error('la reserva original no se creó');
      const target = slot(12060 + round * 120);

      const [moved, taker] = await Promise.all([
        rescheduleByToken(token, target),
        book({ employee: employees[2] ?? null, start: target }),
      ]);

      expect([moved.ok, taker.ok].filter(Boolean), `ronda ${String(round)}`).toHaveLength(1);
      const confirmedAtTarget = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings
        where employee_id = ${employees[2] ?? ''} and lower(period) = ${target}::timestamptz and status = 'confirmed'`;
      expect(confirmedAtTarget[0]?.n).toBe(1);
      if (!moved.ok) {
        expect(moved.code).toBe('slot_taken');
        const old = await sql<{ status: string }[]>`select status from public.bookings where id = ${original.booking_id}`;
        expect(old[0]?.status).toBe('confirmed');
      }
    }
  });

  it('REQ-033: dos modificaciones cruzadas (intercambio de huecos entre empleados) no dejan errores crudos ni reservas duplicadas (varias rondas)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const t1 = slot(28800 + round * 180);
      const t2 = slot(28860 + round * 180);
      const b1 = await book({ employee: employees[0] ?? null, start: t1 });
      const b2 = await book({ employee: employees[1] ?? null, start: t2 });
      if (!b1.token || !b2.token || !b1.booking_id || !b2.booking_id) throw new Error('las reservas de partida no se crearon: ' + JSON.stringify([b1.code, b2.code]));
      const customers = await sql<{ customer_id: string }[]>`select customer_id from public.bookings where id in (${b1.booking_id}, ${b2.booking_id})`;

      // B1 pasa al hueco de B2 con el empleado de B2, y B2 al de B1 con el empleado de B1.
      const [r1, r2] = await Promise.all([
        asServiceRole(async (tx) => {
          const rows = await tx<{ r: BookingResult }[]>`select public.reschedule_as_customer(${t2}::timestamptz, ${b1.token ?? ''}, null, null, ${employees[1] ?? ''}::uuid) as r`;
          return rows[0]?.r;
        }),
        asServiceRole(async (tx) => {
          const rows = await tx<{ r: BookingResult }[]>`select public.reschedule_as_customer(${t1}::timestamptz, ${b2.token ?? ''}, null, null, ${employees[0] ?? ''}::uuid) as r`;
          return rows[0]?.r;
        }),
      ]);

      // En serie, el primero choca con la reserva que el otro aún no ha movido: ninguno puede ganar.
      expect([r1?.code, r2?.code], `ronda ${String(round)}`).toEqual(['slot_taken', 'slot_taken']);
      const confirmed = await sql<{ n: number }[]>`
        select count(*)::int as n from public.bookings where customer_id in ${sql(customers.map((c) => c.customer_id))} and status = 'confirmed'`;
      expect(confirmed[0]?.n).toBe(2);
    }
  });

  it('REQ-014/033: cancelar y modificar a la vez con el mismo enlace dejan como mucho una reserva confirmada y ningún error crudo (varias rondas)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const original = await book({ employee: employees[2] ?? null, start: slot(30240 + round * 180) });
      const token = original.token;
      if (!token || !original.booking_id) throw new Error('la reserva original no se creó');
      const customer = await sql<{ customer_id: string }[]>`select customer_id from public.bookings where id = ${original.booking_id}`;
      const customerId = customer[0]?.customer_id ?? '';

      const [cancelled, moved] = await Promise.all([
        asServiceRole(async (tx) => {
          const rows = await tx<{ r: BookingResult }[]>`select public.cancel_as_customer(${token}, null, null) as r`;
          return rows[0]?.r;
        }),
        rescheduleByToken(token, slot(30300 + round * 180)),
      ]);

      expect(['not_modifiable', 'not_found', null]).toContain(cancelled?.code);
      expect(['not_modifiable', null]).toContain(moved.code);
      const rows = await sql<{ status: string; n: number }[]>`
        select status, count(*)::int as n from public.bookings where customer_id = ${customerId} group by status`;
      const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.n]));
      expect(byStatus.confirmed ?? 0, `ronda ${String(round)}: ${JSON.stringify(byStatus)}`).toBeLessThanOrEqual(1);
    }
  });
});
