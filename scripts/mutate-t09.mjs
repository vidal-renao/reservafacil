// Pruebas de mutación de T-09 (se ejecuta a mano; no forma parte de verify.ps1). Cada mutación estropea una pieza, ejecuta la
// prueba que debería detectarla y restaura el original. Solo contra la base local.
//   node scripts/mutate-t09.mjs        (ONLY=D3,U1 repite solo esas)
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';

process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_DB_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo contra la base local');
const sql = postgres(url, { max: 1 });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const results = [];

function run(command) {
  try {
    execSync(command, { stdio: 'pipe', encoding: 'utf8', timeout: 600_000 });
    return true;
  } catch {
    return false;
  }
}

// --- Funciones de la base de datos (prueba: pgTAP 18) ---------------------------------------------------------------------------
const dbMutations = [
  ['D1', 'person_customers ya no agrupa por email', 'private.person_customers(uuid,uuid)', 'or (s.email is not null and lower(c.email::text) = lower(s.email::text))', ''],
  ['D2', 'person_customers agrupa por email distinguiendo mayúsculas', 'private.person_customers(uuid,uuid)', 'lower(c.email::text) = lower(s.email::text)', 'c.email::text = s.email::text'],
  ['D3', '(equivalente: export y anonimización vuelven a filtrar por empresa) person_customers ignora la empresa', 'private.person_customers(uuid,uuid)', 'join public.customers c on c.company_id = s.company_id', 'join public.customers c on true'],
  ['D4', 'identity_customers acepta el email SIN verificar', 'private.identity_customers(uuid,uuid)', 'lower(c.email::text) = private.verified_email_of(p_user)', 'lower(c.email::text) = (select lower(u.email::text) from auth.users u where u.id = p_user)'],
  ['D5', 'anonimizar no comprueba las reservas futuras', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', "b.status = 'confirmed' and upper(b.period) > p_now", 'false'],
  ['D6', 'anonimizar no espera a los avisos pendientes', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', "o.status in ('pending', 'sending')", 'false'],
  ['D7', 'anonimizar no borra la referencia de actor', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'delete from private.actor_refs a where a.customer_id = any(v_todo);', ''],
  ['D8', 'anonimizar no borra los enlaces personales', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'delete from private.booking_tokens t using public.bookings b where b.id = t.booking_id and b.customer_id = any(v_todo);', ''],
  ['D9', 'anonimizar no borra los avisos ni los SMS guardados', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'delete from public.notification_outbox o using public.bookings b where b.id = o.booking_id and b.customer_id = any(v_todo);', ''],
  ['D10', 'anonimizar conserva el email', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', "set name = '[eliminado]', email = null,", "set name = '[eliminado]', email = c.email,"],
  ['D11', 'anonimizar conserva la cuenta asociada', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'phone = null, user_id = null,', 'phone = null, user_id = c.user_id,'],
  ['D12', 'anonimizar conserva el consentimiento de SMS', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'sms_consent = false, sms_consent_at = null,', 'sms_consent = c.sms_consent, sms_consent_at = null,'],
  ['D13', 'el owner de otra empresa puede exportar', 'public.export_customer_data(uuid,uuid)', 'or not coalesce(private.is_member(p_company), false)', 'or false'],
  ['D14', 'un empleado puede exportar', 'public.export_customer_data(uuid,uuid)', 'if not coalesce(private.is_owner(p_company), false) then', 'if false then'],
  ['D15', 'exportar no queda en la auditoría', 'public.export_customer_data(uuid,uuid)', "perform private.audit_write(p_company, private.actor_ref_for_user(v_uid), 'customer.exported', 'customer', p_customer);", ''],
  ['D16', 'la exportación incluye los SMS guardados de otras personas', 'private.export_customers(uuid,uuid[])', "where b.customer_id = any(p_ids) and b.company_id = p_company), '[]'::jsonb)\n  )", "where b.company_id = p_company), '[]'::jsonb)\n  )"],
  ['D17', 'la retención usa 12 meses en lugar de la configuración', 'private.apply_retention(timestamptz)', ") < p_now - make_interval(months => v_months)\n    order by", ") < p_now - make_interval(months => 12)\n    order by"],  ['D18', 'la retención no tiene en cuenta la última reserva (solo la creación de la ficha)', 'private.apply_retention(timestamptz)', 'coalesce((select max(upper(b.period)) from public.bookings b where b.customer_id = c.id), c.created_at)', 'c.created_at'],
  ['D19', 'la retención no purga los avisos cerrados viejos', 'private.apply_retention(timestamptz)', "delete from public.notification_outbox o\n  where o.status in ('sent', 'skipped', 'failed')", "delete from public.notification_outbox o\n  where false and o.status in ('sent', 'skipped', 'failed')"],
  ['D20', 'la lista de personas incluye a los anonimizados', 'public.list_customer_people(uuid,text)', 'and c.anonymized_at is null', ''],
  ['D21', 'person_customers vuelve a unir por teléfono (A-01)', 'private.person_customers(uuid,uuid)', "or (s.email is not null and lower(c.email::text) = lower(s.email::text)))", "or (s.email is not null and lower(c.email::text) = lower(s.email::text)) or (s.phone is not null and c.phone = s.phone))"],
  ['D22', 'anonimizar ignora los avisos en envío (sending)', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', "o.status in ('pending', 'sending')", "o.status in ('pending')"],
  ['D23', '(no comprobable con una sola conexión: carrera con una reserva concurrente; Pending) anonimizar no bloquea las fichas (A-02)', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'order by c.id for update', 'order by c.id'],
  ['D24', 'anonimizar fecha con now() y no con el reloj recibido', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', 'anonymized_at = p_now', 'anonymized_at = now()'],
  ['D25', 'anonimizar no borra los intentos de límite (A-07)', 'private.anonymize_customers(uuid,uuid[],uuid,text,timestamptz)', "delete from private.rate_limit_hits h using public.notification_outbox o, public.bookings b\n    where h.outbox_id = o.id and b.id = o.booking_id and b.customer_id = any(v_todo);", ''],
  ['D26', 'el límite de retención incluye el instante exacto (<=)', 'private.apply_retention(timestamptz)', ") < p_now - make_interval(months => v_months)\n    order by", ") < p_now - make_interval(months => v_months + 1)\n    order by"],
  ['D27', 'la retención se detiene si una ficha da error (sin subtransacción)', 'private.apply_retention(timestamptz)', "exception when others then\n      v_skipped := v_skipped + 1;", "exception when others then\n      raise;"],
  ['D28', 'exportar el propio cliente no deja auditoría', 'public.export_my_data(uuid)', "perform private.audit_write(p_company, null, 'customer.exported', 'customer', v_ids[1]);", ''],
];
for (const [id, label, signature, from, to] of dbMutations) {
  if (only && !only.includes(id)) continue;
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  await sql.unsafe(def.replace(from, to));
  const passed = run('supabase test db supabase/tests/18_privacy.test.sql');
  await sql.unsafe(def);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

// --- Código de la aplicación -------------------------------------------------------------------------------------------------------
const unit = (suite) => `npx vitest run --project unit tests/unit/${suite}.test.ts`;
const e2e = (spec, pattern) => `npx playwright test tests/e2e/${spec}.spec.ts -g "${pattern}"`;
const fileMutations = [
  ['U1', 'la hora usa 12 h en lugar de 24 h', 'src/lib/format.ts', "hourCycle: 'h23',", "hourCycle: 'h12',", unit('format')],
  ['U2', 'las fechas se calculan en UTC', 'src/lib/format.ts', "timeZone: 'Europe/Zurich',", "timeZone: 'UTC',", unit('format')],
  ['U3', 'la fecha larga pone el año primero', 'src/lib/format.ts', 'return `${weekday}, ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;', 'return `${weekday}, ${day}`;', unit('format')],
  ['E1', 'el service worker guarda todas las navegaciones', 'public/sw.js', 'fetch(request).catch(async () => {', "fetch(request).then(async (response) => { (await caches.open(CACHE)).put(request, response.clone()); return response; }).catch(async () => {", e2e('pwa', 'no se guarda ninguna página')],
  ['E2', 'el manifiesto pierde el icono maskable', 'src/app/manifest.ts', "{ src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },", '', e2e('pwa', 'manifiesto')],
  ['E3', 'la página sin conexión no filtra por idioma', 'public/offline.html', "section.hidden = section.getAttribute('data-lang') !== locale;", 'section.hidden = false;', e2e('pwa', 'sin conexión una navegación')],
  ['E4', '(equivalente: la función de BD ya devuelve forbidden) la ruta de exportación no comprueba el rol', 'src/app/[locale]/dashboard/customers/[id]/export/route.ts', 'if (!m.isOwner) return new Response(null, { status: 403 });', '', e2e('privacy', 'un empleado y el owner de otra empresa')],
  ['E6', 'el service worker responde también a las peticiones que no son navegaciones', 'public/sw.js', "if (request.mode !== 'navigate') return;", '', e2e('pwa', 'solo se sustituyen las navegaciones')],
  ['E7', '(equivalente: next.config.ts ya pone nosniff en todo) la descarga pierde nosniff', 'src/lib/privacy-download.ts', "'X-Content-Type-Options': 'nosniff',", '', e2e('privacy', 'el owner exporta')],
  ['E8', 'el service worker no guarda la página sin conexión', 'public/sw.js', 'await cache.put(OFFLINE_URL, response);', '', e2e('pwa', 'sin conexión una navegación')],
  ['E5', 'la descarga se puede cachear', 'src/lib/privacy-download.ts', "      'Cache-Control': 'no-store',\n      'X-Content-Type-Options'", "      'X-Content-Type-Options'", e2e('privacy', 'el owner exporta')],
];
for (const [id, label, file, from, to, command] of fileMutations) {
  if (only && !only.includes(id)) continue;
  const raw = readFileSync(file, 'utf8');
  const original = raw.split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
  if (!original.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  const passed = run(command);
  writeFileSync(file, raw);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

await sql.end();
for (const [id, label, outcome] of results) console.log(`${id}\t${outcome}\t${label}`);
const detected = results.filter(([, , o]) => o === 'detectada').length;
console.log(`\n${detected} de ${results.length} detectadas`);
