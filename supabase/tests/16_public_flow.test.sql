-- T-07 etapa A: funciones del flujo público (REQ-011, 014, 015, 033, 034, 004).
--  · el cliente con cuenta actúa sobre las reservas de invitado vinculadas por su email VERIFICADO (ADR-0004, decisión 7)
--  · get_customer_booking: una sola lectura de «mi reserva» por enlace o por cuenta
--  · get_service_staff: empleados que pueden hacer un servicio (solo nombres)
--  · available_slots_for_change / available_days_for_change: huecos para modificar, sin contar la propia reserva (REQ-033)
begin;
select plan(53);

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
  (tap_h.u('uV'), 'v@test.local', now()),
  (tap_h.u('uU'), 'u@test.local', null),
  (tap_h.u('uOther'), 'other@test.local', now()),
  (tap_h.u('uMemb'), 'memb@test.local', now());
insert into public.companies (id, slug, name, phone) values (tap_h.u('cA'), 'salon-a', 'Salon A', '+41 44 111 22 33'), (tap_h.u('cB'), 'salon-b', 'Salon B', null);
insert into public.memberships (company_id, user_id, role, active) values (tap_h.u('cA'), tap_h.u('uMemb'), 'employee', false);
insert into public.employees (id, company_id, user_id, display_name, active, sort_order) values
  (tap_h.u('eAna'), tap_h.u('cA'), null, 'Ana', true, 1),
  (tap_h.u('eBerta'), tap_h.u('cA'), null, 'Berta', true, 2),
  (tap_h.u('eInact'), tap_h.u('cA'), null, 'Inactiva', false, 3),
  (tap_h.u('eMemb'), tap_h.u('cA'), tap_h.u('uMemb'), 'Sin membresía', true, 4),
  (tap_h.u('eBob'), tap_h.u('cB'), null, 'Bob', true, 1);
insert into public.services (id, company_id, name, duration_min, active) values
  (tap_h.u('sCorte'), tap_h.u('cA'), 'Corte', 30, true),
  (tap_h.u('sLong'), tap_h.u('cA'), 'Largo', 60, true),
  (tap_h.u('sOff'), tap_h.u('cA'), 'Retirado', 30, false),
  (tap_h.u('sBob'), tap_h.u('cB'), 'Corte B', 30, true);
insert into public.employee_services (company_id, employee_id, service_id)
select tap_h.u('cA'), tap_h.u(e), tap_h.u(s) from unnest(array['eAna', 'eBerta', 'eInact', 'eMemb']) e, unnest(array['sCorte', 'sLong', 'sOff']) s;
insert into public.employee_services (company_id, employee_id, service_id) values (tap_h.u('cB'), tap_h.u('eBob'), tap_h.u('sBob'));
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select tap_h.u('cA'), tap_h.u(e), 1, 540, 720 from unnest(array['eAna', 'eBerta', 'eInact', 'eMemb']) e;

insert into public.customers (id, company_id, user_id, name, email) values
  (tap_h.u('g1'), tap_h.u('cA'), null, 'Invitada verificada', 'v@test.local'),
  (tap_h.u('g2'), tap_h.u('cA'), null, 'Invitada sin verificar', 'u@test.local'),
  (tap_h.u('g3'), tap_h.u('cA'), null, 'Invitada otra', 'someone@test.local'),
  (tap_h.u('g4'), tap_h.u('cA'), null, 'Invitada verificada 2', 'V@Test.local'),
  (tap_h.u('c5'), tap_h.u('cA'), tap_h.u('uV'), 'Cuenta vinculada', 'v@test.local');

create temp table k as
select ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '21 days')::date + time '09:00') at time zone 'Europe/Zurich' as t9,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '21 days')::date + time '10:00') at time zone 'Europe/Zurich' as t10,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '21 days')::date) as d,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '09:00') at time zone 'Europe/Zurich' as n9;
grant select on k to public;

-- Reservas (en días distintos del mismo lunes para no solapar): una por caso.
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bV1'), tap_h.u('cA'), tap_h.u('g1'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9, n9 + interval '30 minutes') from k), 'public'),
  (tap_h.u('bV2'), tap_h.u('cA'), tap_h.u('g4'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '60 minutes', n9 + interval '90 minutes') from k), 'public'),
  (tap_h.u('bU'), tap_h.u('cA'), tap_h.u('g2'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '90 minutes', n9 + interval '120 minutes') from k), 'public'),
  (tap_h.u('bG3'), tap_h.u('cA'), tap_h.u('g3'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '120 minutes', n9 + interval '150 minutes') from k), 'public'),
  (tap_h.u('bL'), tap_h.u('cA'), tap_h.u('c5'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '150 minutes', n9 + interval '180 minutes') from k), 'public'),
  -- Modificar: reserva de 60 min de Ana a las 10:00 y otra suya de 30 min a las 09:00
  (tap_h.u('bChg'), tap_h.u('cA'), tap_h.u('g1'), tap_h.u('eAna'), tap_h.u('sLong'), (select tstzrange(t10, t10 + interval '60 minutes') from k), 'public'),
  (tap_h.u('bOther'), tap_h.u('cA'), tap_h.u('g3'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t9, t9 + interval '30 minutes') from k), 'public'),
  -- Demasiado tarde (dentro de 6 h) y cancelada
  (tap_h.u('bLate'), tap_h.u('cA'), tap_h.u('g1'), tap_h.u('eAna'), tap_h.u('sCorte'), tstzrange(now() + interval '6 hours', now() + interval '6 hours 30 minutes'), 'public');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source, status, cancelled_at) values
  (tap_h.u('bCanc'), tap_h.u('cA'), tap_h.u('g1'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(t9 + interval '120 minutes', t9 + interval '150 minutes') from k), 'public', 'cancelled', now());
insert into private.booking_tokens (token_hash, booking_id, expires_at) values
  (sha256(convert_to('tok-chg', 'UTF8')), tap_h.u('bChg'), (select t10 + interval '60 minutes' from k)),
  (sha256(convert_to('tok-late', 'UTF8')), tap_h.u('bLate'), now() + interval '7 hours'),
  (sha256(convert_to('tok-canc', 'UTF8')), tap_h.u('bCanc'), (select t9 + interval '150 minutes' from k)),
  (sha256(convert_to('tok-expired', 'UTF8')), tap_h.u('bOther'), now() - interval '1 minute');

create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Permisos (has_function_privilege: ejecutar sin permiso tumba el PostgreSQL local) --------------------------------------
select is(
  (select count(*)::int from unnest(array[
      'public.get_customer_booking(text,uuid,uuid)', 'public.get_service_staff(text,uuid)',
      'public.available_slots_for_change(text,uuid,uuid,uuid,date)', 'public.available_days_for_change(text,uuid,uuid,uuid,date,date)']) f
    where has_function_privilege('service_role', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE')),
  4, 'las cuatro funciones nuevas: solo service_role');
select is((select count(*)::int from pg_proc where oid in (
    'public.get_customer_booking(text,uuid,uuid)'::regprocedure, 'public.get_service_staff(text,uuid)'::regprocedure,
    'public.available_slots_for_change(text,uuid,uuid,uuid,date)'::regprocedure, 'public.available_days_for_change(text,uuid,uuid,uuid,date,date)'::regprocedure)
  and prosecdef and proconfig @> array['search_path=""']), 4, 'SECURITY DEFINER con search_path vacío');
select is(has_function_privilege('authenticated', 'public.my_bookings()', 'EXECUTE') and not has_function_privilege('anon', 'public.my_bookings()', 'EXECUTE') and not has_function_privilege('service_role', 'public.my_bookings()', 'EXECUTE'), true, 'my_bookings sigue siendo solo de authenticated');
select is(has_function_privilege('anon', 'public.get_booking_by_token(text)', 'EXECUTE') or has_function_privilege('authenticated', 'public.get_booking_by_token(text)', 'EXECUTE'), false, 'get_booking_by_token sigue siendo solo de service_role');

-- Cuenta + email verificado (ADR-0004, decisión 7) ----------------------------------------------------------------------
insert into r values ('v_cancel', public.cancel_as_customer(null, tap_h.u('uV'), tap_h.u('bV1')));
insert into r values ('v_cancel_case', public.cancel_as_customer(null, tap_h.u('uV'), tap_h.u('bV2')));
insert into r values ('u_cancel', public.cancel_as_customer(null, tap_h.u('uU'), tap_h.u('bU')));
insert into r values ('o_cancel', public.cancel_as_customer(null, tap_h.u('uOther'), tap_h.u('bG3')));
insert into r values ('v_other_email', public.cancel_as_customer(null, tap_h.u('uV'), tap_h.u('bG3')));
insert into r values ('linked', public.cancel_as_customer(null, tap_h.u('uV'), tap_h.u('bL')));
select is((select v->>'ok' from r where k = 'v_cancel'), 'true', 'una cuenta con el email verificado cancela la reserva de invitado con ese email');
select is((select status from public.bookings where id = tap_h.u('bV1')), 'cancelled', '...y queda cancelada');
select is((select v->>'ok' from r where k = 'v_cancel_case'), 'true', 'la comparación de email no distingue mayúsculas');
select is((select v->>'code' from r where k = 'u_cancel'), 'not_found', 'una cuenta SIN verificar el email no cancela la reserva de ese email');
select is((select status from public.bookings where id = tap_h.u('bU')), 'confirmed', '...y la reserva sigue confirmada');
select is((select v->>'code' from r where k = 'o_cancel'), 'not_found', 'otra cuenta no cancela una reserva ajena');
select is((select v->>'code' from r where k = 'v_other_email'), 'not_found', 'una cuenta verificada no cancela la reserva de otro email');
select is((select v->>'ok' from r where k = 'linked'), 'true', 'la reserva ya vinculada a la cuenta se sigue cancelando');

-- Modificar por la vía de la cuenta con email verificado (reschedule_as_customer usa la misma resolución)
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bV3'), tap_h.u('cA'), tap_h.u('g1'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '180 minutes', n9 + interval '210 minutes') from k), 'public');
insert into r values ('v_resched', public.reschedule_as_customer((select n9 + interval '30 minutes' from k), null, tap_h.u('uV'), tap_h.u('bV3'), null));
select is((select v->>'ok' from r where k = 'v_resched'), 'true', 'una cuenta con el email verificado modifica la reserva de invitado');

insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bV4'), tap_h.u('cA'), tap_h.u('g4'), tap_h.u('eAna'), tap_h.u('sCorte'), (select tstzrange(n9, n9 + interval '30 minutes') from k), 'public');

-- get_customer_booking ------------------------------------------------------------------------------------------------
insert into r values ('gb_token', public.get_customer_booking('tok-chg', null, null));
insert into r values ('gb_user', public.get_customer_booking(null, tap_h.u('uV'), tap_h.u('bV3')));
insert into r values ('gb_wrong', public.get_customer_booking(null, tap_h.u('uU'), tap_h.u('bU')));
insert into r values ('gb_expired', public.get_customer_booking('tok-expired', null, null));
insert into r values ('gb_garbage', public.get_customer_booking('no-existe', null, null));
insert into r values ('gb_nulls', public.get_customer_booking(null, null, null));
select is((select v->>'ok' from r where k = 'gb_token'), 'true', 'por enlace');
select is((select v->'booking'->>'service_id' from r where k = 'gb_token'), tap_h.u('sLong')::text, 'trae el servicio (solo para el servidor)');
select is((select v->'booking'->>'employee_id' from r where k = 'gb_token'), tap_h.u('eAna')::text, 'trae el empleado');
select is((select v->'booking'->>'company_id' from r where k = 'gb_token'), tap_h.u('cA')::text, 'trae la empresa');
select is((select v->'booking'->'company'->>'slug' from r where k = 'gb_token'), 'salon-a', 'trae el slug y el teléfono para mostrar el contacto');
select is((select v->>'ok' from r where k = 'gb_user'), 'true', 'por cuenta (email verificado)');
select is((select v->>'code' from r where k = 'gb_wrong'), 'not_found', 'cuenta sin verificar: no encontrada');
select is((select v->>'code' from r where k = 'gb_expired'), 'not_found', 'enlace caducado: no encontrada');
select is((select v->>'code' from r where k = 'gb_garbage'), 'not_found', 'enlace inexistente: la misma respuesta');
select is((select v->>'code' from r where k = 'gb_nulls'), 'not_found', 'sin argumentos');

-- get_service_staff ---------------------------------------------------------------------------------------------------
create temp table s as select public.get_service_staff('salon-a', tap_h.u('sCorte')) as v, public.get_service_staff('salon-a', tap_h.u('sOff')) as off,
  public.get_service_staff('salon-a', tap_h.u('sBob')) as foreign_service, public.get_service_staff('nope', tap_h.u('sCorte')) as missing, public.get_service_staff(null, null) as nul;
select is((select jsonb_agg(e->>'name') from s, jsonb_array_elements(v->'staff') e), '["Ana", "Berta"]'::jsonb, 'solo empleados activos con membresía activa, en orden estable');
select is((select array_agg(key order by key) from s, jsonb_array_elements(v->'staff') e, jsonb_object_keys(e) key where e->>'name' = 'Ana'), array['id', 'name'], 'solo identificador y nombre');
select is((select jsonb_array_length(off->'staff') from s), 0, 'un servicio desactivado no tiene empleados que ofrecer');
select is((select jsonb_array_length(foreign_service->'staff') from s), 0, 'un servicio de otra empresa tampoco');
select is((select missing->>'code' from s), 'not_found', 'slug inexistente');
select is((select nul->>'code' from s), 'not_found', 'argumentos nulos');

-- Huecos para modificar (REQ-033): la propia reserva no cuenta como ocupada ---------------------------------------------------
select is(
  (select count(*)::int from public.available_slots('salon-a', tap_h.u('sLong'), tap_h.u('eAna'), (select d from k)) where slot_start = (select t10 + interval '30 minutes' from k)),
  0, 'sin ignorarla, desplazar 30 minutos una reserva de 60 no se ofrece (solapa con la propia)');
create temp table ch as
  select slot_start from public.available_slots_for_change('tok-chg', null, null, tap_h.u('eAna'), (select d from k));
select is((select count(*)::int from ch where slot_start = (select t10 + interval '30 minutes' from k)), 1, 'con available_slots_for_change sí se ofrece (puede solapar con la propia)');
select is((select count(*)::int from ch where slot_start = (select t10 from k)), 1, '...y también su propio hueco');
select is((select count(*)::int from ch where slot_start = (select t9 from k)), 0, 'las demás reservas del empleado siguen ocupando (09:00 con otra reserva de 30 min)');
select is((select count(*)::int from ch where slot_start = (select t9 + interval '15 minutes' from k)), 0, '...también el hueco que solaparía con ella');
select is((select count(*)::int from public.available_days_for_change('tok-chg', null, null, tap_h.u('eAna'), (select d from k), (select d from k))), 1, 'available_days_for_change: el día con hueco');
select is(
  (select count(*)::int from public.available_slots_for_change(null, tap_h.u('uV'), tap_h.u('bV4'), tap_h.u('eAna'), (select (n9 at time zone 'Europe/Zurich')::date from k))),
  (select count(*)::int from public.available_slots('salon-a', tap_h.u('sCorte'), tap_h.u('eAna'), (select (n9 at time zone 'Europe/Zurich')::date from k))) + 2,
  'por cuenta: los mismos huecos más los dos que solo solapan con la propia reserva (09:00 y 09:15)');
select is((select count(*)::int from public.available_slots_for_change('tok-late', null, null, tap_h.u('eAna'), (now() at time zone 'Europe/Zurich')::date + 1)), 0, 'a menos de 12 h no se ofrece nada (REQ-015)');
select is((select count(*)::int from public.available_slots_for_change('tok-canc', null, null, tap_h.u('eAna'), (select d from k))), 0, 'una reserva cancelada no se modifica');
select is((select count(*)::int from public.available_slots_for_change('tok-expired', null, null, tap_h.u('eAna'), (select d from k))), 0, 'enlace caducado');
select is((select count(*)::int from public.available_slots_for_change(null, tap_h.u('uU'), tap_h.u('bU'), tap_h.u('eAna'), (select d from k))), 0, 'cuenta sin verificar');
select is((select count(*)::int from public.available_slots_for_change(null, null, null, tap_h.u('eAna'), (select d from k))), 0, 'sin argumentos');
select is((select count(*)::int from public.available_slots_for_change('tok-chg', null, null, null, (select d from k))), 0, 'sin empleado (en la modificación no hay «cualquiera»)');
select is((select count(*)::int from public.available_slots_for_change('tok-chg', null, null, tap_h.u('eBob'), (select d from k))), 0, 'empleado de otra empresa');

-- El límite de 12 h es exacto (now() no cambia dentro de la transacción): con 12 h justas se ofrece; con 12 h menos un segundo, no.
insert into public.employees (id, company_id, user_id, display_name, active) values (tap_h.u('eAll'), tap_h.u('cA'), null, 'Todo el día', true), (tap_h.u('eAll2'), tap_h.u('cA'), null, 'Todo el día 2', true);
insert into public.employee_services (company_id, employee_id, service_id) select tap_h.u('cA'), tap_h.u(e), tap_h.u('sCorte') from unnest(array['eAll', 'eAll2']) e;
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) select tap_h.u('cA'), tap_h.u(e), d, 0, 1440 from unnest(array['eAll', 'eAll2']) e, generate_series(1, 7) d;
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('b12'), tap_h.u('cA'), tap_h.u('g3'), tap_h.u('eAll'), tap_h.u('sCorte'), tstzrange(now() + interval '12 hours', now() + interval '12 hours 30 minutes'), 'public'),
  (tap_h.u('b11'), tap_h.u('cA'), tap_h.u('g3'), tap_h.u('eAll2'), tap_h.u('sCorte'), tstzrange(now() + interval '12 hours' - interval '1 second', now() + interval '12 hours 30 minutes' - interval '1 second'), 'public');
insert into private.booking_tokens (token_hash, booking_id, expires_at) values
  (sha256(convert_to('tok-12', 'UTF8')), tap_h.u('b12'), now() + interval '13 hours'),
  (sha256(convert_to('tok-11', 'UTF8')), tap_h.u('b11'), now() + interval '13 hours');
select cmp_ok((select count(*)::int from public.available_slots_for_change('tok-12', null, null, tap_h.u('eAll'), ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date)), '>', 0, 'a exactamente 12 h todavía se ofrecen huecos (igual que cancelar con 12 h justas)');
select cmp_ok((select count(*)::int from public.available_days_for_change('tok-12', null, null, tap_h.u('eAll'), ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date, ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date)), '>', 0, 'available_days_for_change: a exactamente 12 h se ofrece el día');
select is((select count(*)::int from public.available_days_for_change('tok-11', null, null, tap_h.u('eAll2'), ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date, ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date)), 0, 'available_days_for_change: a 12 h menos un segundo no se ofrece ningún día');
select is((select count(*)::int from public.available_slots_for_change('tok-11', null, null, tap_h.u('eAll2'), ((now() + interval '36 hours') at time zone 'Europe/Zurich')::date)), 0, 'a 12 h menos un segundo no se ofrece nada');

-- Una ficha ligada a OTRA cuenta con el mismo email no es de la cuenta verificada (solo las de invitado, sin cuenta).
insert into public.customers (id, company_id, user_id, name, email) values (tap_h.u('g6'), tap_h.u('cA'), tap_h.u('uOther'), 'Ficha de otra cuenta', 'v@test.local');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bX'), tap_h.u('cA'), tap_h.u('g6'), tap_h.u('eBerta'), tap_h.u('sCorte'), (select tstzrange(n9 + interval '240 minutes', n9 + interval '270 minutes') from k), 'public');
insert into r values ('v_bound_other', public.cancel_as_customer(null, tap_h.u('uV'), tap_h.u('bX')));
select is((select v->>'code' from r where k = 'v_bound_other'), 'not_found', 'una cuenta verificada no actúa sobre una ficha ligada a otra cuenta, aunque el email coincida');

-- get_customer_booking no devuelve datos personales del cliente: solo lo necesario.
select is(
  (select array_agg(key order by key) from public.get_customer_booking('tok-chg', null, null) j, jsonb_object_keys(j->'booking') key),
  array['company', 'company_id', 'employee', 'employee_id', 'end', 'id', 'service', 'service_id', 'start', 'status'],
  'get_customer_booking: solo datos de la reserva, sin nombre, email ni teléfono del cliente');

-- Perfil y mis reservas ---------------------------------------------------------------------------------------------------
create temp table p as select public.get_public_profile('salon-a') as v;
select is((select v->>'company_id' from p), tap_h.u('cA')::text, 'el perfil trae la empresa (solo para el servidor)');
select is((select (v->>'horizon_days')::int from p), 60, 'y el horizonte de reserva');
select tap_h.act('uV');
create temp table mb as select * from public.my_bookings();
grant select on mb to public;
select tap_h.act('postgres');
select is((select count(*)::int from mb where company_slug = 'salon-a' and company_phone = '+41 44 111 22 33' and service_id is not null and employee_id is not null and company_id = tap_h.u('cA')), (select count(*)::int from mb), 'my_bookings trae slug, teléfono y los identificadores de servicio y empleado');
select is((select count(*)::int from mb), 9, 'y sigue mostrando las reservas vinculadas por cuenta y por email verificado');

select * from finish();
rollback;
