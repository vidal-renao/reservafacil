// Mutaciones de T-10 sobre la base de datos (matriz de permisos 4.1, revisión de seguridad). Se ejecuta a mano:
//   node scripts/mutate-t10.mjs        (ONLY=M1,M4 repite solo esas). Solo contra la base local; restaura cada pieza.
import { execSync } from 'node:child_process';
import postgres from 'postgres';

process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_DB_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo contra la base local');
const sql = postgres(url, { max: 1 });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const files = ['supabase/tests/19_permissions_matrix.test.sql', 'supabase/tests/20_security_review.test.sql'];

function detected() {
  for (const file of files) {
    try {
      execSync(`supabase test db ${file}`, { stdio: 'pipe', timeout: 300_000 });
    } catch {
      return true;
    }
  }
  return false;
}

// [id, etiqueta, función, texto, reemplazo]
const functionMutations = [
  ['M1', 'cancel_as_staff: cualquier miembro cancela cualquier reserva de la empresa (employee ajeno)', 'public.cancel_as_staff(uuid)', 'or coalesce(v_b.employee_id = private.my_employee_id(v_b.company_id), false)', 'or coalesce(private.is_member(v_b.company_id), false)'],
  ['M2', 'cancel_as_staff: cualquiera cancela (sin comprobar pertenencia)', 'public.cancel_as_staff(uuid)', 'if not v_allowed then', 'if false then'],
  ['M3', 'book_internal: un employee reserva para otro empleado', 'public.book_internal(uuid,uuid,uuid,timestamp with time zone,text,text,text,boolean)', 'and coalesce(p_employee = private.my_employee_id(p_company), false))', 'and true)'],
  ['M4', 'book_internal: sin comprobar permisos', 'public.book_internal(uuid,uuid,uuid,timestamp with time zone,text,text,text,boolean)', 'if not v_allowed then', 'if false then'],
  ['M5', 'employee_serves_customer: el empleado ve a todos los clientes', 'private.employee_serves_customer(uuid,uuid)', 'and b.employee_id = private.my_employee_id(p_company)', ''],
  ['M6', 'cancelar con 12 h: el cliente cancela dentro de las 12 h', 'public.cancel_as_customer(text,uuid,uuid)', "'too_late'", "'ok_mutado'"],
  ['M7', 'enqueue_notifications: SMS de cancelación aunque cancele el cliente (R-01)', 'private.enqueue_notifications(uuid,text)', 'and not v_by_customer then', 'then'],
];
const policyMutations = [
  ['P1', 'bookings_select: el employee ve todas las reservas de la empresa', 'bookings', 'bookings_select', 'private.is_owner(company_id) OR (employee_id = private.my_employee_id(company_id)) OR private.is_my_customer(customer_id)', 'private.is_member(company_id) OR private.is_my_customer(customer_id)'],
  ['P2', 'services_insert: un employee crea servicios', 'services', 'services_insert', null, 'private.is_member(company_id)'],
  ['P3', 'weekly_schedules_insert: un employee crea horarios de otro', 'weekly_schedules', 'weekly_schedules_insert', null, 'private.is_member(company_id)'],
  ['P4', 'customers_select: cualquiera ve a los clientes de la empresa', 'customers', 'customers_select', 'private.is_owner(company_id) OR (user_id = ( SELECT auth.uid() AS uid)) OR ((user_id IS NULL) AND (email IS NOT NULL) AND (lower((email)::text) = ( SELECT private.verified_email() AS verified_email))) OR private.employee_serves_customer(company_id, id)', 'private.is_member(company_id)'],
];
const results = [];

for (const [id, label, signature, from, to] of functionMutations) {
  if (only && !only.includes(id)) continue;
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, 'NO APLICA (texto no encontrado)', label]);
    continue;
  }
  await sql.unsafe(def.replace(from, to));
  const caught = detected();
  await sql.unsafe(def);
  results.push([id, caught ? 'detectada' : 'SOBREVIVE', label]);
}

for (const [id, label, table, policy, usingExpr, newExpr] of policyMutations) {
  if (only && !only.includes(id)) continue;
  const [row] = await sql`select cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename = ${table} and policyname = ${policy}`;
  if (!row) {
    results.push([id, 'NO APLICA (política no encontrada)', label]);
    continue;
  }
  const isInsert = row.cmd === 'INSERT';
  const clause = isInsert ? `with check (${newExpr})` : `using (${newExpr})`;
  await sql.unsafe(`alter policy ${policy} on public.${table} ${clause}`);
  const caught = detected();
  const restore = isInsert ? `with check (${row.with_check})` : `using (${row.qual})`;
  await sql.unsafe(`alter policy ${policy} on public.${table} ${restore}`);
  results.push([id, caught ? 'detectada' : 'SOBREVIVE', label]);
  void usingExpr;
}

await sql.end();
for (const [id, outcome, label] of results) console.log(`${id}\t${outcome}\t${label}`);
console.log(`\n${results.filter(([, o]) => o === 'detectada').length} de ${results.length} detectadas`);
