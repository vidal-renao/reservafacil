// Pruebas de mutación de T-07 (se ejecuta a mano; no forma parte de verify.ps1). Cada mutación estropea una pieza, ejecuta la
// prueba que debería detectarla y restaura el original. Solo contra la base local.
//   node scripts/mutate-t07.mjs
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';

process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_DB_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo contra la base local');
const sql = postgres(url, { max: 1 });
const results = [];
// ONLY=D7,U3 repite solo esas mutaciones.
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;

function run(command) {
  try {
    execSync(command, { stdio: 'pipe', encoding: 'utf8', timeout: 480_000 });
    return true;
  } catch {
    return false;
  }
}

// --- Funciones de la base de datos (prueba: pgTAP 16) ----------------------------------------------------------------------
const FLAG = "lower(b.period) - now() >= interval '12 hours'";
const dbMutations = [
  ['D1', 'la cuenta ya no actúa sobre reservas de invitado de su email verificado', 'private.resolve_customer_booking(text,uuid,uuid)', 'or (c.user_id is null and c.email is not null and lower(c.email::text) = private.verified_email_of(p_user))', ''],
  ['D2', 'una cuenta SIN verificar actúa sobre reservas de invitado con su email', 'private.resolve_customer_booking(text,uuid,uuid)', 'lower(c.email::text) = private.verified_email_of(p_user)', 'lower(c.email::text) = (select lower(u.email::text) from auth.users u where u.id = p_user)'],
  ['D3', 'free_slots ignora la reserva indicada pero también todas las demás', 'private.free_slots(uuid,uuid,uuid,date,date,timestamptz,integer,uuid)', '(p_ignore_booking is null or b.id <> p_ignore_booking)', 'false'],
  ['D4', 'free_slots no ignora nunca la reserva indicada', 'private.free_slots(uuid,uuid,uuid,date,date,timestamptz,integer,uuid)', '(p_ignore_booking is null or b.id <> p_ignore_booking)', 'true'],
  ['D5', 'available_slots_for_change ofrece huecos a menos de 12 h', 'public.available_slots_for_change(text,uuid,uuid,uuid,date)', FLAG, 'true'],
  ['D6', 'available_slots_for_change ofrece huecos de una reserva cancelada', 'public.available_slots_for_change(text,uuid,uuid,uuid,date)', "b.status = 'confirmed'", 'true'],
  ['D7', 'available_days_for_change ofrece días a menos de 12 h', 'public.available_days_for_change(text,uuid,uuid,uuid,date,date)', FLAG, 'true'],
  ['D8', 'get_service_staff incluye empleados dados de baja', 'public.get_service_staff(text,uuid)', 'where e.company_id = v_company and e.active', 'where e.company_id = v_company'],
  ['D9', 'get_service_staff ignora la membresía activa', 'public.get_service_staff(text,uuid)', 'm.active', 'true'],
];
for (const [id, label, signature, from, to] of dbMutations) {
  if (only && !only.includes(id)) continue;
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  await sql.unsafe(def.replace(from, to));
  const passed = run('supabase test db supabase/tests/16_public_flow.test.sql');
  await sql.unsafe(def);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

// --- Código de la aplicación (pruebas unitarias o E2E) -----------------------------------------------------------------------
const unit = (suite) => `npx vitest run --project unit tests/unit/${suite}.test.ts`;
const fileMutations = [
  ['U1', 'IP del cliente: primera entrada de x-forwarded-for en lugar de la última', 'src/lib/client-ip.ts', 'entries.at(-hops)', 'entries.at(0)', unit('public-flow-lib')],
  ['U2', 'calendario: hoy se marca como pasado', 'src/lib/calendar-grid.ts', "if (date < today) state = 'past';", "if (date <= today) state = 'past';", unit('public-flow-lib')],
  ['U3', 'calendario: el último día del horizonte no se puede elegir', 'src/lib/calendar-grid.ts', "else if (date > lastBookable) state = 'beyond';", "else if (date >= lastBookable) state = 'beyond';", unit('public-flow-lib')],
  ['U4', 'calendario: la semana empieza en domingo', 'src/lib/calendar-grid.ts', 'for (let i = 1; i < isoWeekday(first); i += 1)', 'for (let i = 0; i < isoWeekday(first); i += 1)', unit('public-flow-lib')],
  ['U5', 'selector: se acepta un día anterior a hoy', 'src/lib/picker.ts', 'requestedDay >= options.today', 'true', unit('public-flow-lib')],
  ['U6', 'selector: «cualquiera» al modificar', 'src/lib/picker.ts', 'else if (options.allowAny) employee = \'any\';', 'else if (true) employee = \'any\';', unit('public-flow-lib')],
  ['U7', 'esquema de reserva: el email no se normaliza a minúsculas', 'src/lib/public-schemas.ts', ".trim().toLowerCase().max(254).pipe(z.email())", ".trim().max(254).pipe(z.email())", unit('public-flow-lib')],
  ['U8', 'esquema de modificación: admite «any» como empleado', 'src/lib/public-schemas.ts', 'employeeId: z.uuid() }', 'employeeId: z.string() }', unit('public-flow-lib')],
  ['E1', 'cancelar a menos de 12 h se trata como «no encontrado»', 'src/app/[locale]/public-actions.ts', "if (result.code === 'too_late') return go(base, { error: 'tooLate' });", '', 'npx playwright test tests/e2e/customer-change.spec.ts -g "pasadas las 12 h"'],
  ['E2', 'un hueco que no está en la lista se acepta al reservar', 'src/app/[locale]/[slug]/book/page.tsx', 'requestedSlot !== undefined && slots.includes(requestedSlot) ? requestedSlot : undefined', 'requestedSlot', 'npx playwright test tests/e2e/public-booking.spec.ts -g "hueco manipulado"'],
  ['E3', 'la reserva por cuenta se hace sin usuario (no se vincula)', 'src/app/[locale]/public-actions.ts', 'userId: user?.id ?? null,', 'userId: null,', 'npx playwright test tests/e2e/public-booking.spec.ts -g "una cuenta con sesión reserva"'],
];
for (const [id, label, file, from, to, command] of fileMutations) {
  if (only && !only.includes(id)) continue;
  const original = readFileSync(file, 'utf8');
  if (!original.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  const passed = run(command);
  writeFileSync(file, original);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

await sql.end();
for (const [id, label, outcome] of results) console.log(`${id}\t${outcome}\t${label}`);
const detected = results.filter(([, , o]) => o === 'detectada').length;
console.log(`\n${detected} de ${results.length} detectadas`);
