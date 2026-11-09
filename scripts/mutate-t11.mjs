// Mutaciones de T-11 (enlace de WhatsApp del salón). Se ejecuta a mano: node scripts/mutate-t11.mjs (ONLY=M1,F2 repite solo esas).
// Cada mutación estropea una pieza, ejecuta la prueba que debería detectarla y restaura el original. Solo contra la base local.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';

process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_DB_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo contra la base local');
const sql = postgres(url, { max: 1 });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const results = [];

function passes(command) {
  try {
    execSync(command, { stdio: 'pipe', encoding: 'utf8', timeout: 600_000 });
    return true;
  } catch {
    return false;
  }
}

// --- Base de datos (prueba: pgTAP 21) -----------------------------------------------------------------------------------
const pgtap = 'supabase test db supabase/tests/21_whatsapp_link.test.sql';
const dbMutations = [
  ['M1', 'el perfil público no devuelve el número', 'public.get_public_profile(text)', ", 'whatsapp_phone', v_company.whatsapp_phone", ''],
  ['M2', 'el perfil público devuelve además el slug interno de la empresa (dato nuevo expuesto)', 'public.get_public_profile(text)', ", 'whatsapp_phone', v_company.whatsapp_phone", ", 'whatsapp_phone', v_company.whatsapp_phone, 'id', v_company.id"],
];
for (const [id, label, signature, from, to] of dbMutations) {
  if (only && !only.includes(id)) continue;
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, 'NO APLICA (texto no encontrado)', label]);
    continue;
  }
  await sql.unsafe(def.replace(from, to));
  const caught = !passes(pgtap);
  await sql.unsafe(def);
  results.push([id, caught ? 'detectada' : 'SOBREVIVE', label]);
}

// Restricción del formato y política de actualización (se restauran tal cual).
if (!only || only.includes('M3')) {
  await sql.unsafe('alter table public.companies drop constraint companies_whatsapp_phone_format');
  const caught = !passes(pgtap);
  await sql.unsafe("alter table public.companies add constraint companies_whatsapp_phone_format check (whatsapp_phone is null or whatsapp_phone ~ '^\\+[0-9]{6,15}$')");
  results.push(['M3', caught ? 'detectada' : 'SOBREVIVE', 'sin la restricción de formato del número']);
}
if (!only || only.includes('M4')) {
  const [row] = await sql`select qual, with_check from pg_policies where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_update'`;
  await sql.unsafe('alter policy companies_update on public.companies using (private.is_member(id)) with check (private.is_member(id))');
  const caught = !passes(pgtap);
  await sql.unsafe(`alter policy companies_update on public.companies using (${row.qual}) with check (${row.with_check})`);
  results.push(['M4', caught ? 'detectada' : 'SOBREVIVE', 'cualquier miembro (employee) puede editar la empresa']);
}

// --- Aplicación ----------------------------------------------------------------------------------------------------------
const unit = 'npx vitest run --project unit tests/unit/whatsapp-link.test.ts';
const e2e = (pattern) => `npx playwright test tests/e2e/whatsapp-link.spec.ts -g "${pattern}"`;
const fileMutations = [
  ['F1', 'el texto del enlace no se codifica', 'src/lib/whatsapp-link.ts', 'encodeURIComponent(text)', 'text', unit],
  ['F2', 'un 0 inicial no se convierte en +41', 'src/lib/whatsapp-link.ts', 'else if (/^0[0-9]+$/.test(phone)) phone = `+41${phone.slice(1)}`;', '', unit],
  ['F3', 'el número no se valida (cualquier cosa pasa)', 'src/lib/whatsapp-link.ts', 'return INTERNATIONAL.test(phone) ? phone : null;', 'return phone === "" ? null : phone;', unit],
  ['F4', 'el enlace apunta a otro destino (api.whatsapp.com)', 'src/lib/whatsapp-link.ts', '`https://wa.me/${', '`https://api.whatsapp.com/send/?phone=${', unit],
  ['F5', 'el perfil guarda el número tal como se escribe (sin normalizar)', 'src/lib/panel-schemas.ts', 'const phone = normalizeWhatsappPhone(value);', 'const phone = value;', e2e('el owner guarda el número')],
  ['F6', 'la página pública muestra el botón sin número (usa uno fijo)', 'src/app/[locale]/[slug]/page.tsx', 'const whatsappHref = company.whatsapp_phone\n    ? whatsappUrl(company.whatsapp_phone,', 'const whatsappHref = true\n    ? whatsappUrl(company.whatsapp_phone ?? "+41790000000",', e2e('sin número no hay botón')],
  ['F7', 'el employee ve y puede editar el número (la pantalla no exige owner)', 'src/app/[locale]/dashboard/profile/page.tsx', 'if (!m.isOwner) {', 'if (false) {', e2e('un employee no puede')],
];
for (const [id, label, file, from, to, command] of fileMutations) {
  if (only && !only.includes(id)) continue;
  const raw = readFileSync(file, 'utf8');
  const original = raw.split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
  if (!original.includes(from)) {
    results.push([id, 'NO APLICA (texto no encontrado)', label]);
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  const caught = !passes(command);
  writeFileSync(file, raw);
  results.push([id, caught ? 'detectada' : 'SOBREVIVE', label]);
}

await sql.end();
for (const [id, outcome, label] of results) console.log(`${id}\t${outcome}\t${label}`);
console.log(`\n${results.filter(([, o]) => o === 'detectada').length} de ${results.length} detectadas`);
