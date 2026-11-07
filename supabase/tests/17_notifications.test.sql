-- T-08 etapa A: avisos por cola (REQ-016, 017, 018, 019, 020, 021, 028).
--  · un trigger sobre bookings escribe el aviso en la MISMA transacción (confirmación, cambio, cancelación)
--  · pg_cron encola los recordatorios de 48 h (private.enqueue_reminders)
--  · el despachador reclama los avisos (claim_notifications), los marca (complete_notification) y registra los SMS simulados
--  · el consentimiento de SMS se comprueba al enviar y se puede retirar con el enlace o la cuenta
begin;
select plan(80);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.act(who text) returns void language plpgsql as $$
begin
  execute 'reset role';
  if who = 'postgres' then
    return;
  elsif who = 'anon' then
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;
create function tap_h.n(q text) returns int language plpgsql as $$
declare c int;
begin
  execute 'select count(*) from (' || q || ') s' into c;
  return c;
exception when sqlstate '42501' then return -1; when others then return -2;
end $$;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwnerA'), 'owner-a@test.local', now()), (tap_h.u('uEmpA'), 'emp-a@test.local', now()),
  (tap_h.u('uOwnerB'), 'owner-b@test.local', now());
insert into public.companies (id, slug, name, phone) values
  (tap_h.u('cA'), 'salon-a', 'Salon A', '+41 44 111 22 33'), (tap_h.u('cB'), 'salon-b', 'Salon B', null);
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner'), (tap_h.u('cA'), tap_h.u('uEmpA'), 'employee'), (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner');
insert into public.employees (id, company_id, user_id, display_name) values
  (tap_h.u('eA'), tap_h.u('cA'), tap_h.u('uOwnerA'), 'Ana'), (tap_h.u('eA2'), tap_h.u('cA'), tap_h.u('uEmpA'), 'Berta'),
  (tap_h.u('eB'), tap_h.u('cB'), null, 'Bob');
insert into public.services (id, company_id, name, duration_min) values
  (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);
insert into public.customers (id, company_id, name, email, phone, locale, sms_consent, sms_consent_at, sms_consent_source, anonymized_at) values
  (tap_h.u('cEmail'), tap_h.u('cA'), 'Solo email', 'email@test.local', null, 'es', false, null, null, null),
  (tap_h.u('cBoth'), tap_h.u('cA'), 'Email y SMS', 'both@test.local', '+41791110001', 'de', true, now(), 'customer', null),
  (tap_h.u('cSms'), tap_h.u('cA'), 'Solo SMS', null, '+41791110002', 'en', true, now(), 'staff_declared', null),
  (tap_h.u('cNoConsent'), tap_h.u('cA'), 'Sin consentimiento', 'noc@test.local', '+41791110003', 'de', false, null, null, null),
  (tap_h.u('cNone'), tap_h.u('cA'), 'Sin contacto', null, null, 'de', false, null, null, null),
  (tap_h.u('cAnon'), tap_h.u('cA'), 'Anonimizada', 'anon@test.local', '+41791110004', 'de', true, now(), 'customer', now()),
  (tap_h.u('cB1'), tap_h.u('cB'), 'Otra empresa', 'b@test.local', '+41791110001', 'de', true, now(), 'customer', null);

create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Permisos y estructura --------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from unnest(array['public.claim_notifications(integer,timestamptz)', 'public.complete_notification(uuid,boolean,text,boolean)',
      'public.record_simulated_sms(uuid,text,text)', 'public.withdraw_sms_consent(text,uuid,uuid)']) f
    where has_function_privilege('service_role', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE')),
  4, 'las funciones del despachador y de la retirada del consentimiento: solo service_role');
select is((select count(*)::int from pg_proc where oid in ('public.claim_notifications(integer,timestamptz)'::regprocedure, 'public.complete_notification(uuid,boolean,text,boolean)'::regprocedure,
    'public.record_simulated_sms(uuid,text,text)'::regprocedure, 'public.withdraw_sms_consent(text,uuid,uuid)'::regprocedure, 'private.enqueue_reminders(timestamptz)'::regprocedure,
    'private.enqueue_notifications(uuid,text)'::regprocedure) and prosecdef and proconfig @> array['search_path=""']), 6, 'SECURITY DEFINER con search_path vacío');
select is((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.notification_outbox'::regclass), true, 'notification_outbox con RLS forzada');
select is(
  (select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_table_privilege(r, 'public.notification_outbox', 'INSERT') or has_table_privilege(r, 'public.notification_outbox', 'UPDATE') or has_table_privilege(r, 'public.notification_outbox', 'DELETE')),
  0, 'nadie escribe en la cola directamente (solo las funciones)');
select is(has_table_privilege('anon', 'public.notification_outbox', 'SELECT'), false, 'anon no lee la cola');
select is((select count(*)::int from cron.job where jobname = 'enqueue_reminders' and schedule = '*/15 * * * *' and command ilike '%enqueue_reminders%'), 1, 'pg_cron encola los recordatorios cada 15 minutos');
select is(has_table_privilege('authenticated', 'private.sms_simulated', 'SELECT') or has_table_privilege('service_role', 'private.sms_simulated', 'SELECT'), false, 'los SMS simulados no los lee ningún rol de la aplicación');

-- Los avisos se escriben con la reserva (mismo trigger, misma transacción) ---------------------------------------------------
create temp table k as select (date_trunc('hour', now()) + interval '30 days' + interval '2 hours') as t;
grant select on k to public;
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('bEmail'), tap_h.u('cA'), tap_h.u('cEmail'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t, t + interval '30 minutes') from k)),
  (tap_h.u('bBoth'), tap_h.u('cA'), tap_h.u('cBoth'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '30 minutes', t + interval '60 minutes') from k)),
  (tap_h.u('bSms'), tap_h.u('cA'), tap_h.u('cSms'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '60 minutes', t + interval '90 minutes') from k)),
  (tap_h.u('bNoc'), tap_h.u('cA'), tap_h.u('cNoConsent'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '90 minutes', t + interval '120 minutes') from k)),
  (tap_h.u('bNone'), tap_h.u('cA'), tap_h.u('cNone'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '120 minutes', t + interval '150 minutes') from k)),
  (tap_h.u('bAnon'), tap_h.u('cA'), tap_h.u('cAnon'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '150 minutes', t + interval '180 minutes') from k));
create function pg_temp.rows(p_booking text, p_kind text) returns text language sql as $$
  select coalesce(string_agg(channel, ',' order by channel), '') from public.notification_outbox where booking_id = tap_h.u(p_booking) and kind = p_kind
$$;
select is(pg_temp.rows('bEmail', 'confirmation'), 'email', 'cliente solo con email: un aviso por email');
select is(pg_temp.rows('bBoth', 'confirmation'), 'email,sms', 'email y teléfono con consentimiento: email y SMS');
select is(pg_temp.rows('bSms', 'confirmation'), 'sms', 'solo teléfono con consentimiento: SMS');
select is(pg_temp.rows('bNoc', 'confirmation'), 'email', 'teléfono sin consentimiento: solo email, nunca SMS');
select is(pg_temp.rows('bNone', 'confirmation'), '', 'sin ningún canal no se encola nada (el salón avisa en persona)');
select is(pg_temp.rows('bAnon', 'confirmation'), '', 'un cliente anonimizado no recibe avisos');
select is((select count(*)::int from public.notification_outbox where status <> 'pending'), 0, 'todos nacen pendientes');
select is((select idempotency_key from public.notification_outbox where booking_id = tap_h.u('bBoth') and channel = 'sms'), 'confirmation:' || tap_h.u('bBoth')::text || ':sms', 'clave de idempotencia por tipo, reserva y canal');
select lives_ok($$select private.enqueue_notifications(tap_h.u('bBoth'), 'confirmation')$$, 'encolar otra vez la misma confirmación no falla');
select is((select count(*)::int from public.notification_outbox where booking_id = tap_h.u('bBoth')), 2, '...y no duplica (clave única)');

-- Cancelación y cambio ---------------------------------------------------------------------------------------------------------
update public.bookings set status = 'cancelled', cancelled_at = now() where id in (tap_h.u('bBoth'), tap_h.u('bNone'));
select is(pg_temp.rows('bBoth', 'cancellation'), 'email,sms', 'cancelar avisa por email y por SMS con consentimiento');
select is(pg_temp.rows('bNone', 'cancellation'), '', 'cancelar sin ningún canal no encola nada');
select is((select count(*)::int from public.notification_outbox where kind = 'cancellation'), 2, 'una cancelación por canal, ninguna más');
update public.bookings set status = 'rescheduled' where id = tap_h.u('bEmail');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, rescheduled_from_id)
select tap_h.u('bEmail2'), tap_h.u('cA'), tap_h.u('cEmail'), tap_h.u('eA2'), tap_h.u('sA'), tstzrange(t + interval '5 hours', t + interval '5 hours 30 minutes'), tap_h.u('bEmail') from k;
select is(pg_temp.rows('bEmail2', 'rescheduled'), 'email', 'modificar avisa de la reserva nueva (tipo «modificada», no «confirmada»)');
select is(pg_temp.rows('bEmail2', 'confirmation'), '', '...y no se confirma de nuevo');
select is(pg_temp.rows('bEmail', 'cancellation'), '', 'pasar la antigua a «reprogramada» no se avisa como cancelación');

-- Recordatorios de 48 h (REQ-018). Cada reserva tiene su propio cliente (y teléfono): el límite de SMS por teléfono y día no interviene.
insert into public.customers (id, company_id, name, phone, sms_consent, sms_consent_at, sms_consent_source)
select tap_h.u('cr' || i), tap_h.u('cA'), 'Recordatorio ' || i, '+4179112000' || i, true, now(), 'customer' from generate_series(1, 6) i;
---------------------------------------------------------------------------------------------
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('rOk'), tap_h.u('cA'), tap_h.u('cr1'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '40 hours', now() + interval '40 hours 30 minutes'), now() - interval '5 days'),
  (tap_h.u('rRecent'), tap_h.u('cA'), tap_h.u('cr2'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '41 hours', now() + interval '41 hours 30 minutes'), now() - interval '1 hour'),
  (tap_h.u('rFar'), tap_h.u('cA'), tap_h.u('cr3'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '60 hours', now() + interval '60 hours 30 minutes'), now() - interval '5 days'),
  (tap_h.u('rNoc'), tap_h.u('cA'), tap_h.u('cNoConsent'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '42 hours', now() + interval '42 hours 30 minutes'), now() - interval '5 days'),
  (tap_h.u('rPast'), tap_h.u('cA'), tap_h.u('cr4'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '2 hours', now() - interval '1 hour 30 minutes'), now() - interval '5 days'),
  (tap_h.u('rEdge'), tap_h.u('cA'), tap_h.u('cr5'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '48 hours', now() + interval '48 hours 30 minutes'), now() - interval '5 days'),
  (tap_h.u('rEmail'), tap_h.u('cA'), tap_h.u('cEmail'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '43 hours', now() + interval '43 hours 30 minutes'), now() - interval '5 days');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at, status, cancelled_at) values
  (tap_h.u('rCanc'), tap_h.u('cA'), tap_h.u('cr6'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '44 hours', now() + interval '44 hours 30 minutes'), now() - interval '5 days', 'cancelled', now());
select is(private.enqueue_reminders(), 2, 'primera pasada: encola los recordatorios que tocan (dentro de 48 h, creados con más de 48 h de antelación, con consentimiento)');
select is(pg_temp.rows('rOk', 'reminder'), 'sms', 'recordatorio por SMS');
select is(pg_temp.rows('rRecent', 'reminder'), '', 'creada con menos de 48 h de antelación: sin recordatorio');
select is(pg_temp.rows('rFar', 'reminder'), '', 'todavía faltan más de 48 h: aún no');
select is(pg_temp.rows('rNoc', 'reminder'), '', 'sin consentimiento: sin recordatorio');
select is(pg_temp.rows('rPast', 'reminder'), '', 'una reserva pasada no recibe recordatorio');
select is(pg_temp.rows('rCanc', 'reminder'), '', 'una cancelada no recibe recordatorio');
select is(pg_temp.rows('rEmail', 'reminder'), '', 'el recordatorio es solo por SMS (REQ-018)');
select is(pg_temp.rows('rEdge', 'reminder'), 'sms', 'a exactamente 48 h ya toca (ahora >= inicio - 48 h)');
select is(private.enqueue_reminders(), 0, 'segunda pasada: nada nuevo (una clave única por reserva)');
select is(private.enqueue_reminders(now() + interval '20 hours'), 1, 'con el reloj 20 h después entra la que faltaba (rFar a 40 h)');
select is((select idempotency_key from public.notification_outbox where booking_id = tap_h.u('rOk') and kind = 'reminder'), 'reminder:' || tap_h.u('rOk')::text, 'clave «reminder:{reserva}»');

-- Despachador: reclamar -----------------------------------------------------------------------------------------------------------
create temp table claimed as select * from public.claim_notifications(100);
select cmp_ok((select count(*)::int from claimed), '>', 0, 'claim_notifications devuelve avisos');
select is((select count(*)::int from public.notification_outbox where status = 'sending' and attempts = 1 and locked_at is not null), (select count(*)::int from claimed), 'los reclamados quedan «enviándose» con un intento');
select is((select count(*)::int from public.claim_notifications(100)), 0, 'otra llamada inmediata no devuelve los mismos (están bloqueados)');
select is((select count(*)::int from public.notification_outbox where booking_id = tap_h.u('bBoth') and kind = 'confirmation' and status = 'skipped' and last_error = 'obsolete'), 2, 'una confirmación de una reserva ya cancelada se descarta como obsoleta');
select is((select count(*)::int from public.notification_outbox where booking_id = tap_h.u('bEmail') and kind = 'confirmation' and status = 'skipped' and last_error = 'obsolete'), 1, 'y la de una reserva ya reprogramada');
select is((select payload->>'to' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2') and o.channel = 'email'), 'email@test.local', 'el email va a la dirección del cliente');
select is((select payload->>'locale' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2') and o.channel = 'email'), 'es', 'en el idioma del cliente');
select is((select payload->'company'->>'name' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2')), 'Salon A', 'trae el salón');
select is((select payload->>'service' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2')), 'Corte', 'el servicio');
select is((select payload->>'employee' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2')), 'Berta', 'el empleado');
select is((select payload->>'to' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bSms') and o.channel = 'sms'), '+41791110002', 'el SMS va al teléfono normalizado');
select isnt((select payload->>'link_token' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2') and o.channel = 'email'), null, 'el email de una reserva activa trae un enlace nuevo');
select is((select payload->>'link_token' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bSms') and o.channel = 'sms'), null, 'el SMS no lleva enlace');
select is((select payload->>'link_token' from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bBoth') and o.kind = 'cancellation' and o.channel = 'email'), null, 'ni la cancelación');
create temp table tk as select payload->>'link_token' as token from claimed c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bEmail2') and o.channel = 'email';
select is((select public.get_customer_booking(token, null, null)->>'ok' from tk), 'true', 'el enlace del email abre la reserva');
select is((select count(*)::int from private.booking_tokens t where t.booking_id = tap_h.u('bEmail2') and t.token_hash = sha256(convert_to((select token from tk), 'UTF8'))), 1, 'del enlace solo se guarda el hash');
select is((select expires_at from private.booking_tokens where token_hash = sha256(convert_to((select token from tk), 'UTF8'))), (select upper(period) from public.bookings where id = tap_h.u('bEmail2')), 'y caduca al terminar la cita');

-- Completar, reintentar y fallar ------------------------------------------------------------------------------------------------------
create temp table one as select o.id from public.notification_outbox o where o.status = 'sending' order by o.id limit 1;
select is(public.complete_notification((select id from one), true, null, true), true, 'complete_notification: enviado');
select is((select status from public.notification_outbox where id = (select id from one)), 'sent', '...queda enviado');
select is(public.complete_notification((select id from one), true, null, true), false, 'completar dos veces no cambia nada');
create temp table two as select o.id from public.notification_outbox o where o.status = 'sending' order by o.id limit 1;
select is(public.complete_notification((select id from two), false, 'smtp_down', true), true, 'un fallo se registra');
select is((select status || ':' || attempts || ':' || last_error from public.notification_outbox where id = (select id from two)), 'pending:1:smtp_down', '...vuelve a pendiente con su error y su intento');
select cmp_ok((select next_attempt_at from public.notification_outbox where id = (select id from two)), '>', now(), '...y no se reintenta hasta más tarde');
update public.notification_outbox set attempts = 5, status = 'sending' where id = (select id from two);
select is(public.complete_notification((select id from two), false, 'smtp_down', true), true, 'tras el quinto intento...');
select is((select status from public.notification_outbox where id = (select id from two)), 'failed', '...queda fallido y no se reintenta más');
create temp table three as select o.id from public.notification_outbox o where o.status = 'sending' order by o.id limit 1;
select is(public.complete_notification((select id from three), false, 'invalid_phone', false), true, 'un fallo sin reintento...');
select is((select status from public.notification_outbox where id = (select id from three)), 'failed', '...queda fallido a la primera');
update public.notification_outbox set locked_at = now() - interval '11 minutes' where id = (select id from three) or status = 'sending';
update public.notification_outbox set status = 'sending', locked_at = now() - interval '11 minutes', attempts = 1 where id = (select id from one);
select cmp_ok((select count(*)::int from public.claim_notifications(100, now())), '>', 0, 'un aviso bloqueado más de 10 minutos se puede reclamar de nuevo (el despachador murió)');

-- Un SMS simulado se guarda una sola vez (REQ-019) ------------------------------------------------------------------------------------
create temp table smsrow as select o.id from public.notification_outbox o where o.channel = 'sms' limit 1;
update public.notification_outbox set status = 'sending' where id = (select id from smsrow);
select is(public.record_simulated_sms((select id from smsrow), '+41791110002', 'Texto de prueba'), true, 'record_simulated_sms guarda el mensaje');
select is(public.record_simulated_sms((select id from smsrow), '+41791110002', 'Texto de prueba'), false, 'un reintento no lo duplica');
select is((select count(*)::int from private.sms_simulated where outbox_id = (select id from smsrow)), 1, 'una sola fila por aviso');
select is(public.record_simulated_sms((select o.id from public.notification_outbox o where o.channel = 'email' limit 1), '+41791110002', 'x'), false, 'no se registra un SMS para un aviso de email');

-- Límites de SMS (REQ-028) ------------------------------------------------------------------------------------------------------------
update private.settings set int_value = 1 where key = 'rate.sms_per_phone_per_day';
insert into public.customers (id, company_id, name, phone, sms_consent, sms_consent_at, sms_consent_source) values (tap_h.u('cLim'), tap_h.u('cA'), 'Limite', '+41791110099', true, now(), 'customer');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('l1'), tap_h.u('cA'), tap_h.u('cLim'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '10 hours', t + interval '10 hours 30 minutes') from k)),
  (tap_h.u('l2'), tap_h.u('cA'), tap_h.u('cLim'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '11 hours', t + interval '11 hours 30 minutes') from k));
select is((select count(*)::int from public.claim_notifications(500) c join public.notification_outbox o on o.id = c.id where o.booking_id in (tap_h.u('l1'), tap_h.u('l2')) and o.channel = 'sms'), 1, 'con el límite de 1 SMS por teléfono y día, solo sale uno');
select is((select count(*)::int from public.notification_outbox where booking_id in (tap_h.u('l1'), tap_h.u('l2')) and channel = 'sms' and status = 'skipped' and last_error = 'rate_limited'), 1, '...y el otro queda descartado por el límite');
update private.settings set int_value = 3 where key = 'rate.sms_per_phone_per_day';

-- Retirar el consentimiento (REQ-021) -----------------------------------------------------------------------------------------------------
insert into private.booking_tokens (token_hash, booking_id, expires_at) values (sha256(convert_to('tok-consent', 'UTF8')), tap_h.u('bSms'), (select t + interval '90 minutes' from k));
insert into r values ('w_token', public.withdraw_sms_consent('tok-consent', null, null));
select is((select v->>'ok' from r where k = 'w_token'), 'true', 'retirar el consentimiento con el enlace');
select is((select sms_consent from public.customers where id = tap_h.u('cSms')), false, '...el cliente ya no tiene consentimiento');
select is((select sms_consent from public.customers where id = tap_h.u('cB1')), true, 'el de otra empresa con el mismo teléfono no cambia (el consentimiento vale por empresa)');
insert into r values ('w_bad', public.withdraw_sms_consent('no-existe', null, null));
select is((select v->>'code' from r where k = 'w_bad'), 'not_found', 'un enlace inexistente: no encontrado');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('after'), tap_h.u('cA'), tap_h.u('cSms'), tap_h.u('eA'), tap_h.u('sA'), (select tstzrange(t + interval '12 hours', t + interval '12 hours 30 minutes') from k));
select is(pg_temp.rows('after', 'confirmation'), '', 'tras retirar el consentimiento ya no se encolan SMS');
update public.notification_outbox set status = 'pending', next_attempt_at = now() where booking_id = tap_h.u('bSms') and channel = 'sms';
select is((select count(*)::int from public.claim_notifications(500) c join public.notification_outbox o on o.id = c.id where o.booking_id = tap_h.u('bSms') and o.channel = 'sms'), 0, 'un SMS ya encolado se descarta al enviar si el consentimiento se retiró');
select is((select last_error from public.notification_outbox where booking_id = tap_h.u('bSms') and channel = 'sms' and kind = 'confirmation'), 'no_consent', '...con su motivo');

-- RLS de la cola -------------------------------------------------------------------------------------------------------------------------
select tap_h.act('uOwnerA');
select cmp_ok(tap_h.n('select 1 from public.notification_outbox'), '>', 0, 'el owner de A lee los avisos de su salón');
select is(tap_h.n($$select 1 from public.notification_outbox where company_id = tap_h.u('cB')$$), 0, '...y no los de otro');
select tap_h.act('uEmpA');
select is(tap_h.n('select 1 from public.notification_outbox'), 0, 'un empleado no lee la cola');
select tap_h.act('uOwnerB');
select is(tap_h.n($$select 1 from public.notification_outbox where company_id = tap_h.u('cA')$$), 0, 'el owner de B no lee los avisos de A');
select tap_h.act('postgres');

select * from finish();
rollback;
