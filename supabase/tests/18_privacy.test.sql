-- T-09 etapa A: derechos sobre los datos (REQ-029) y retención.
--  · export_customer_data / anonymize_customer: el owner, sobre una persona de SU empresa
--  · export_my_data / anonymize_my_data: el cliente con cuenta, sobre sus datos en una empresa
--  · anonimizar conserva las reservas y la auditoría, borra el contacto, los enlaces, los avisos y los SMS simulados, y hace
--    irresoluble al actor (private.actor_refs)
--  · apply_retention: anonimiza lo caducado y purga la cola vieja
begin;
select plan(94);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.act(who text) returns void language plpgsql as $$
begin
  execute 'reset role';
  if who = 'postgres' then
    return;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwnerA'), 'owner-a@test.local', now()), (tap_h.u('uEmpA'), 'emp-a@test.local', now()), (tap_h.u('uOwnerB'), 'owner-b@test.local', now()),
  (tap_h.u('uP'), 'p@test.local', now()), (tap_h.u('uU'), 'u@test.local', null), (tap_h.u('uQ'), 'q@test.local', now());
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner'), (tap_h.u('cA'), tap_h.u('uEmpA'), 'employee'), (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner');
insert into public.employees (id, company_id, user_id, display_name) values
  (tap_h.u('eA'), tap_h.u('cA'), tap_h.u('uOwnerA'), 'Ana'), (tap_h.u('eB'), tap_h.u('cB'), null, 'Bob');
insert into public.services (id, company_id, name, duration_min) values (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);

-- La persona P tiene tres fichas en A (dos de invitado y una de cuenta) y otra en B; Q es otra persona.
insert into public.customers (id, company_id, user_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source, created_at) values
  (tap_h.u('f1a'), tap_h.u('cA'), null, 'Pia Invitada', 'P@Test.local', null, false, null, null, now() - interval '5 days'),
  (tap_h.u('f1b'), tap_h.u('cA'), null, 'Pia Telefono', 'p@test.local', '+41791110001', true, now(), 'customer', now() - interval '5 days'),
  (tap_h.u('f1c'), tap_h.u('cA'), tap_h.u('uP'), 'Pia Cuenta', 'p@test.local', null, false, null, null, now() - interval '5 days'),
  (tap_h.u('f2'), tap_h.u('cA'), null, 'Quentin', 'q@test.local', '+41791110002', true, now(), 'customer', now() - interval '5 days'),
  (tap_h.u('g1'), tap_h.u('cB'), null, 'Pia en B', 'p@test.local', '+41791110001', true, now(), 'customer', now() - interval '5 days');

insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('bPast'), tap_h.u('cA'), tap_h.u('f1a'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '3 days', now() - interval '3 days' + interval '30 minutes'), now() - interval '5 days'),
  (tap_h.u('bFut'), tap_h.u('cA'), tap_h.u('f1b'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '10 days', now() + interval '10 days' + interval '30 minutes'), now() - interval '5 days'),
  (tap_h.u('bQ'), tap_h.u('cA'), tap_h.u('f2'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '11 days', now() + interval '11 days' + interval '30 minutes'), now() - interval '5 days'),
  (tap_h.u('bB'), tap_h.u('cB'), tap_h.u('g1'), tap_h.u('eB'), tap_h.u('sB'), tstzrange(now() + interval '12 days', now() + interval '12 days' + interval '30 minutes'), now() - interval '5 days');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, status, cancelled_at, cancelled_by_ref, created_at) values
  (tap_h.u('bCanc'), tap_h.u('cA'), tap_h.u('f1b'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '20 days', now() + interval '20 days' + interval '30 minutes'), 'cancelled', now(), private.actor_ref_for_customer(tap_h.u('f1b')), now() - interval '5 days');
insert into private.booking_tokens (token_hash, booking_id, expires_at) values
  (sha256(convert_to('tok-past', 'UTF8')), tap_h.u('bPast'), now() - interval '3 days' + interval '30 minutes'),
  (sha256(convert_to('tok-fut', 'UTF8')), tap_h.u('bFut'), now() + interval '10 days' + interval '30 minutes'),
  (sha256(convert_to('tok-q', 'UTF8')), tap_h.u('bQ'), now() + interval '11 days' + interval '30 minutes');
-- El actor de la cancelación es la ficha f1b (referencia opaca) y consta en la auditoría.
select private.audit_write(tap_h.u('cA'), private.actor_ref_for_customer(tap_h.u('f1b')), 'booking.cancelled', 'booking', tap_h.u('bCanc'));
select private.actor_ref_for_customer(tap_h.u('f2'));
-- Un SMS simulado de la persona P.
insert into private.sms_simulated (outbox_id, to_phone, body) select o.id, '+41791110001', 'Texto del SMS de Pia' from public.notification_outbox o where o.booking_id = tap_h.u('bFut') and o.channel = 'sms';
insert into private.sms_simulated (outbox_id, to_phone, body) select o.id, '+41791110002', 'Texto de Quentin' from public.notification_outbox o where o.booking_id = tap_h.u('bQ') and o.channel = 'sms';

create temp table r (k text primary key, v jsonb);
grant all on r to public;
create function pg_temp.fichas(p text) returns text language sql as $$
  select coalesce(string_agg(name || '|' || coalesce(email::text, '-') || '|' || coalesce(phone, '-') || '|' || (anonymized_at is not null)::text, ';' order by id), '') from public.customers where id = tap_h.u(p)
$$;

-- Permisos ---------------------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from unnest(array['public.export_customer_data(uuid,uuid)', 'public.anonymize_customer(uuid,uuid)', 'public.list_customer_people(uuid,text)',
      'public.export_my_data(uuid)', 'public.anonymize_my_data(uuid)', 'public.my_customer_companies()']) f
    where has_function_privilege('authenticated', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('service_role', f, 'EXECUTE')),
  6, 'las seis funciones: solo authenticated');
select is((select count(*)::int from pg_proc where oid in ('public.export_customer_data(uuid,uuid)'::regprocedure, 'public.anonymize_customer(uuid,uuid)'::regprocedure, 'public.list_customer_people(uuid,text)'::regprocedure,
    'public.export_my_data(uuid)'::regprocedure, 'public.anonymize_my_data(uuid)'::regprocedure, 'public.my_customer_companies()'::regprocedure, 'private.apply_retention(timestamptz)'::regprocedure)
  and prosecdef and proconfig @> array['search_path=""']), 7, 'SECURITY DEFINER con search_path vacío');
select is((select count(*)::int from cron.job where jobname = 'apply_retention' and command ilike '%apply_retention%'), 1, 'pg_cron aplica la retención');

-- Exportar (owner) ------------------------------------------------------------------------------------------------------------
select tap_h.act('uOwnerA');
insert into r values ('x_ok', public.export_customer_data(tap_h.u('cA'), tap_h.u('f1a')));
insert into r values ('x_people', public.list_customer_people(tap_h.u('cA'), null));
insert into r values ('x_search', public.list_customer_people(tap_h.u('cA'), 'quen'));
select tap_h.act('uEmpA');
insert into r values ('x_emp', public.export_customer_data(tap_h.u('cA'), tap_h.u('f1a')));
insert into r values ('x_emp_list', public.list_customer_people(tap_h.u('cA'), null));
select tap_h.act('uOwnerB');
insert into r values ('x_foreign', public.export_customer_data(tap_h.u('cA'), tap_h.u('f1a')));
insert into r values ('x_foreign2', public.export_customer_data(tap_h.u('cB'), tap_h.u('f1a')));
insert into r values ('x_foreign_anon', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('uP');
insert into r values ('x_customer', public.export_customer_data(tap_h.u('cA'), tap_h.u('f1a')));
insert into r values ('x_customer_anon', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'x_ok'), 'true', 'el owner exporta los datos de una persona de su empresa');
select is((select jsonb_array_length(v->'customers') from r where k = 'x_ok'), 3, 'las tres fichas de la misma persona (mismo email, sin distinguir mayúsculas, y la de cuenta)');
select is((select jsonb_array_length(v->'bookings') from r where k = 'x_ok'), 3, 'sus tres reservas (pasada, futura y cancelada), no las de otra persona ni las de otra empresa');
select is((select array_agg(distinct key order by key) from r, jsonb_array_elements(v->'bookings') b, jsonb_object_keys(b) key where k = 'x_ok'), array['cancelled_at', 'created_at', 'employee', 'end', 'id', 'service', 'source', 'start', 'status']::text[] , 'cada reserva trae solo sus datos (sin identificadores internos de enlaces)');
select is((select v->'messages'->0->>'body' from r where k = 'x_ok'), 'Texto del SMS de Pia', 'incluye los SMS guardados');
select is((select v->>'exported_at' is not null from r where k = 'x_ok'), true, 'con la fecha de la exportación');
select is((select position('Texto de Quentin' in v::text) from r where k = 'x_ok'), 0, 'ni los SMS guardados de otra persona de la misma empresa');
select is((select count(*)::int from private.sms_simulated where body = 'Texto de Quentin'), 1, '...que existen (la prueba anterior no es vacía)');
select is((select position(encode(sha256(convert_to('tok-fut', 'UTF8')), 'hex') in v::text) + position('token' in v::text) from r where k = 'x_ok'), 0, 'no incluye enlaces personales (ni su huella ni ningún campo de token)');
select is((select count(*)::int from r, jsonb_array_elements(v->'customers') c where k = 'x_ok' and c->>'email' ilike 'q@%'), 0, 'ni los datos de otra persona');
select cmp_ok((select count(*)::int from public.audit_log where action = 'customer.exported' and company_id = tap_h.u('cA') and actor_ref is not null), '>=', 1, 'cada exportación queda en la auditoría, atribuida al owner por su referencia opaca');
select is((select v->>'code' from r where k = 'x_emp'), 'forbidden', 'un empleado no exporta');
select is((select v->>'code' from r where k = 'x_foreign'), 'not_found', 'el owner de otra empresa no ve la empresa A');
select is((select v->>'code' from r where k = 'x_foreign2'), 'not_found', '...ni exporta una ficha de A diciendo que es de B');
select is((select v->>'code' from r where k = 'x_foreign_anon'), 'not_found', '...ni anonimiza');
select is((select v->>'code' from r where k = 'x_customer'), 'not_found', 'un cliente no usa la función del owner');
select is((select v->>'code' from r where k = 'x_customer_anon'), 'not_found', '...ni anonimiza con ella');
select is((select jsonb_array_length(v->'people') from r where k = 'x_people'), 2, 'la lista agrupa las fichas de una persona: P y Q');
select is((select (p->>'bookings')::int from r, jsonb_array_elements(v->'people') p where k = 'x_people' and p->>'name' like 'Pia%'), 3, '...con la suma de sus reservas');
select is((select jsonb_array_length(v->'people') from r where k = 'x_search'), 1, 'la búsqueda filtra');
select is((select v->>'code' from r where k = 'x_emp_list'), 'forbidden', 'un empleado no lista a los clientes de la empresa');

-- Anonimizar (owner): con reservas futuras o avisos pendientes se pide resolverlas antes -----------------------------------------------
select tap_h.act('uOwnerA');
insert into r values ('a_future', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'a_future'), 'has_future_bookings', 'con una reserva futura confirmada no se anonimiza: antes hay que cancelarla');
select is(pg_temp.fichas('f1b'), 'Pia Telefono|p@test.local|+41791110001|false', '...y no se toca nada');
update public.bookings set status = 'cancelled', cancelled_at = now() where id = tap_h.u('bFut');
select tap_h.act('uOwnerA');
insert into r values ('a_pending', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'a_pending'), 'notifications_pending', 'con avisos sin enviar (la cancelación) tampoco: el cliente debe recibirlos primero');
update public.notification_outbox set status = 'sent', sent_at = now() where booking_id in (select id from public.bookings where customer_id in (tap_h.u('f1a'), tap_h.u('f1b'), tap_h.u('f1c')));

create temp table before_counts as select
  (select count(*)::int from public.bookings where company_id = tap_h.u('cA')) as bookings,
  (select count(*)::int from public.audit_log where company_id = tap_h.u('cA')) as audit;
select tap_h.act('uOwnerA');
insert into r values ('a_ok', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'a_ok'), 'true', 'sin reservas futuras ni avisos pendientes se anonimiza');
select is((select (v->>'anonymized')::int from r where k = 'a_ok'), 3, 'las tres fichas de la persona');
select is(pg_temp.fichas('f1a') || ' / ' || pg_temp.fichas('f1b') || ' / ' || pg_temp.fichas('f1c'),
  '[eliminado]|-|-|true / [eliminado]|-|-|true / [eliminado]|-|-|true', 'sin nombre, email ni teléfono');
select is((select sms_consent::text || ':' || coalesce(sms_consent_at::text, '-') || ':' || coalesce(sms_consent_source, '-') || ':' || coalesce(user_id::text, '-') from public.customers where id = tap_h.u('f1b')), 'false:-:-:-', 'sin consentimiento de SMS ni cuenta asociada');
select is((select user_id from public.customers where id = tap_h.u('f1c')), null, 'la ficha de cuenta se desliga de la cuenta');
select is(pg_temp.fichas('f2'), 'Quentin|q@test.local|+41791110002|false', 'la otra persona no cambia');
select is((select name || '|' || coalesce(email::text, '-') from public.customers where id = tap_h.u('g1')), 'Pia en B|p@test.local', 'la ficha del mismo email en OTRA empresa no cambia');
select is((select bookings from before_counts), (select count(*)::int from public.bookings where company_id = tap_h.u('cA')), 'las reservas se conservan (historial anónimo)');
select is((select count(*)::int from public.bookings where customer_id in (tap_h.u('f1a'), tap_h.u('f1b'), tap_h.u('f1c')) and status = 'cancelled'), 2, '...con su estado');
select is((select count(*)::int from private.booking_tokens where booking_id in (tap_h.u('bPast'), tap_h.u('bFut'), tap_h.u('bCanc'))), 0, 'los enlaces personales de esas reservas dejan de funcionar');
select is((select count(*)::int from private.booking_tokens where booking_id = tap_h.u('bQ')), 1, '...los de otra persona no');
select is((select count(*)::int from public.notification_outbox where booking_id in (tap_h.u('bPast'), tap_h.u('bFut'), tap_h.u('bCanc'))), 0, 'se borran sus avisos');
select is((select count(*)::int from private.sms_simulated where body = 'Texto del SMS de Pia'), 0, '...y sus SMS guardados');
select is((select count(*)::int from private.actor_refs where customer_id in (tap_h.u('f1a'), tap_h.u('f1b'), tap_h.u('f1c'))), 0, 'su identificador de actor deja de ser resoluble');
select is((select count(*)::int from private.actor_refs where customer_id = tap_h.u('f2')), 1, '...el de otra persona no');
select is((select count(*)::int from public.audit_log where entity_id = tap_h.u('bCanc') and action = 'booking.cancelled' and actor_ref is not null), 1, 'la auditoría queda intacta, con su identificador opaco');
select is((select count(*)::int from public.bookings where id = tap_h.u('bCanc') and cancelled_by_ref is not null), 1, '...y la reserva sigue indicando que alguien (irresoluble) la canceló');
select is((select count(*)::int from public.audit_log where company_id = tap_h.u('cA')), (select audit + 1 from before_counts), 'solo se añadió el registro de la propia anonimización');
select is((select count(*)::int from public.audit_log where action = 'customer.anonymized' and company_id = tap_h.u('cA') and actor_ref is not null), 1, '...atribuido al owner por su referencia opaca');
select is((select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'audit_log'), 'id,company_id,actor_ref,action,entity,entity_id,at', 'la auditoría no tiene columnas de texto libre: solo referencias opacas (REQ-027)');
select is((select count(*)::int from public.audit_log where action like 'customer.%' and company_id = tap_h.u('cA') and (entity <> 'customer' or actor_ref::text !~ '^[0-9a-f-]{36}$' and actor_ref is not null)), 0, '...y los registros de clientes solo llevan la entidad y una referencia opaca');
select tap_h.act('uOwnerA');
insert into r values ('a_again', public.anonymize_customer(tap_h.u('cA'), tap_h.u('f1a')));
insert into r values ('x_after', public.export_customer_data(tap_h.u('cA'), tap_h.u('f1a')));
select tap_h.act('postgres');
select is((select v->>'ok' || ':' || (v->>'anonymized') from r where k = 'a_again'), 'true:0', 'anonimizar otra vez es inocuo');
select is((select c->>'name' || '|' || coalesce(c->>'email', '-') from r, jsonb_array_elements(v->'customers') c where k = 'x_after' limit 1), '[eliminado]|-', 'y exportar después ya no devuelve datos personales');

-- El propio cliente (con cuenta) -----------------------------------------------------------------------------------------------------
insert into public.customers (id, company_id, user_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source) values
  (tap_h.u('h1'), tap_h.u('cA'), null, 'Quirin Invitado', 'q@test.local', null, false, null, null);
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('bH'), tap_h.u('cA'), tap_h.u('h1'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '30 minutes'), now() - interval '4 days');
update public.bookings set status = 'cancelled', cancelled_at = now() where id = tap_h.u('bQ');
update public.notification_outbox set status = 'sent', sent_at = now() where booking_id in (tap_h.u('bQ'), tap_h.u('bH'));
select tap_h.act('uQ');
insert into r values ('m_companies', public.my_customer_companies());
insert into r values ('m_export', public.export_my_data(tap_h.u('cA')));
insert into r values ('m_export_b', public.export_my_data(tap_h.u('cB')));
select tap_h.act('postgres');
-- Una ficha con el email de la cuenta SIN verificar: existe, pero esa cuenta no puede reclamarla.
insert into public.customers (id, company_id, name, email) values (tap_h.u('u1'), tap_h.u('cA'), 'Ursula Invitada', 'u@test.local');
select tap_h.act('uU');
insert into r values ('m_unverified', public.export_my_data(tap_h.u('cA')));
insert into r values ('m_unverified_anon', public.anonymize_my_data(tap_h.u('cA')));
select tap_h.act('uOwnerB');
insert into r values ('m_other', public.export_my_data(tap_h.u('cA')));
select tap_h.act('postgres');
select is((select jsonb_array_length(v) from r where k = 'm_companies'), 1, 'my_customer_companies: la empresa donde tengo fichas (por email verificado)');
select is((select v->>'ok' from r where k = 'm_export'), 'true', 'un cliente con el email verificado exporta sus datos');
select is((select jsonb_array_length(v->'customers') from r where k = 'm_export'), 2, 'sus fichas (la de Q y la de Quirin, mismo email)');
select is((select v->>'code' from r where k = 'm_export_b'), 'not_found', 'sin fichas en esa empresa: no encontrado');
select is((select v->>'code' from r where k = 'm_unverified'), 'not_found', 'una cuenta con el email SIN verificar no exporta los datos de ese email');
select is((select v->>'code' from r where k = 'm_unverified_anon'), 'not_found', '...ni anonimiza');
select is((select v->>'code' from r where k = 'm_other'), 'not_found', 'otro usuario sin fichas tampoco');
select tap_h.act('uQ');
insert into r values ('m_anon', public.anonymize_my_data(tap_h.u('cA')));
select tap_h.act('postgres');
select is((select v->>'ok' || ':' || (v->>'anonymized') from r where k = 'm_anon'), 'true:2', 'el cliente anonimiza sus datos');
select is(pg_temp.fichas('f2') || ' / ' || pg_temp.fichas('h1'), '[eliminado]|-|-|true / [eliminado]|-|-|true', '...sin nombre, email ni teléfono');
select is((select count(*)::int from private.actor_refs where customer_id = tap_h.u('f2')), 0, '...y su actor deja de ser resoluble');
select is((select count(*)::int from public.audit_log where action = 'customer.anonymized' and company_id = tap_h.u('cA') and actor_ref is null), 1, 'su propia anonimización no se atribuye a nadie');

-- Retención --------------------------------------------------------------------------------------------------------------------------------
insert into public.customers (id, company_id, name, email, phone, created_at) values
  (tap_h.u('old'), tap_h.u('cA'), 'Muy antigua', 'old@test.local', null, now() - interval '30 months'),
  (tap_h.u('mid'), tap_h.u('cA'), 'Antigua con reserva', 'mid@test.local', null, now() - interval '30 months'),
  (tap_h.u('new'), tap_h.u('cA'), 'Reciente con reserva', 'new@test.local', null, now() - interval '30 months'),
  (tap_h.u('blank'), tap_h.u('cA'), 'Sin reservas reciente', 'blank@test.local', null, now() - interval '5 days'),
  (tap_h.u('fut'), tap_h.u('cA'), 'Antigua con futura', 'fut@test.local', null, now() - interval '30 months');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('rMid'), tap_h.u('cA'), tap_h.u('mid'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '25 months', now() - interval '25 months' + interval '30 minutes'), now() - interval '26 months'),
  (tap_h.u('rNew'), tap_h.u('cA'), tap_h.u('new'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '23 months', now() - interval '23 months' + interval '30 minutes'), now() - interval '24 months'),
  (tap_h.u('rFut'), tap_h.u('cA'), tap_h.u('fut'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '5 days', now() + interval '5 days' + interval '30 minutes'), now() - interval '26 months');
update public.notification_outbox set status = 'sent', sent_at = now() where booking_id in (tap_h.u('rMid'), tap_h.u('rNew'), tap_h.u('rFut'));
insert into public.notification_outbox (company_id, booking_id, channel, kind, idempotency_key, status, created_at, sent_at) values
  (tap_h.u('cA'), tap_h.u('rNew'), 'email', 'reminder', 'viejo-100-dias', 'sent', now() - interval '100 days', now() - interval '100 days'),
  (tap_h.u('cA'), tap_h.u('rNew'), 'email', 'reminder', 'reciente-10-dias', 'sent', now() - interval '10 days', now() - interval '10 days'),
  (tap_h.u('cB'), tap_h.u('bB'), 'email', 'reminder', 'viejo-pendiente', 'pending', now() - interval '100 days', null);
select is(private.apply_retention(), 2, 'la retención anonimiza lo caducado (24 meses): la ficha sin reservas y la de la última reserva antigua');
select is(pg_temp.fichas('old'), '[eliminado]|-|-|true', 'una ficha sin reservas creada hace más de 24 meses');
select is(pg_temp.fichas('mid'), '[eliminado]|-|-|true', 'una ficha cuya última reserva terminó hace más de 24 meses');
select is(pg_temp.fichas('new'), 'Reciente con reserva|new@test.local|-|false', 'con una reserva de hace 23 meses se conserva');
select is(pg_temp.fichas('blank'), 'Sin reservas reciente|blank@test.local|-|false', 'una ficha reciente sin reservas se conserva');
select is(pg_temp.fichas('fut'), 'Antigua con futura|fut@test.local|-|false', 'con una reserva futura se conserva');
select is(private.apply_retention(), 0, 'una segunda pasada no encuentra nada');
select is((select count(*)::int from public.notification_outbox where idempotency_key = 'viejo-100-dias'), 0, 'se purgan los avisos enviados hace más de 90 días');
select is((select count(*)::int from public.notification_outbox where idempotency_key in ('reciente-10-dias', 'viejo-pendiente')), 2, '...pero no los recientes ni los pendientes');
select is((select count(*)::int from public.bookings where id in (tap_h.u('rMid'), tap_h.u('rNew'), tap_h.u('rFut'))), 3, 'la retención conserva las reservas');
select is(private.apply_retention(now() + interval '4 years'), 5, 'con el reloj 4 años después caducan también las demás (el aviso pendiente de hace 4 años ya no las retiene)');

-- Revisión independiente de T-09 ----------------------------------------------------------------------------------------------------
-- A-01: un teléfono compartido NO funde a dos personas con emails distintos.
insert into public.customers (id, company_id, name, email, phone, created_at) values
  (tap_h.u('ana'), tap_h.u('cA'), 'Ana Fija', 'ana@test.local', '+41791119999', now() - interval '5 days'),
  (tap_h.u('bea'), tap_h.u('cA'), 'Bea Fija', 'bea@test.local', '+41791119999', now() - interval '5 days'),
  (tap_h.u('cora'), tap_h.u('cA'), 'Cora Sinemail', null, '+41791119999', now() - interval '5 days');
select tap_h.act('uOwnerA');
insert into r values ('s_people', public.list_customer_people(tap_h.u('cA'), 'Fija'));
insert into r values ('s_export', public.export_customer_data(tap_h.u('cA'), tap_h.u('ana')));
insert into r values ('s_anon', public.anonymize_customer(tap_h.u('cA'), tap_h.u('ana')));
select tap_h.act('postgres');
select is((select jsonb_array_length(v->'people') from r where k = 's_people'), 2, 'A-01: la lista no une por teléfono (Ana, Bea; Cora no casa con la búsqueda)');
select is((select jsonb_array_length(v->'customers') from r where k = 's_export'), 1, 'A-01: exportar a Ana no entrega los datos de Bea');
select is(pg_temp.fichas('ana'), '[eliminado]|-|-|true', 'A-01: se anonimiza a Ana');
select is(pg_temp.fichas('bea') || ' / ' || pg_temp.fichas('cora'), 'Bea Fija|bea@test.local|+41791119999|false / Cora Sinemail|-|+41791119999|false', 'A-01: Bea y Cora, con el mismo teléfono pero otra identidad, no se tocan');

-- A-02: una ficha anonimizada no admite reservas nuevas (cierra la carrera con una reserva concurrente).
select throws_ok(
  format($f$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(now() + interval '40 days', now() + interval '40 days' + interval '30 minutes'))$f$,
    tap_h.u('cA'), tap_h.u('ana'), tap_h.u('eA'), tap_h.u('sA')),
  'P0T09', null, 'A-02: no se puede reservar a nombre de una ficha anonimizada');

-- A-04 y A-07: la retención ignora avisos atascados de reservas viejas, usa el reloj indicado y borra los intentos de límite del aviso.
insert into public.customers (id, company_id, name, email, phone, created_at) values
  (tap_h.u('stuck'), tap_h.u('cA'), 'Atascada', 'stuck@test.local', '+41791118888', now() - interval '40 months');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('rStuck'), tap_h.u('cA'), tap_h.u('stuck'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '39 months', now() - interval '39 months' + interval '30 minutes'), now() - interval '40 months');
insert into public.notification_outbox (company_id, booking_id, channel, kind, idempotency_key, status, created_at) values
  (tap_h.u('cA'), tap_h.u('rStuck'), 'sms', 'reminder', 'atascado-sms', 'pending', now() - interval '39 months');
update public.notification_outbox set status = 'pending', created_at = now() - interval '39 months' where booking_id = tap_h.u('rStuck');
alter table private.rate_limit_hits add column if not exists outbox_id uuid;
insert into private.rate_limit_hits (scope, key_hash, outbox_id)
  select 'sms', sha256(convert_to('sms:+41791118888', 'UTF8')), o.id from public.notification_outbox o where o.idempotency_key = 'atascado-sms';
select is(private.apply_retention(), 1, 'A-04: una ficha con avisos sin enviar de hace más de 24 meses (atascados) también caduca');
select is(pg_temp.fichas('stuck'), '[eliminado]|-|-|true', '...y queda anonimizada');
select is((select count(*)::int from private.rate_limit_hits where key_hash = sha256(convert_to('sms:+41791118888', 'UTF8'))), 0, 'A-07: se borran los intentos de límite ligados a sus avisos');
select cmp_ok((select anonymized_at from public.customers where id = tap_h.u('stuck')), '<', now() + interval '1 day', 'A-04: con el reloj real, la fecha de anonimización es la actual');
select ok(private.apply_retention(now() + interval '5 years') >= 1, '...la retención con el reloj adelantado anonimiza más fichas');
select cmp_ok((select count(*)::int from public.customers where anonymized_at > now() + interval '4 years 6 months'), '>=', 1, '...y con el reloj adelantado, esa fecha lo refleja');

-- Mutaciones que la revisión señaló: estado «sending», límite exacto de 24 meses y auditoría del propio cliente.
insert into public.customers (id, company_id, name, email, created_at) values
  (tap_h.u('lim1'), tap_h.u('cA'), 'Limite justo', 'lim1@test.local', now() - interval '24 months' + interval '1 hour'),
  (tap_h.u('lim2'), tap_h.u('cA'), 'Limite pasado', 'lim2@test.local', now() - interval '24 months' - interval '1 hour'),
  (tap_h.u('snd'), tap_h.u('cA'), 'Enviando', 'snd@test.local', now() - interval '1 day');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at) values
  (tap_h.u('rSnd'), tap_h.u('cA'), tap_h.u('snd'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '1 day', now() - interval '1 day' + interval '30 minutes'), now() - interval '2 days');
update public.notification_outbox set status = 'sending' where booking_id = tap_h.u('rSnd');
select tap_h.act('uOwnerA');
insert into r values ('sending', public.anonymize_customer(tap_h.u('cA'), tap_h.u('snd')));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'sending'), 'notifications_pending', 'un aviso en envío (sending) también impide anonimizar');
select is(private.apply_retention(), 1, 'límite de retención: 24 meses menos una hora se conserva y 24 meses más una hora caduca');
select is(pg_temp.fichas('lim1'), 'Limite justo|lim1@test.local|-|false', '...la que está justo dentro del plazo se conserva');
select is(pg_temp.fichas('lim2'), '[eliminado]|-|-|true', '...la que lo supera caduca');
select is((select count(*) filter (where actor_ref is null)::int || '/' || (count(*) > 0)::text from public.audit_log where action = 'customer.retention_anonymized' and company_id = tap_h.u('cA')), (select count(*)::int || '/true' from public.audit_log where action = 'customer.retention_anonymized' and company_id = tap_h.u('cA')), 'la retención queda en la auditoría sin atribuir a nadie');

-- La lista no muestra a quien ya está anonimizado.
select tap_h.act('uOwnerA');
insert into r values ('l_after', public.list_customer_people(tap_h.u('cA'), 'eliminado'));
select tap_h.act('postgres');
select is((select jsonb_array_length(v->'people') from r where k = 'l_after'), 0, 'la lista del owner no incluye a las personas anonimizadas');

-- Anonimizar por la vía del owner borra los intentos de límite ligados a los avisos de esa persona (no solo la retención).
insert into public.customers (id, company_id, name, email, phone) values (tap_h.u('rl'), tap_h.u('cA'), 'Rita Limite', 'rl@test.local', '+41791117777');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('bRl'), tap_h.u('cA'), tap_h.u('rl'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() - interval '9 days', now() - interval '9 days' + interval '30 minutes'));
update public.notification_outbox set status = 'sent', sent_at = now() where booking_id = tap_h.u('bRl');
insert into public.notification_outbox (company_id, booking_id, channel, kind, idempotency_key, status) values (tap_h.u('cA'), tap_h.u('bRl'), 'sms', 'reminder', 'rl-sms', 'sent');
insert into private.rate_limit_hits (scope, key_hash, outbox_id) select 'sms', sha256(convert_to('sms:+41791117777', 'UTF8')), o.id from public.notification_outbox o where o.idempotency_key = 'rl-sms';
select tap_h.act('uOwnerA');
insert into r values ('rl_anon', public.anonymize_customer(tap_h.u('cA'), tap_h.u('rl')));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'rl_anon'), 'true', 'se anonimiza a la persona con un aviso de SMS ya enviado');
select is((select count(*)::int from private.rate_limit_hits where key_hash = sha256(convert_to('sms:+41791117777', 'UTF8'))), 0, '...y su intento de límite de SMS se borra con el aviso');

-- Un fallo en una ficha no impide que la retención procese las demás.
create function pg_temp.explota() returns trigger language plpgsql as $$ begin if old.name = 'Explota' then raise exception 'falla a propósito'; end if; return new; end $$;
create trigger explota_antes before update on public.customers for each row execute function pg_temp.explota();
insert into public.customers (id, company_id, name, email, created_at) values
  (tap_h.u('bomb'), tap_h.u('cA'), 'Explota', 'bomb@test.local', now() - interval '50 months'),
  (tap_h.u('ok2'), tap_h.u('cA'), 'Normal vieja', 'ok2@test.local', now() - interval '50 months');
select is(private.apply_retention(), 1, 'la retención sigue con las demás fichas aunque una falle');
select is(pg_temp.fichas('bomb') || ' / ' || pg_temp.fichas('ok2'), 'Explota|bomb@test.local|-|false / [eliminado]|-|-|true', '...la que falla se queda tal cual y la otra caduca');
drop trigger explota_antes on public.customers;

select cmp_ok((select count(*)::int from public.audit_log where action = 'customer.exported' and company_id = tap_h.u('cA') and actor_ref is null), '>=', 1, 'la exportación del propio cliente también queda en la auditoría, sin atribuir');

select * from finish();
rollback;
