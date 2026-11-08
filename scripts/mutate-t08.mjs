// Pruebas de mutación de T-08 (se ejecuta a mano; no forma parte de verify.ps1). Cada mutación estropea una pieza, ejecuta la
// prueba que debería detectarla y restaura el original. Solo contra la base local.
//   node scripts/mutate-t08.mjs        (ONLY=D3,U1 repite solo esas)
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

// --- Funciones de la base de datos (prueba: pgTAP 17). `all` sustituye todas las apariciones. -----------------------------------
const dbMutations = [
  ['D1', 'se encola SMS sin consentimiento', 'private.enqueue_notifications(uuid,text)', "and coalesce(v_c.sms_consent, false)", 'and true'],
  ['D2', 'se avisa a clientes anonimizados', 'private.enqueue_notifications(uuid,text)', 'if not found or v_c.anonymized_at is not null then', 'if not found then'],
  ['D3', 'el recordatorio se encola a las 72 h en lugar de 48 h', 'private.enqueue_reminders(timestamptz)', "interval '48 hours'", "interval '72 hours'", true],
  ['D4', 'el recordatorio ignora la antelación mínima de la reserva', 'private.enqueue_reminders(timestamptz)', "and b.created_at <= lower(b.period) - interval '48 hours'", '', false],
  ['D5', 'el consentimiento no se comprueba al enviar', 'public.claim_notifications(integer,timestamptz)', 'not coalesce(v_ctx.sms_consent, false)', 'false'],
  ['D6', 'una confirmación de una reserva cancelada sigue enviándose', 'public.claim_notifications(integer,timestamptz)', "v_row.kind in ('confirmation', 'rescheduled', 'reminder') and v_ctx.booking_status <> 'confirmed'", 'false'],
  ['D7', 'no hay límite de SMS por teléfono ni por empresa', 'public.claim_notifications(integer,timestamptz)', '>= coalesce(v_limit, 0)', '> 1000000', true],
  ['D8', 'la cancelación lleva un enlace personal', 'public.claim_notifications(integer,timestamptz)', "v_row.kind in ('confirmation', 'rescheduled', 'reminder')", 'true'],
  ['D9', 'se reintenta sin tope', 'public.complete_notification(uuid,boolean,text,boolean)', 'v_attempts < 5', 'v_attempts < 5000'],
  ['D10', 'retirar el consentimiento solo toca una ficha (no las de la misma empresa con el mismo teléfono)', 'public.withdraw_sms_consent(text,uuid,uuid)', '(c.id = v_customer or (v_phone is not null and c.phone = v_phone))', 'c.id = v_customer'],
  ['D11', 'se guarda un SMS simulado para un aviso que no es de SMS', 'public.record_simulated_sms(uuid,text,text)', "o.channel = 'sms' and o.status = 'sending'", 'true'],
  ['D12', 'cancelar no encola aviso', 'private.bookings_notify()', "old.status = 'confirmed' and new.status = 'cancelled'", 'false'],
  ['D13', 'EQUIVALENTE por diseño: sin «skip locked» (el bloqueo único del reclamo ya serializa a los despachadores; lo cubre la prueba de integración con tres despachadores)', 'public.claim_notifications(integer,timestamptz)', 'for update skip locked', 'for update'],
];
for (const [id, label, signature, from, to, all] of dbMutations) {
  if (only && !only.includes(id)) continue;
  const [{ def }] = await sql`select pg_get_functiondef(${signature}::regprocedure) as def`;
  if (!def.includes(from)) {
    results.push([id, label, 'NO APLICA (texto no encontrado)']);
    continue;
  }
  await sql.unsafe(all ? def.replaceAll(from, to) : def.replace(from, to));
  const passed = run('supabase test db supabase/tests/17_notifications.test.sql');
  await sql.unsafe(def);
  results.push([id, label, passed ? 'SOBREVIVE' : 'detectada']);
}

// --- Código de la aplicación -----------------------------------------------------------------------------------------------------
const unit = (suite) => `npx vitest run --project unit tests/unit/${suite}.test.ts`;
const integration = 'npx vitest run --project integration tests/integration/notifications-dispatch.test.ts';
const fileMutations = [
  ['U1', 'el SMS real queda permitido cuando se activa el interruptor', 'src/lib/sms/index.ts', "if (config.provider === 'simulated') {", "if (config.provider === 'simulated' || config.realEnabled) {", unit('sms-provider')],
  ['U2', 'teléfono: se acepta cualquier longitud', 'src/lib/sms/index.ts', 'const E164 = /^\\+[0-9]{6,15}$/;', 'const E164 = /^\\+[0-9]{1,40}$/;', unit('sms-provider')],
  ['U3', 'el HTML del email no escapa «<»', 'src/lib/notifications/compose.ts', ".replaceAll('<', '&lt;')", ".replaceAll('<', '<')", unit('notifications-compose')],
  ['U4', 'el enlace del email se construye con otra base', 'src/lib/notifications/compose.ts', "return `${appUrl.replace(/\\/+$/, '')}/${locale}/booking/${encodeURIComponent(token)}`;", "return `${appUrl}/${locale}/booking/${token}`;", unit('notifications-compose')],
  ['E1', 'el despachador por HTTP acepta cualquier secreto', 'src/app/api/jobs/dispatch/route.ts', "if (auth === 'unauthorized') return", "if (false) return", 'npx playwright test tests/e2e/notifications.spec.ts -g "despachador por HTTP"'],
  ['E2', 'un teléfono inválido se reintenta', 'src/lib/notifications/dispatch.ts', 'await finish(false, error.code, false);', 'await finish(false, error.code, true);', integration],
  ['E3', 'el email no se escapa/sin enlace: la reserva ya no kick (los avisos solo salen por el despachador periódico)', 'src/app/[locale]/public-actions.ts', '    kickDispatcher();\n    return go(`/booking/${result.token}`, { new: \'1\' });', "    return go(`/booking/${result.token}`, { new: '1' });", 'npx playwright test tests/e2e/notifications.spec.ts -g "reservar envía el email"'],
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
