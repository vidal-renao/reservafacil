-- T-06 etapa A: reasignar una reserva a otro empleado (REQ-030) y perfil público (REQ-032, REQ-007).
-- reassign_booking: solo el owner, reservas futuras y confirmadas, el destino cumple las mismas reglas que una reserva nueva
-- (activo, hace el servicio, horario, sin ausencia) y no solapa con otra. Encadena la reserva como la modificación del
-- cliente (los datos de una reserva son inmutables por trigger): la antigua pasa a 'rescheduled', nace una nueva y el
-- enlace del cliente pasa a la nueva.
begin;
select plan(47);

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
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwnerA'), 'owner-a@test.local', now()),
  (tap_h.u('uEmpA'), 'emp-a@test.local', now()),
  (tap_h.u('uOwnerB'), 'owner-b@test.local', now()),
  (tap_h.u('uCust'), 'cliente@test.local', now());
insert into public.companies (id, slug, name, address, phone) values
  (tap_h.u('cA'), 'salon-a', 'Salon A', 'Calle 1, Zürich', '+41 44 111 22 33'),
  (tap_h.u('cB'), 'salon-b', 'Salon B', null, null);
insert into public.memberships (company_id, user_id, role, active) values
  (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner', true), (tap_h.u('cA'), tap_h.u('uEmpA'), 'employee', true),
  (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner', true);
insert into public.employees (id, company_id, user_id, display_name, active, sort_order) values
  (tap_h.u('eAna'), tap_h.u('cA'), tap_h.u('uOwnerA'), 'Ana', true, 1),
  (tap_h.u('eBerta'), tap_h.u('cA'), tap_h.u('uEmpA'), 'Berta', true, 2),
  (tap_h.u('eCarla'), tap_h.u('cA'), null, 'Carla sin servicio', true, 3),
  (tap_h.u('eInact'), tap_h.u('cA'), null, 'Inactiva', false, 4),
  (tap_h.u('eBob'), tap_h.u('cB'), null, 'Bob', true, 1);
insert into public.services (id, company_id, name, duration_min, price_chf, active) values
  (tap_h.u('sCorte'), tap_h.u('cA'), 'Corte', 30, 40, true),
  (tap_h.u('sAnti'), tap_h.u('cA'), 'Antiguo', 30, null, false),
  (tap_h.u('sNadie'), tap_h.u('cA'), 'Sin empleados', 30, null, true),
  (tap_h.u('sSoloInact'), tap_h.u('cA'), 'Solo la inactiva', 30, null, true),
  (tap_h.u('sBob'), tap_h.u('cB'), 'Corte B', 30, null, true);
insert into public.employee_services (company_id, employee_id, service_id) values
  (tap_h.u('cA'), tap_h.u('eAna'), tap_h.u('sCorte')),
  (tap_h.u('cA'), tap_h.u('eBerta'), tap_h.u('sCorte')),
  (tap_h.u('cA'), tap_h.u('eInact'), tap_h.u('sCorte')),
  (tap_h.u('cA'), tap_h.u('eInact'), tap_h.u('sSoloInact')),
  (tap_h.u('cA'), tap_h.u('eAna'), tap_h.u('sAnti')),
  (tap_h.u('cB'), tap_h.u('eBob'), tap_h.u('sBob'));
-- Todas trabajan los lunes de 09:00 a 12:00.
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select tap_h.u('cA'), tap_h.u(e), 1, 540, 720 from unnest(array['eAna', 'eBerta', 'eInact', 'eCarla']) e;
insert into public.customers (id, company_id, name, email) values (tap_h.u('c1'), tap_h.u('cA'), 'Cliente Uno', 'uno@test.local');

-- Lunes dentro del horizonte (los cambios de hora caen en domingo, así que un lunes no es ambiguo).
create temp table k as
select ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '21 days')::date + time '10:00') at time zone 'Europe/Zurich' as t10,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '21 days')::date + time '11:00') at time zone 'Europe/Zurich' as t11,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '14 days')::date + time '09:00') at time zone 'Europe/Zurich' as w9;
grant select on k to public;

insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, status, source, cancelled_at) values
  (tap_h.u('b1'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t10, t10 + interval '30 minutes') from k), 'confirmed', 'internal', null),
  (tap_h.u('b2'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(t10, t10 + interval '30 minutes') from k), 'confirmed', 'internal', null),
  (tap_h.u('b3'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t11, t11 + interval '30 minutes') from k), 'confirmed', 'internal', null),
  (tap_h.u('b4'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t10 + interval '30 minutes', t10 + interval '60 minutes') from k), 'cancelled', 'internal', now()),
  (tap_h.u('b5'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '30 minutes'), 'confirmed', 'internal', null),
  (tap_h.u('b6'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(w9, w9 + interval '30 minutes') from k), 'confirmed', 'internal', null),
  (tap_h.u('b7'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t10 + interval '90 minutes', t10 + interval '120 minutes') from k), 'confirmed', 'internal', null);
-- Berta está ausente a las 09:00 de ese lunes (b6 no se puede pasar a ella).
insert into public.absences (company_id, employee_id, period)
select tap_h.u('cA'), tap_h.u('eBerta'), tstzrange(w9, w9 + interval '1 hour') from k;
-- b3 tiene un enlace de cliente: debe pasar a la reserva nueva.
insert into private.booking_tokens (token_hash, booking_id, expires_at)
values (sha256(convert_to('token-b3', 'UTF8')), tap_h.u('b3'), (select t11 + interval '30 minutes' from k));

create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Permisos de las funciones (se comprueban con has_function_privilege: ejecutar sin permiso tumba el PostgreSQL local).
select is(
  (select count(*)::int from unnest(array['public.reassign_booking(uuid,uuid)']) f
    where has_function_privilege('authenticated', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('service_role', f, 'EXECUTE')),
  1, 'reassign_booking: solo authenticated');
select is(
  (select count(*)::int from unnest(array['public.get_public_profile(text)']) f
    where has_function_privilege('service_role', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE')),
  1, 'get_public_profile: solo service_role (la aplicación no entrega la clave anónima al navegador)');
select is((select count(*)::int from pg_proc where oid in ('public.reassign_booking(uuid,uuid)'::regprocedure, 'public.get_public_profile(text)'::regprocedure) and prosecdef and proconfig @> array['search_path=""']), 2, 'SECURITY DEFINER con search_path vacío');

-- Casos de reassign_booking ----------------------------------------------------------------------------------------
select tap_h.act('uOwnerA');
insert into r values ('ok', public.reassign_booking(tap_h.u('b3'), tap_h.u('eBerta')));
insert into r values ('old', public.reassign_booking(tap_h.u('b3'), tap_h.u('eBerta')));
insert into r values ('same', public.reassign_booking(tap_h.u('b7'), tap_h.u('eAna')));
insert into r values ('taken', public.reassign_booking(tap_h.u('b1'), tap_h.u('eBerta')));
insert into r values ('absent', public.reassign_booking(tap_h.u('b6'), tap_h.u('eBerta')));
insert into r values ('noservice', public.reassign_booking(tap_h.u('b7'), tap_h.u('eCarla')));
insert into r values ('inactive', public.reassign_booking(tap_h.u('b7'), tap_h.u('eInact')));
insert into r values ('othercompany', public.reassign_booking(tap_h.u('b7'), tap_h.u('eBob')));
insert into r values ('cancelled', public.reassign_booking(tap_h.u('b4'), tap_h.u('eBerta')));
insert into r values ('past', public.reassign_booking(tap_h.u('b5'), tap_h.u('eBerta')));
insert into r values ('unknown', public.reassign_booking(gen_random_uuid(), tap_h.u('eBerta')));
insert into r values ('nulls', public.reassign_booking(null, null));
insert into r values ('nullemp', public.reassign_booking(tap_h.u('b7'), null));
select tap_h.act('uOwnerB');
insert into r values ('foreignowner', public.reassign_booking(tap_h.u('b7'), tap_h.u('eBob')));
insert into r values ('foreignowner2', public.reassign_booking(tap_h.u('b7'), tap_h.u('eBerta')));
select tap_h.act('uEmpA');
insert into r values ('employee', public.reassign_booking(tap_h.u('b7'), tap_h.u('eBerta')));
select tap_h.act('uCust');
insert into r values ('customer', public.reassign_booking(tap_h.u('b7'), tap_h.u('eBerta')));
select tap_h.act('postgres');

create temp table n as select (v->>'booking_id')::uuid as id from r where k = 'ok';
select is((select v->>'ok' from r where k = 'ok'), 'true', 'el owner reasigna una reserva futura a un empleado libre');
select is((select employee_id from public.bookings where id = (select id from n)), tap_h.u('eBerta'), 'la reserva nueva es de Berta');
select is((select status from public.bookings where id = tap_h.u('b3')), 'rescheduled', 'la antigua queda como reprogramada');
select is((select customer_id from public.bookings where id = (select id from n)), tap_h.u('c1'), 'el cliente no cambia');
select is((select service_id from public.bookings where id = (select id from n)), tap_h.u('sCorte'), 'el servicio no cambia');
select is((select period from public.bookings where id = (select id from n)), (select period from public.bookings where id = tap_h.u('b3')), 'la hora no cambia');
select is((select status from public.bookings where id = (select id from n)), 'confirmed', 'la nueva está confirmada');
select is((select rescheduled_from_id from public.bookings where id = (select id from n)), tap_h.u('b3'), 'enlazada con la antigua');
select is((select source from public.bookings where id = (select id from n)), 'internal', 'conserva el origen');
select is((select booking_id from private.booking_tokens where token_hash = sha256(convert_to('token-b3', 'UTF8'))), (select id from n), 'el enlace del cliente pasa a la reserva nueva');
select is((select count(*)::int from private.booking_tokens where booking_id in (tap_h.u('b3'), (select id from n))), 1, 'un solo enlace en la cadena');
select is((select count(*)::int from public.audit_log where action = 'booking.reassigned' and entity_id = (select id from n)), 1, 'queda auditada');
select is((select v->>'changed' from r where k = 'same'), 'false', 'reasignar al mismo empleado no cambia nada');
select is((select count(*)::int from public.audit_log where action = 'booking.reassigned' and entity_id = tap_h.u('b7')), 0, '...y no se audita');

select is((select v->>'code' from r where k = 'taken'), 'slot_taken', 'el destino ya tiene una reserva a esa hora');
select is((select v->>'code' from r where k = 'absent'), 'absent', 'el destino está ausente');
select is((select v->>'code' from r where k = 'noservice'), 'employee_unavailable', 'el destino no hace el servicio');
select is((select v->>'code' from r where k = 'inactive'), 'employee_unavailable', 'el destino está dado de baja');
select is((select v->>'code' from r where k = 'othercompany'), 'employee_unavailable', 'el destino es de otra empresa');
select is((select v->>'code' from r where k = 'cancelled'), 'not_modifiable', 'una reserva cancelada no se reasigna');
select is((select v->>'code' from r where k = 'past'), 'not_modifiable', 'una reserva pasada no se reasigna');
select is((select v->>'code' from r where k = 'old'), 'not_modifiable', 'la reserva antigua de una cadena no se reasigna otra vez');
select is((select v->>'code' from r where k = 'unknown'), 'not_found', 'reserva inexistente');
select is((select v->>'code' from r where k = 'nulls'), 'invalid_input', 'argumentos nulos');
select is((select v->>'code' from r where k = 'nullemp'), 'invalid_input', 'empleado nulo');
select is((select v->>'code' from r where k = 'foreignowner'), 'not_found', 'el owner de otra empresa no ve la reserva');
select is((select v->>'code' from r where k = 'foreignowner2'), 'not_found', '...ni con un empleado de la reserva como destino');
select is((select v->>'code' from r where k = 'employee'), 'forbidden', 'un empleado no reasigna');
select is((select v->>'code' from r where k = 'customer'), 'not_found', 'un cliente no reasigna');
select is((select count(*)::int from public.bookings where id in (tap_h.u('b1'), tap_h.u('b6'), tap_h.u('b7')) and status = 'confirmed' and employee_id = tap_h.u('eAna')), 3, 'las llamadas rechazadas no movieron nada');
select is((select count(*)::int from public.bookings where rescheduled_from_id is not null), 1, 'solo existe la cadena de la reasignación válida');

-- Revisión (A-02, A-03): la reasignación valida con la duración REAL de la reserva y no exige que el servicio siga activo.
create temp table k2 as
select ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '09:00') at time zone 'Europe/Zurich' as m9,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '10:00') at time zone 'Europe/Zurich' as m10,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '10:45') at time zone 'Europe/Zurich' as m1045,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '11:15') at time zone 'Europe/Zurich' as m1115,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '11:30') at time zone 'Europe/Zurich' as m1130,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '12:00') at time zone 'Europe/Zurich' as m12;
grant select on k2 to public;
insert into public.employee_services (company_id, employee_id, service_id) values (tap_h.u('cA'), tap_h.u('eBerta'), tap_h.u('sAnti'));
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  -- r1: 11:30-12:00 (30 min); luego el servicio pasa a 60 min y no cabría con la duración actual
  (tap_h.u('r1'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(m1130, m12) from k2)),
  -- r2: 10:00-11:00 (60 min); el servicio vuelve a 30 min y Berta está ausente de 10:45 a 11:15
  (tap_h.u('r2'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(m10, m10 + interval '60 minutes') from k2)),
  -- r3: servicio desactivado
  (tap_h.u('r3'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sAnti'), (select tstzrange(m9, m9 + interval '30 minutes') from k2)),
  -- r4: en curso (empezó hace 10 minutos)
  (tap_h.u('r4'), tap_h.u('cA'), tap_h.u('c1'), tap_h.u('eAna'), tap_h.u('sCorte'), tstzrange(now() - interval '10 minutes', now() + interval '20 minutes'));
insert into public.absences (company_id, employee_id, period) select tap_h.u('cA'), tap_h.u('eBerta'), tstzrange(m1045, m1115) from k2;

update public.services set duration_min = 60 where id = tap_h.u('sCorte');
select tap_h.act('uOwnerA');
insert into r values ('dur_up', public.reassign_booking(tap_h.u('r1'), tap_h.u('eBerta')));
select tap_h.act('postgres');
update public.services set duration_min = 30 where id = tap_h.u('sCorte');
select tap_h.act('uOwnerA');
insert into r values ('dur_down', public.reassign_booking(tap_h.u('r2'), tap_h.u('eBerta')));
insert into r values ('inactive_service', public.reassign_booking(tap_h.u('r3'), tap_h.u('eBerta')));
insert into r values ('in_progress', public.reassign_booking(tap_h.u('r4'), tap_h.u('eBerta')));
select tap_h.act('postgres');

select is((select v->>'ok' from r where k = 'dur_up'), 'true', 'duración del servicio ampliada después: la reserva de 30 min sigue pudiéndose reasignar');
select is((select v->>'code' from r where k = 'dur_down'), 'absent', 'duración reducida después: se valida la reserva de 60 min real contra la ausencia');
select is((select v->>'ok' from r where k = 'inactive_service'), 'true', 'una reserva de un servicio desactivado se puede reasignar');
select is((select v->>'code' from r where k = 'in_progress'), 'not_modifiable', 'una reserva ya empezada no se reasigna');

-- Un servicio cuyo único empleado tiene la membresía inactiva no aparece en el perfil público.
insert into auth.users (id, email, email_confirmed_at) values (tap_h.u('uGone'), 'gone@test.local', now());
insert into public.memberships (company_id, user_id, role, active) values (tap_h.u('cA'), tap_h.u('uGone'), 'employee', false);
insert into public.employees (id, company_id, user_id, display_name, active) values (tap_h.u('eGone'), tap_h.u('cA'), tap_h.u('uGone'), 'Membresía inactiva', true);
insert into public.services (id, company_id, name, duration_min, active) values (tap_h.u('sGone'), tap_h.u('cA'), 'Solo membresía inactiva', 30, true);
insert into public.employee_services (company_id, employee_id, service_id) values (tap_h.u('cA'), tap_h.u('eGone'), tap_h.u('sGone'));

-- Perfil público ---------------------------------------------------------------------------------------------------
create temp table p as select public.get_public_profile('salon-a') as v, public.get_public_profile('no-existe') as missing, public.get_public_profile(null) as nul;
select is((select v->>'ok' from p), 'true', 'perfil de una empresa existente');
select is((select v->'company'->>'name' from p), 'Salon A', 'nombre');
select is((select v->'company'->>'address' from p), 'Calle 1, Zürich', 'dirección');
select is((select v->'company'->>'phone' from p), '+41 44 111 22 33', 'teléfono');
select is((select jsonb_agg(s->>'name') from p, jsonb_array_elements(v->'services') s), '["Corte"]'::jsonb, 'solo los servicios activos con al menos un empleado disponible');
select is((select (v->'services'->0->>'price_chf')::numeric from p), 40::numeric, 'precio informativo');
select is((select array_agg(key order by key) from p, jsonb_object_keys(v->'company') key), array['address', 'name', 'phone', 'whatsapp_phone'], 'la empresa no expone identificadores ni ajustes internos');
select is((select missing->>'code' from p), 'not_found', 'slug inexistente');
select is((select nul->>'code' from p), 'not_found', 'slug nulo');

select * from finish();
rollback;
