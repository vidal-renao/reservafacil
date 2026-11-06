import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Vigila que la disponibilidad no se degrade (riesgo R-6). Se mide como lo vería un visitante: con el rol anon y su
// statement_timeout real de 3 s. Dos escenarios sobre la misma base:
//  · típico: 5 empleados y 2 tramos al día (referencia en docs/qa/evidence/T-04-rendimiento.txt)
//  · peor realista (revisión T-04): 10 empleados, 4 tramos al día, servicios de 15 minutos, unas 9 000 reservas
//    confirmadas y 1 000 ausencias en 62 días.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) {
  throw new Error('Estas pruebas solo se ejecutan contra la base local');
}

const sql = postgres(dbUrl, { max: 2, connect_timeout: 10 });
const run = randomUUID();
const company = randomUUID();
const customer = randomUUID();
const service = randomUUID();
const slug = 'perf-' + run.slice(0, 8);
const employees = Array.from({ length: 10 }, () => randomUUID());
// El límite real de anon es 3 s (statement_timeout), pero medido sin la parada anticipada de available_days el caso peor
// tarda ~2,3 s: un umbral de 3 s no protegería la optimización. Con ella tarda ~35 ms, así que 1 s deja un margen de
// unas 30 veces frente al ruido de la máquina. AVAILABILITY_MAX_MS permite forzar otro límite para ver los tiempos reales.
const TIMEOUT_MS = Number(process.env.AVAILABILITY_MAX_MS ?? 1000);

async function asAnon<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<{ result: T; ms: number }> {
  let ms = 0;
  const result = await sql.begin(async (tx) => {
    await tx`set local role anon`;
    await tx`set local statement_timeout = '3s'`;
    const started = performance.now();
    const value = await fn(tx);
    ms = performance.now() - started;
    return value;
  });
  return { result: result as T, ms };
}

beforeAll(async () => {
  await sql`insert into public.companies (id, slug, name) values (${company}, ${slug}, 'Rendimiento')`;
  await sql`insert into public.services (id, company_id, name, duration_min) values (${service}, ${company}, 'Corte rápido', 15)`;
  await sql`insert into public.customers (id, company_id, name) values (${customer}, ${company}, 'Cliente')`;
  for (const [i, id] of employees.entries()) {
    await sql`insert into public.employees (id, company_id, display_name, sort_order) values (${id}, ${company}, ${'E' + String(i)}, ${i})`;
    await sql`insert into public.employee_services (company_id, employee_id, service_id) values (${company}, ${id}, ${service})`;
  }
  // 4 tramos al día todos los días: 08:00-10:30, 11:00-13:00, 14:00-16:30 y 17:00-19:30
  await sql`
    insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
    select ${company}, e, d, t.a, t.b
    from unnest(${employees}::uuid[]) e, generate_series(1, 7) d,
         (values (480, 630), (660, 780), (840, 990), (1020, 1170)) t (a, b)`;
  // Reservas de 15 minutos con probabilidad 0,4 en cada inicio posible de los 62 días (sin solapes: son del mismo tamaño)
  await sql`
    insert into public.bookings (company_id, customer_id, employee_id, service_id, period)
    select ${company}, ${customer}, e, ${service}, tstzrange(x.t, x.t + interval '15 minutes')
    from unnest(${employees}::uuid[]) e,
         generate_series(1, 62) d,
         (values (480, 630), (660, 780), (840, 990), (1020, 1170)) tr (a, b),
         lateral generate_series(tr.a, tr.b - 15, 15) m,
         lateral (select (((now() at time zone 'Europe/Zurich')::date + d)::timestamp + m * interval '1 minute') at time zone 'Europe/Zurich' as t) x
    where random() < 0.4`;
  await sql`
    insert into public.absences (company_id, employee_id, period)
    select ${company}, e, tstzrange(x.t, x.t + interval '1 hour')
    from unnest(${employees}::uuid[]) e, generate_series(1, 100) n,
         lateral (select (((now() at time zone 'Europe/Zurich')::date + 1 + floor(random() * 60)::int)::timestamp + (8 + floor(random() * 11)::int) * interval '1 hour') at time zone 'Europe/Zurich' as t) x`;
  await sql`analyze public.bookings`;
  await sql`analyze public.absences`;
});

afterAll(async () => {
  await sql`delete from public.companies where id = ${company}`;
  await sql.end({ timeout: 5 });
});

describe('rendimiento de la disponibilidad como visitante anónimo (statement_timeout de 3 s)', () => {
  it('62 días con 10 empleados, 4 tramos y reservas, cualquier empleado: sin agotar el tiempo', async () => {
    const { result, ms } = await asAnon(
      (tx) => tx<{ day: string }[]>`
        select day from public.available_days(${slug}, ${service}::uuid, null,
          (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 61)`,
    );

    expect(result.length).toBeGreaterThan(55);
    expect(ms, `${ms.toFixed(0)} ms`).toBeLessThan(TIMEOUT_MS);
  });

  it('62 días para un solo empleado: sin agotar el tiempo', async () => {
    const { result, ms } = await asAnon(
      (tx) => tx<{ day: string }[]>`
        select day from public.available_days(${slug}, ${service}::uuid, ${employees[0] ?? ''}::uuid,
          (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 61)`,
    );

    expect(result.length).toBeGreaterThan(40);
    expect(ms, `${ms.toFixed(0)} ms`).toBeLessThan(TIMEOUT_MS);
  });

  it('los huecos de un día con 10 empleados: sin agotar el tiempo', async () => {
    const { result, ms } = await asAnon(
      (tx) => tx<{ slot_start: Date }[]>`
        select slot_start from public.available_slots(${slug}, ${service}::uuid, null, (now() at time zone 'Europe/Zurich')::date + 10)`,
    );

    expect(result.length).toBeGreaterThan(20);
    expect(ms, `${ms.toFixed(0)} ms`).toBeLessThan(TIMEOUT_MS);
  });
});
