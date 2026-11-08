-- T-10: matriz de permisos 4.1 (REQ-025). Una aserción por celda (11 acciones x 5 actores) y algunas comprobaciones extra de «propias».
-- Actores: owner, employee, cliente con cuenta, enlace de reserva (visitante con un token: actúa por el servidor, que usa service_role,
-- así que sus acciones públicas van como postgres y las que no le corresponden se prueban con el rol anon) y anónimo.
-- Resultados: 'ok' la acción se hace; un código de negocio (forbidden, not_found, too_late...) la regla la rechaza; 'ERR:42501' la base de
-- datos la niega (permiso o RLS).
begin;
select plan(68);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.act(who text) returns void language plpgsql as $$
begin
  execute 'reset role';
  if who = 'postgres' then
    return;
  elsif who = 'anon' then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;
create function tap_h.res(j jsonb) returns text language sql immutable as $$
  select case when j->>'ok' = 'true' then 'ok' else coalesce(j->>'code', '?') end
$$;
-- Ejecuta una sentencia que devuelve un valor de texto con el rol indicado; si falla devuelve ERR:<sqlstate>.
create function tap_h.q(who text, stmt text) returns text language plpgsql as $$
declare v text;
begin
  perform tap_h.act(who);
  execute stmt into v;
  perform tap_h.act('postgres');
  return v;
exception when others then
  perform tap_h.act('postgres');
  return 'ERR:' || sqlstate;
end $$;
-- Ejecutar una función sin EXECUTE con SET ROLE tumba el PostgreSQL local (Unknown de MEMORY.md): se comprueba el privilegio.
create function tap_h.noexec(p_role text, p_fn text) returns text language sql stable as $$
  select case when has_function_privilege(p_role, p_fn, 'EXECUTE') then 'EXECUTABLE' else 'ERR:42501' end
$$;
grant execute on function tap_h.noexec(text, text) to anon, authenticated;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwner'), 'owner@test.local', now()), (tap_h.u('uE1'), 'e1@test.local', now()), (tap_h.u('uE2'), 'e2@test.local', now()),
  (tap_h.u('uC'), 'c@test.local', now()), (tap_h.u('uC3'), 'c3@test.local', now()), (tap_h.u('uOwnerB'), 'ownerb@test.local', now());
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uOwner'), 'owner'), (tap_h.u('cA'), tap_h.u('uE1'), 'employee'), (tap_h.u('cA'), tap_h.u('uE2'), 'employee'),
  (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner');
insert into public.employees (id, company_id, user_id, display_name) values
  (tap_h.u('eE1'), tap_h.u('cA'), tap_h.u('uE1'), 'Ana'), (tap_h.u('eE2'), tap_h.u('cA'), tap_h.u('uE2'), 'Berta'), (tap_h.u('eB'), tap_h.u('cB'), null, 'Bob');
insert into public.services (id, company_id, name, duration_min) values (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);
insert into public.employee_services (company_id, employee_id, service_id) values
  (tap_h.u('cA'), tap_h.u('eE1'), tap_h.u('sA')), (tap_h.u('cA'), tap_h.u('eE2'), tap_h.u('sA')), (tap_h.u('cB'), tap_h.u('eB'), tap_h.u('sB'));
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values
  (tap_h.u('cA'), tap_h.u('eE1'), 1, 540, 720), (tap_h.u('cA'), tap_h.u('eE2'), 1, 540, 720), (tap_h.u('cB'), tap_h.u('eB'), 1, 540, 720);
insert into public.customers (id, company_id, user_id, name, email) values
  (tap_h.u('gA'), tap_h.u('cA'), null, 'Gast A', 'ga@test.local'),
  (tap_h.u('gB'), tap_h.u('cA'), null, 'Gast B', 'gb@test.local'),
  (tap_h.u('cC'), tap_h.u('cA'), tap_h.u('uC'), 'Cuenta C', 'c@test.local'),
  (tap_h.u('gT'), tap_h.u('cA'), null, 'Gast Enlace', 'gt@test.local'),
  (tap_h.u('gBco'), tap_h.u('cB'), null, 'Gast otra empresa', 'gbco@test.local');

-- Lunes dentro de 4 semanas (reservas ya hechas) y de 5 semanas (reservas por crear), a las 09:00 de Zúrich.
create temp table k as
select ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '28 days')::date + time '09:00') at time zone 'Europe/Zurich' as d9,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '35 days')::date + time '09:00') at time zone 'Europe/Zurich' as n9,
       ((date_trunc('week', now() at time zone 'Europe/Zurich') + interval '35 days')::date) as nd;
grant select on k to public;
create function tap_h.slot(base text, minutes integer) returns timestamptz language sql stable as $$
  select (case base when 'd9' then (select d9 from k) else (select n9 from k) end) + make_interval(mins => minutes)
$$;
grant execute on function tap_h.slot(text, integer) to anon, authenticated;
create function tap_h.rng(base text, minutes integer) returns tstzrange language sql stable as $$
  select tstzrange(tap_h.slot(base, minutes), tap_h.slot(base, minutes + 30))
$$;

-- Reservas existentes (con 12 h o más), una por celda de cancelar/modificar para no interferir.
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bE1'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 0), 'public'),
  (tap_h.u('bE2'), tap_h.u('cA'), tap_h.u('gB'), tap_h.u('eE2'), tap_h.u('sA'), tap_h.rng('d9', 0), 'public'),
  (tap_h.u('bC'), tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 30), 'public'),
  (tap_h.u('bT'), tap_h.u('cA'), tap_h.u('gT'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 60), 'public'),
  (tap_h.u('bBco'), tap_h.u('cB'), tap_h.u('gBco'), tap_h.u('eB'), tap_h.u('sB'), tap_h.rng('d9', 0), 'public'),
  -- cancelar con 12 h o más
  (tap_h.u('bCancOwner'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 90), 'public'),
  (tap_h.u('bCancEmp'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 120), 'public'),
  (tap_h.u('bCancCust'), tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE2'), tap_h.u('sA'), tap_h.rng('d9', 30), 'public'),
  (tap_h.u('bCancLink'), tap_h.u('cA'), tap_h.u('gT'), tap_h.u('eE2'), tap_h.u('sA'), tap_h.rng('d9', 60), 'public'),
  -- modificar con 12 h o más
  (tap_h.u('bModCust'), tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE2'), tap_h.u('sA'), tap_h.rng('d9', 90), 'public'),
  (tap_h.u('bModLink'), tap_h.u('cA'), tap_h.u('gT'), tap_h.u('eE2'), tap_h.u('sA'), tap_h.rng('d9', 120), 'public'),
  (tap_h.u('bModStaff'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tap_h.rng('d9', 150), 'public');
-- Con menos de 12 h
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source) values
  (tap_h.u('bLOwner'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tstzrange(now() + interval '6 hours', now() + interval '6 hours 30 minutes'), 'public'),
  (tap_h.u('bLEmp'), tap_h.u('cA'), tap_h.u('gA'), tap_h.u('eE1'), tap_h.u('sA'), tstzrange(now() + interval '7 hours', now() + interval '7 hours 30 minutes'), 'public'),
  (tap_h.u('bLCust'), tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE1'), tap_h.u('sA'), tstzrange(now() + interval '8 hours', now() + interval '8 hours 30 minutes'), 'public'),
  (tap_h.u('bLLink'), tap_h.u('cA'), tap_h.u('gT'), tap_h.u('eE1'), tap_h.u('sA'), tstzrange(now() + interval '9 hours', now() + interval '9 hours 30 minutes'), 'public');
insert into private.booking_tokens (token_hash, booking_id, expires_at) values
  (sha256(convert_to('tok-t', 'UTF8')), tap_h.u('bT'), now() + interval '40 days'),
  (sha256(convert_to('tok-cancel', 'UTF8')), tap_h.u('bCancLink'), now() + interval '40 days'),
  (sha256(convert_to('tok-mod', 'UTF8')), tap_h.u('bModLink'), now() + interval '40 days'),
  (sha256(convert_to('tok-late', 'UTF8')), tap_h.u('bLLink'), now() + interval '12 hours');

create temp table counts as select
  (select count(*)::int from public.bookings where company_id = tap_h.u('cA')) as a_total,
  (select count(*)::int from public.bookings where employee_id = tap_h.u('eE1')) as e1_total,
  (select count(*)::int from public.customers where company_id = tap_h.u('cA')) as a_customers;
grant select on counts to public;

-- ===== 1. Ver perfil público, servicios activos y huecos: todos =====
select is(tap_h.q('uOwner', format($$select count(*)::text from public.available_slots('salon-a', %L, null, %L)$$, tap_h.u('sA'), (select nd from k))), '11', '1/owner: ve los huecos');
select is(tap_h.q('uE1', format($$select count(*)::text from public.available_slots('salon-a', %L, null, %L)$$, tap_h.u('sA'), (select nd from k))), '11', '1/employee: ve los huecos');
select is(tap_h.q('uC', format($$select count(*)::text from public.available_slots('salon-a', %L, null, %L)$$, tap_h.u('sA'), (select nd from k))), '11', '1/cliente con cuenta: ve los huecos');
select is(tap_h.q('anon', format($$select count(*)::text from public.available_slots('salon-a', %L, null, %L)$$, tap_h.u('sA'), (select nd from k))), '11', '1/enlace de reserva: ve los huecos (como visitante)');
select is(tap_h.q('anon', format($$select count(*)::text from public.available_slots('salon-a', %L, null, %L)$$, tap_h.u('sA'), (select nd from k))), '11', '1/anónimo: ve los huecos');

-- ===== 2. Crear reserva pública: todos (el servidor usa service_role y pasa la cuenta si la hay) =====
create function tap_h.pub(p_slot integer, p_user uuid, p_email text) returns text language sql as $$
  select tap_h.res(public.book_public(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eE1'), tap_h.slot('n9', p_slot), 'Nombre', p_email, null, 'de', false, p_user, 'ip-' || p_slot))
$$;
select is(tap_h.pub(0, tap_h.u('uOwner'), 'p0@test.local'), 'ok', '2/owner: crea una reserva pública');
select is(tap_h.pub(30, tap_h.u('uE1'), 'p1@test.local'), 'ok', '2/employee: crea una reserva pública');
select is(tap_h.pub(60, tap_h.u('uC3'), 'c3@test.local'), 'ok', '2/cliente con cuenta: crea una reserva pública');
select is(tap_h.pub(90, null, 'p3@test.local'), 'ok', '2/enlace de reserva: crea una reserva pública (sin cuenta)');
select is(tap_h.pub(120, null, 'p4@test.local'), 'ok', '2/anónimo: crea una reserva pública (sin cuenta)');
select is(tap_h.q('uC', format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tap_h.rng('n9', 150)) returning 'inserted'$$, tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE1'), tap_h.u('sA'))), 'ERR:42501', '2/extra: el cliente no escribe directamente en la tabla de reservas');
select is(tap_h.q('anon', format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tap_h.rng('n9', 150)) returning 'inserted'$$, tap_h.u('cA'), tap_h.u('cC'), tap_h.u('eE1'), tap_h.u('sA'))), 'ERR:42501', '2/extra: el anónimo no escribe directamente en la tabla de reservas');

-- ===== 3. Ver reservas =====
select is(tap_h.q('uOwner', 'select count(*)::text from public.bookings'), (select count(*)::text from public.bookings where company_id = tap_h.u('cA')), '3/owner: ve las de la empresa (y no las de otra)');
select is(tap_h.q('uE1', 'select count(*)::text from public.bookings'), (select count(*)::text from public.bookings where employee_id = tap_h.u('eE1')), '3/employee: ve solo las suyas');
select is(tap_h.q('uE1', format($$select count(*)::text from public.bookings where id = %L$$, tap_h.u('bE2'))), '0', '3/extra: el employee no ve las de su compañera');
select is(tap_h.q('uC', 'select count(*)::text from public.my_bookings()'), '4', '3/cliente con cuenta: ve las suyas');
select is(tap_h.q('uC', format($$select count(*)::text from public.bookings where customer_id <> %L$$, tap_h.u('cC'))), '0', '3/extra: el cliente no ve las de otros');
select is(tap_h.q('postgres', $$select tap_h.res(public.get_booking_by_token('tok-t'))$$), 'ok', '3/enlace de reserva: ve solo la suya');
select is(tap_h.q('postgres', $$select (public.get_booking_by_token('tok-t')->'booking'->>'id')$$), (tap_h.u('bT'))::text, '3/extra: y es la de su enlace, no otra');
select is(tap_h.q('anon', 'select count(*)::text from public.bookings'), 'ERR:42501', '3/anónimo: no ve ninguna');

-- ===== 4. Crear reserva interna =====
create function tap_h.internal(p_who text, p_employee text, p_slot integer) returns text language sql as $$
  select tap_h.q(p_who, format($f$select tap_h.res(public.book_internal(%L, %L, %L, tap_h.slot('n9', %s), 'Interna', 'int%s@test.local', null, false))$f$,
    tap_h.u('cA'), tap_h.u('sA'), tap_h.u(p_employee), p_slot, p_slot))
$$;
grant execute on function tap_h.internal(text, text, integer) to anon, authenticated;
select is(tap_h.internal('uOwner', 'eE2', 0), 'ok', '4/owner: crea una reserva interna para cualquier empleado');
select is(tap_h.internal('uE1', 'eE1', 150), 'ok', '4/employee: crea una reserva interna para sí');
select is(tap_h.internal('uE1', 'eE2', 30), 'forbidden', '4/extra: el employee no la crea para otro empleado');
select is(tap_h.internal('uC', 'eE1', 60), 'forbidden', '4/cliente con cuenta: no puede');
select is(tap_h.noexec('anon', 'public.book_internal(uuid,uuid,uuid,timestamp with time zone,text,text,text,boolean)'), 'ERR:42501', '4/enlace de reserva: no puede');
select is(tap_h.noexec('anon', 'public.book_internal(uuid,uuid,uuid,timestamp with time zone,text,text,text,boolean)'), 'ERR:42501', '4/anónimo: no puede');

-- ===== 5. Cancelar con 12 h o más =====
select is(tap_h.q('uOwner', format($$select tap_h.res(public.cancel_as_staff(%L))$$, tap_h.u('bCancOwner'))), 'ok', '5/owner: cancela');
select is(tap_h.q('uE1', format($$select tap_h.res(public.cancel_as_staff(%L))$$, tap_h.u('bCancEmp'))), 'ok', '5/employee: cancela una propia');
select is(tap_h.q('uE1', format($$select tap_h.res(public.cancel_as_staff(%L))$$, tap_h.u('bE2'))), 'not_found', '5/extra: el employee no cancela la de otro empleado');
select is(tap_h.q('postgres', format($$select tap_h.res(public.cancel_as_customer(null, %L, %L))$$, tap_h.u('uC'), tap_h.u('bCancCust'))), 'ok', '5/cliente con cuenta: cancela una propia');
select is(tap_h.q('postgres', format($$select tap_h.res(public.cancel_as_customer(null, %L, %L))$$, tap_h.u('uC'), tap_h.u('bE1'))), 'not_found', '5/extra: y no la de otro cliente');
select is(tap_h.q('postgres', $$select tap_h.res(public.cancel_as_customer('tok-cancel', null, null))$$), 'ok', '5/enlace de reserva: cancela la suya');
select is(tap_h.q('postgres', $$select tap_h.res(public.cancel_as_customer('tok-inventado', null, null))$$), 'not_found', '5/extra: un enlace inventado no cancela nada');
select is(tap_h.noexec('anon', 'public.cancel_as_staff(uuid)'), 'ERR:42501', '5/anónimo: no cancela');

-- ===== 6. Cancelar con menos de 12 h =====
select is(tap_h.q('uOwner', format($$select tap_h.res(public.cancel_as_staff(%L))$$, tap_h.u('bLOwner'))), 'ok', '6/owner: cancela');
select is(tap_h.q('uE1', format($$select tap_h.res(public.cancel_as_staff(%L))$$, tap_h.u('bLEmp'))), 'ok', '6/employee: cancela una propia');
select is(tap_h.q('postgres', format($$select tap_h.res(public.cancel_as_customer(null, %L, %L))$$, tap_h.u('uC'), tap_h.u('bLCust'))), 'too_late', '6/cliente con cuenta: no puede');
select is(tap_h.q('postgres', $$select tap_h.res(public.cancel_as_customer('tok-late', null, null))$$), 'too_late', '6/enlace de reserva: no puede');
select is(tap_h.noexec('anon', 'public.cancel_as_staff(uuid)'), 'ERR:42501', '6/anónimo: no puede');

-- ===== 7. Modificar fecha con 12 h o más (REQ-033): el personal no la usa en la v1 =====
select is(tap_h.noexec('authenticated', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '7/owner: no en v1');
select is(tap_h.noexec('authenticated', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '7/employee: no en v1');
select is(tap_h.q('postgres', format($$select tap_h.res(public.reschedule_as_customer(tap_h.slot('d9', 150), null, %L, %L, null))$$, tap_h.u('uC'), tap_h.u('bModCust'))), 'ok', '7/cliente con cuenta: modifica una propia');
select is(tap_h.q('postgres', $$select tap_h.res(public.reschedule_as_customer(tap_h.slot('d9', 30), 'tok-mod', null, null, null))$$), 'ok', '7/enlace de reserva: modifica la suya');
select is(tap_h.noexec('anon', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '7/anónimo: no puede');

-- ===== 8. Modificar fecha con menos de 12 h: nadie =====
select is(tap_h.noexec('authenticated', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '8/owner: no');
select is(tap_h.noexec('authenticated', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '8/employee: no');
select is(tap_h.q('postgres', format($$select tap_h.res(public.reschedule_as_customer(tap_h.slot('d9', 240), null, %L, %L, null))$$, tap_h.u('uC'), tap_h.u('bLCust'))), 'too_late', '8/cliente con cuenta: no');
select is(tap_h.q('postgres', $$select tap_h.res(public.reschedule_as_customer(tap_h.slot('d9', 240), 'tok-late', null, null, null))$$), 'too_late', '8/enlace de reserva: no');
select is(tap_h.noexec('anon', 'public.reschedule_as_customer(timestamp with time zone,text,uuid,uuid,uuid)'), 'ERR:42501', '8/anónimo: no');

-- ===== 9. Gestionar servicios y empleados =====
create function tap_h.svc(p_who text, p_name text) returns text language sql as $$
  select tap_h.q(p_who, format($f$insert into public.services (company_id, name, duration_min) values (%L, %L, 30) returning 'ok'$f$, tap_h.u('cA'), p_name))
$$;
grant execute on function tap_h.svc(text, text) to anon, authenticated;
select is(tap_h.svc('uOwner', 'Nuevo owner'), 'ok', '9/owner: gestiona servicios');
select is(tap_h.svc('uE1', 'Nuevo employee'), 'ERR:42501', '9/employee: no');
select is(tap_h.svc('uC', 'Nuevo cliente'), 'ERR:42501', '9/cliente con cuenta: no');
select is(tap_h.svc('anon', 'Nuevo enlace'), 'ERR:42501', '9/enlace de reserva: no');
select is(tap_h.svc('anon', 'Nuevo anónimo'), 'ERR:42501', '9/anónimo: no');
select is(tap_h.q('uE1', format($$insert into public.employees (company_id, display_name) values (%L, 'Intruso') returning 'ok'$$, tap_h.u('cA'))), 'ERR:42501', '9/extra: el employee tampoco da de alta empleados');
select is(tap_h.q('uE1', format($$select tap_h.res(public.deactivate_employee(%L))$$, tap_h.u('eE2'))), 'forbidden', '9/extra: ni da de baja a otro empleado');
select is(tap_h.q('uOwner', format($$select tap_h.res(public.deactivate_employee(%L))$$, tap_h.u('eB'))), 'forbidden', '9/extra: el owner no gestiona los empleados de otra empresa');

-- ===== 10. Gestionar horarios y ausencias =====
create function tap_h.sched(p_who text, p_employee text, p_weekday integer) returns text language sql as $$
  select tap_h.q(p_who, format($f$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, %s, 540, 600) returning 'ok'$f$, tap_h.u('cA'), tap_h.u(p_employee), p_weekday))
$$;
grant execute on function tap_h.sched(text, text, integer) to anon, authenticated;
select is(tap_h.sched('uOwner', 'eE2', 2), 'ok', '10/owner: gestiona los horarios de todos');
select is(tap_h.sched('uE1', 'eE1', 3), 'ok', '10/employee: gestiona los suyos');
select is(tap_h.sched('uE1', 'eE2', 4), 'ERR:42501', '10/extra: y no los de otro empleado');
select is(tap_h.sched('uC', 'eE1', 5), 'ERR:42501', '10/cliente con cuenta: no');
select is(tap_h.sched('anon', 'eE1', 5), 'ERR:42501', '10/enlace de reserva: no');
select is(tap_h.sched('anon', 'eE1', 6), 'ERR:42501', '10/anónimo: no');

-- ===== 11. Ver datos de clientes =====
select is(tap_h.q('uOwner', 'select count(*)::text from public.customers'), (select count(*)::text from public.customers where company_id = tap_h.u('cA')), '11/owner: ve a los clientes de su empresa y de ninguna otra');
select is(tap_h.q('uE1', format($$select count(*)::text from public.customers where id in (%L, %L)$$, tap_h.u('gA'), tap_h.u('gB'))), '1', '11/employee: ve solo a los clientes de sus citas (no a los de su compañera)');
select is(tap_h.q('uC', 'select count(*)::text from public.customers'), '1', '11/cliente con cuenta: ve solo sus datos');
select is(tap_h.q('postgres', $$select public.get_booking_by_token('tok-t') ? 'customers'$$), 'false', '11/enlace de reserva: la reserva por enlace no trae la lista de clientes, solo lo suyo');
select is(tap_h.q('anon', 'select count(*)::text from public.customers'), 'ERR:42501', '11/anónimo: no ve a nadie');

select * from finish();
rollback;
