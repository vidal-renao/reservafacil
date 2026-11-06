// Pruebas de mutación de T-06 (se ejecuta a mano; no forma parte de verify.ps1). Cada mutación estropea una pieza del código,
// ejecuta la prueba que debería detectarlo y restaura el original. Solo contra la base local.
//   node scripts/mutate-t06.mjs
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';

process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_DB_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo contra la base local');
const sql = postgres(url, { max: 1 });

const results = [];

function run(command) {
  try {
    execSync(command, { stdio: 'pipe', encoding: 'utf8', timeout: 240_000 });
    return true;
  } catch {
    return false;
  }
}

// --- Mutaciones de funciones de la base de datos ------------------------------------------------------------------------
const dbMutations = [
  ['D1', 'reassign_booking sin comprobar que sea owner', 'public.reassign_booking(uuid,uuid)', "if not coalesce(private.is_owner(v_b.company_id), false) then", "if false then"],
  ['D2', 'reassign_booking acepta reservas ya empezadas', 'public.reassign_booking(uuid,uuid)', 'lower(v_b.period) <= now()', 'upper(v_b.period) <= now()'],
  ['D3', 'reassign_booking no mueve el enlace del cliente', 'public.reassign_booking(uuid,uuid)', 'update private.booking_tokens set booking_id = v_new where booking_id = v_b.id;', 'null;'],
  ['D4', 'reassign_booking no audita', 'public.reassign_booking(uuid,uuid)', "perform private.audit_write(v_b.company_id, v_actor, 'booking.reassigned', 'booking', v_new);", 'null;'],
  ['D5', 'reassign_booking valida con una duración fija en vez de la de la reserva', 'public.reassign_booking(uuid,uuid)', '(extract(epoch from (upper(v_b.period) - lower(v_b.period))) / 60)::integer', '30'],
  ['D6', 'reassign_booking exige el servicio activo', 'public.reassign_booking(uuid,uuid)', 'now(),\n    (extract(epoch from (upper(v_b.period) - lower(v_b.period))) / 60)::integer, false', 'now(),\n    (extract(epoch from (upper(v_b.period) - lower(v_b.period))) / 60)::integer, true'],
  ['D7', 'get_public_profile ignora la membresía activa del empleado', 'public.get_public_profile(text)', 'm.active', 'true'],
  ['D8', 'get_public_profile incluye servicios desactivados', 'public.get_public_profile(text)', 'where s.company_id = v_company.id and s.active', 'where s.company_id = v_company.id'],
  ['D9', 'reassign_booking sin bloqueo por empleado', 'public.reassign_booking(uuid,uuid)', "perform pg_advisory_xact_lock(hashtextextended('employee:' || p_employee::text, 0));", 'null;'],
];

for (const [id, label, signature, from, to] of dbMutations) {
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  await sql.unsafe(def.replace(from, to));
  const passed = run('supabase test db supabase/tests/15_panel_salon.test.sql');
  await sql.unsafe(def); // restaura
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

// --- Mutaciones de código de la aplicación (pruebas unitarias) ----------------------------------------------------------
const fileMutations = [
  ['U1', 'zurich: hora repetida de octubre elige la segunda aparición', 'src/lib/zurich.ts', 'new Date(Math.min(...candidates))', 'new Date(Math.max(...candidates))', 'zurich-time'],
  ['U2', 'zurich: el día local se calcula en UTC', 'src/lib/zurich.ts', "const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ,", "const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC',", 'zurich-time'],
  ['U3', 'esquema: los empleados dejan de validarse como UUID', 'src/lib/panel-schemas.ts', 'employeeIds: z.array(z.uuid()).max(200)', 'employeeIds: z.array(z.string()).max(200)', 'panel-schemas'],
  ['U4', 'esquema: la duración deja de exigir múltiplos de 15', 'src/lib/panel-schemas.ts', 'n > 0 && n <= 480 && n % 15 === 0', 'n > 0 && n <= 480', 'panel-schemas'],
  ['U5', 'esquema: la ausencia admite rangos de cualquier longitud', 'src/lib/panel-schemas.ts', 'to.getTime() - from.getTime() > MAX_ABSENCE_DAYS * 86_400_000', 'false', 'panel-schemas'],
  ['U6', 'zurich: el final del día 24:00 deja de admitirse', 'src/lib/zurich.ts', 'hours > 24 || (hours === 24 && minutes !== 0)', 'hours >= 24', 'zurich-time'],
  ['U7', 'rangos: se lee el desfase horario como UTC', 'src/lib/ranges.ts', '${match[3]}:${match[4] ?? \'00\'}', '+00:00', 'ranges'],
];

for (const [id, label, file, from, to, suite] of fileMutations) {
  const original = readFileSync(file, 'utf8');
  if (!original.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  const passed = run(`npx vitest run --project unit tests/unit/${suite}.test.ts`);
  writeFileSync(file, original);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

await sql.end();
for (const [id, label, outcome] of results) console.log(`${id}\t${outcome}\t${label}`);
const survivors = results.filter(([, , o]) => o !== 'detectada');
console.log(`\n${results.length - survivors.length} de ${results.length} detectadas`);
