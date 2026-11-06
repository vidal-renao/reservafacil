import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Vigila que el cálculo de disponibilidad no se degrade (riesgo R-6 del plan). Medida de referencia en
// docs/qa/evidence/T-04-rendimiento.txt: ~1 s para 62 días y 5 empleados con «cualquier empleado».
// El límite es generoso para no fallar por ruido de la máquina; solo debe saltar ante una regresión grande.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) {
  throw new Error('Estas pruebas solo se ejecutan contra la base local');
}

const sql = postgres(dbUrl, { max: 2, connect_timeout: 10 });
const run = randomUUID();
const company = randomUUID();
const service = randomUUID();
const slug = 'perf-' + run.slice(0, 8);
const LIMIT_MS = 4000;

beforeAll(async () => {
  await sql`insert into public.companies (id, slug, name) values (${company}, ${slug}, 'Rendimiento')`;
  await sql`insert into public.services (id, company_id, name, duration_min) values (${service}, ${company}, 'Corte', 30)`;
  for (let i = 0; i < 5; i += 1) {
    const employee = randomUUID();
    await sql`insert into public.employees (id, company_id, display_name, sort_order) values (${employee}, ${company}, ${'E' + String(i)}, ${i})`;
    await sql`insert into public.employee_services (company_id, employee_id, service_id) values (${company}, ${employee}, ${service})`;
    for (let d = 1; d <= 7; d += 1) {
      await sql`insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (${company}, ${employee}, ${d}, 540, 750), (${company}, ${employee}, ${d}, 840, 1140)`;
    }
  }
});

afterAll(async () => {
  await sql`delete from public.companies where id = ${company}`;
  await sql.end({ timeout: 5 });
});

describe('rendimiento de la disponibilidad', () => {
  it(`62 días con 5 empleados y «cualquier empleado» tardan menos de ${String(LIMIT_MS)} ms`, async () => {
    const started = performance.now();
    const rows = await sql<{ day: string }[]>`
      select day from public.available_days(
        ${slug}, ${service}::uuid, null,
        (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 61)`;
    const elapsed = performance.now() - started;

    expect(rows.length).toBeGreaterThan(55);
    expect(elapsed).toBeLessThan(LIMIT_MS);
  });

  it(`los huecos de un día con 5 empleados tardan menos de ${String(LIMIT_MS)} ms`, async () => {
    const started = performance.now();
    const rows = await sql<{ slot_start: Date }[]>`
      select slot_start from public.available_slots(
        ${slug}, ${service}::uuid, null, (now() at time zone 'Europe/Zurich')::date + 10)`;
    const elapsed = performance.now() - started;

    expect(rows.length).toBeGreaterThan(20);
    expect(elapsed).toBeLessThan(LIMIT_MS);
  });
});
