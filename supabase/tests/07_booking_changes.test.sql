-- T-03 etapa 3: cancelar, modificar fecha, reservas y cancelaciones del personal, y permisos de ejecución
-- (REQ-013, 014, 015, 016, 027, 033). Las reservas de partida se insertan directamente para fijar los instantes exactos.
begin;
select plan(71);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated, service_role;
create sequence tap_h.seq;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.slot(n int) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') + interval '3 days 12 hours' + n * interval '15 minutes'
$$;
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
create function tap_h.mk(p_start timestamptz, p_end timestamptz, p_emp text default 'eA1', p_tok text default null,
  p_cust uuid default null, p_status text default 'confirmed') returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, status, cancelled_at)
  values (v_id, tap_h.u('cA'), coalesce(p_cust, tap_h.u('cuA')), tap_h.u(p_emp), tap_h.u('sA'), tstzrange(p_start, p_end), p_status,
          case when p_status = 'cancelled' then now() end);
  if p_tok is not null then
    insert into private.booking_tokens (token_hash, booking_id, expires_at)
    values (sha256(convert_to(p_tok, 'UTF8')), v_id, upper(tstzrange(p_start, p_end)));
  end if;
  return v_id;
end $$;
create function tap_h.cancel(p_tok text) returns jsonb language sql as $$ select public.cancel_as_customer(p_tok, null, null) $$;
create function tap_h.resched(p_start timestamptz, p_tok text, p_emp uuid default null) returns jsonb language sql as $$
  select public.reschedule_as_customer(p_start, p_tok, null, null, p_emp)
$$;
create function tap_h.status(p_id uuid) returns text language sql as $$ select status from public.bookings where id = p_id $$;

insert into auth.users (id, email) values
  (tap_h.u('uO'), 'o@test.local'), (tap_h.u('uE'), 'e@test.local'), (tap_h.u('uC'), 'c@test.local'), (tap_h.u('uO2'), 'o2@test.local'),
  (tap_h.u('uN'), 'n@test.local');
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uO'), 'owner'), (tap_h.u('cA'), tap_h.u('uE'), 'employee'), (tap_h.u('cB'), tap_h.u('uO2'), 'owner'),
  (tap_h.u('cA'), tap_h.u('uN'), 'employee');
insert into public.employees (id, company_id, user_id, display_name, sort_order) values
  (tap_h.u('eA1'), tap_h.u('cA'), tap_h.u('uO'), 'Ana', 0),
  (tap_h.u('eA2'), tap_h.u('cA'), tap_h.u('uE'), 'Eva', 1),
  (tap_h.u('eB1'), tap_h.u('cB'), tap_h.u('uO2'), 'Bea', 0);
insert into public.services (id, company_id, name, duration_min) values
  (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);
insert into public.employee_services (company_id, employee_id, service_id) values
  (tap_h.u('cA'), tap_h.u('eA1'), tap_h.u('sA')), (tap_h.u('cA'), tap_h.u('eA2'), tap_h.u('sA')), (tap_h.u('cB'), tap_h.u('eB1'), tap_h.u('sB'));
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select e.c, e.e, d, 0, 1440
from (values (tap_h.u('cA'), tap_h.u('eA1')), (tap_h.u('cA'), tap_h.u('eA2')), (tap_h.u('cB'), tap_h.u('eB1'))) e (c, e),
     generate_series(1, 7) d;
insert into public.customers (id, company_id, user_id, name, email) values
  (tap_h.u('cuA'), tap_h.u('cA'), null, 'Invitado', 'g@test.local'),
  (tap_h.u('cuAcc'), tap_h.u('cA'), tap_h.u('uC'), 'Con cuenta', 'c@test.local');
grant execute on all functions in schema tap_h to anon, authenticated, service_role;
create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- REQ-014: cancelación del cliente con el enlace --------------------------------
insert into r values ('b1', to_jsonb(tap_h.mk(tap_h.slot(0), tap_h.slot(2), p_tok => 'tokA')));
select is(tap_h.cancel('tokA')->>'ok', 'true', 'el cliente cancela con su enlace con más de 12 h');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'b1')), 'cancelled', 'la reserva queda cancelada');
select is((select count(*)::int from public.bookings where id = (select (v#>>'{}')::uuid from r where k = 'b1') and cancelled_at is not null and cancelled_by_ref is not null), 1, 'queda registrado quién y cuándo canceló');
select is((select count(*)::int from public.audit_log where action = 'booking.cancelled' and entity_id = (select (v#>>'{}')::uuid from r where k = 'b1')), 1, 'REQ-027: la cancelación queda auditada');
select is(tap_h.cancel('tokA')->>'changed', 'false', 'cancelar una reserva ya cancelada no cambia nada');
select is((select count(*)::int from public.audit_log where action = 'booking.cancelled' and entity_id = (select (v#>>'{}')::uuid from r where k = 'b1')), 1, 'y no se audita dos veces');
select is(tap_h.cancel('token-que-no-existe')->>'code', 'not_found', 'token incorrecto: not_found');
select is(public.cancel_as_customer(null, null, null)->>'code', 'not_found', 'sin credenciales: not_found');
select tap_h.mk(now() - interval '2 hours', now() - interval '1 hour', p_tok => 'tokPasada');
select is(tap_h.cancel('tokPasada')->>'code', 'not_found', 'el enlace de una cita ya terminada ha caducado');

-- Límite de 12 h (REQ-014, REQ-015): se compara en tiempo absoluto
insert into r values ('b11h', to_jsonb(tap_h.mk(now() + interval '11 hours 59 minutes', now() + interval '12 hours 29 minutes', p_tok => 'tok11')));
select is(tap_h.cancel('tok11')->>'code', 'too_late', 'con 11 h 59 min se rechaza');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'b11h')), 'confirmed', 'y la reserva sigue confirmada');
insert into r values ('b12h', to_jsonb(tap_h.mk(now() + interval '12 hours', now() + interval '12 hours 30 minutes', 'eA2', 'tok12')));
select is(tap_h.cancel('tok12')->>'ok', 'true', 'con exactamente 12 h se permite');
select tap_h.mk(now() - interval '10 minutes', now() + interval '20 minutes', p_tok => 'tokEmpezada');
select is(tap_h.cancel('tokEmpezada')->>'code', 'too_late', 'una cita ya empezada no se cancela online');

-- Cuenta de cliente: reserva identificada por usuario + id
insert into r values ('bacc', to_jsonb(tap_h.mk(tap_h.slot(10), tap_h.slot(12), p_cust => tap_h.u('cuAcc'))));
select is(public.cancel_as_customer(null, tap_h.u('uE'), (select (v#>>'{}')::uuid from r where k = 'bacc'))->>'code', 'not_found', 'otro usuario no cancela la reserva ajena');
select is(public.cancel_as_customer(null, tap_h.u('uC'), (select (v#>>'{}')::uuid from r where k = 'bacc'))->>'ok', 'true', 'el usuario cancela su reserva por id');
insert into r values ('bresch', to_jsonb(tap_h.mk(tap_h.slot(14), tap_h.slot(16), p_tok => 'tokResch', p_status => 'rescheduled')));
select is(tap_h.cancel('tokResch')->>'code', 'not_modifiable', 'una reserva ya modificada no se cancela');

-- REQ-033: modificar la fecha ------------------------------------------------------
insert into r values ('hits0', to_jsonb((select count(*)::int from private.rate_limit_hits)));
insert into r values ('m1', to_jsonb(tap_h.mk(tap_h.slot(20), tap_h.slot(22), p_tok => 'tokM')));
insert into r values ('m1res', tap_h.resched(tap_h.slot(40), 'tokM'));
select is((select v->>'ok' from r where k = 'm1res'), 'true', 'el cliente modifica su reserva a otro hueco');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'm1')), 'rescheduled', 'la reserva antigua pasa a rescheduled');
select is(
  (select count(*)::int from public.bookings n where n.id = (select (v->>'booking_id')::uuid from r where k = 'm1res')
     and n.status = 'confirmed' and n.rescheduled_from_id = (select (v#>>'{}')::uuid from r where k = 'm1')
     and n.period = tstzrange(tap_h.slot(40), tap_h.slot(42), '[)') and n.customer_id = tap_h.u('cuA') and n.employee_id = tap_h.u('eA1')),
  1, 'la reserva nueva queda confirmada, enlazada con la antigua y con el mismo cliente, servicio y empleado');
select is(
  (select count(*)::int from private.booking_tokens where booking_id = (select (v->>'booking_id')::uuid from r where k = 'm1res')
     and token_hash = sha256(convert_to('tokM', 'UTF8')) and expires_at = tap_h.slot(42)),
  1, 'el mismo enlace pasa a la reserva nueva y caduca al terminar la nueva cita');
select is((select count(*)::int from public.audit_log where action = 'booking.rescheduled' and entity_id = (select (v->>'booking_id')::uuid from r where k = 'm1res')), 1, 'REQ-027: la modificación queda auditada');
select is(tap_h.cancel('tokM')->>'ok', 'true', 'el enlace modificado cancela la reserva nueva');
select is(tap_h.status((select (v->>'booking_id')::uuid from r where k = 'm1res')), 'cancelled', 'y es la reserva nueva la que queda cancelada');

-- La antigua se mantiene si la nueva no se puede confirmar
insert into r values ('m2', to_jsonb(tap_h.mk(tap_h.slot(50), tap_h.slot(52), p_tok => 'tokN')));
select tap_h.mk(tap_h.slot(60), tap_h.slot(62));
insert into r values ('m2n', to_jsonb((select count(*)::int from public.bookings)));
select is(tap_h.resched(tap_h.slot(61), 'tokN')->>'code', 'slot_taken', 'el hueco nuevo ocupado se rechaza');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'm2')), 'confirmed', 'la reserva antigua sigue confirmada');
select is((select count(*)::int from public.bookings where id = (select (v#>>'{}')::uuid from r where k = 'm2') and period = tstzrange(tap_h.slot(50), tap_h.slot(52), '[)') and cancelled_at is null), 1, 'y exactamente igual que antes');
select is((select count(*)::int from public.bookings), (select (v#>>'{}')::int from r where k = 'm2n'), 'no se crea ninguna reserva nueva');
select is((select count(*)::int from private.booking_tokens where booking_id = (select (v#>>'{}')::uuid from r where k = 'm2')), 1, 'el token sigue en la reserva antigua');

-- Reglas
insert into r values ('mu', to_jsonb(tap_h.mk(now() + interval '12 hours', now() + interval '12 hours 30 minutes', 'eA2', 'tokMU')));
select is(tap_h.resched(tap_h.slot(190), 'tokMU')->>'ok', 'true', 'con exactamente 12 h también se permite modificar');
insert into r values ('m3', to_jsonb(tap_h.mk(now() + interval '11 hours', now() + interval '11 hours 30 minutes', p_tok => 'tokTarde')));
select is(tap_h.resched(tap_h.slot(70), 'tokTarde')->>'code', 'too_late', 'con menos de 12 h no se modifica');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'm3')), 'confirmed', 'y la antigua queda intacta');
insert into r values ('m4', to_jsonb(tap_h.mk(tap_h.slot(80), tap_h.slot(82), p_tok => 'tokCanc', p_status => 'cancelled')));
select is(tap_h.resched(tap_h.slot(90), 'tokCanc')->>'code', 'not_modifiable', 'una reserva cancelada no se modifica');
select is(tap_h.resched(tap_h.slot(90), 'tokResch')->>'code', 'not_modifiable', 'una reserva ya modificada no se modifica otra vez');
select is(tap_h.resched(tap_h.slot(90), 'no-existe')->>'code', 'not_found', 'token incorrecto: not_found');
insert into r values ('m5', to_jsonb(tap_h.mk(tap_h.slot(100), tap_h.slot(102), p_tok => 'tokR')));
select is(tap_h.resched(tap_h.slot(110) + interval '7 minutes', 'tokR')->>'code', 'outside_schedule', 'el hueco nuevo debe cumplir la regla de hueco');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'm5')), 'confirmed', 'y la antigua queda confirmada');
select is(tap_h.resched(tap_h.slot(110), 'tokR', tap_h.u('eB1'))->>'code', 'employee_unavailable', 'no se cambia a un empleado de otra empresa');
select is(tap_h.resched(tap_h.slot(100), 'tokR')->>'changed', 'false', 'elegir el mismo hueco no cambia nada');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 'm5')), 'confirmed', 'y no crea reservas nuevas');
insert into r values ('m6res', tap_h.resched(tap_h.slot(101), 'tokR'));
select is((select v->>'ok' from r where k = 'm6res'), 'true', 'el hueco nuevo puede solapar con el de la propia reserva antigua');
insert into r values ('m7', to_jsonb(tap_h.mk(tap_h.slot(120), tap_h.slot(122), p_tok => 'tokE')));
insert into r values ('m7res', tap_h.resched(tap_h.slot(120), 'tokE', tap_h.u('eA2')));
select is((select count(*)::int from public.bookings where id = (select (v->>'booking_id')::uuid from r where k = 'm7res') and employee_id = tap_h.u('eA2')), 1, 'se puede cambiar de empleado en el mismo hueco');
insert into r values ('m8', to_jsonb(tap_h.mk(tap_h.slot(130), tap_h.slot(132), p_cust => tap_h.u('cuAcc'))));
select is(public.reschedule_as_customer(tap_h.slot(140), null, tap_h.u('uC'), (select (v#>>'{}')::uuid from r where k = 'm8'), null)->>'ok', 'true', 'la cuenta modifica su reserva por usuario + id');
select is(public.reschedule_as_customer(tap_h.slot(150), null, tap_h.u('uE'), (select (v#>>'{}')::uuid from r where k = 'm8'), null)->>'code', 'not_found', 'otro usuario no modifica la reserva ajena');
select is((select count(*)::int from private.rate_limit_hits), (select (v#>>'{}')::int from r where k = 'hits0'), 'modificar no cuenta como reserva nueva en los límites de uso');

-- REQ-013, REQ-016: personal ------------------------------------------------------
select tap_h.act('uO');
insert into r values ('i1', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA2'), tap_h.slot(160), 'Cliente tel.', 'tel@test.local', '+41 79 555 00 00', true));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'i1'), 'true', 'el owner registra una reserva para cualquier empleado');
select is(
  (select count(*)::int from public.bookings b join public.customers c on c.id = b.customer_id
    where b.id = (select (v->>'booking_id')::uuid from r where k = 'i1') and b.source = 'internal' and b.employee_id = tap_h.u('eA2')
      and c.sms_consent and c.sms_consent_source = 'staff_declared' and c.sms_consent_actor is not null and c.phone = '+41795550000'),
  1, 'la reserva es interna y el consentimiento queda como declarado por el personal, con actor');
select is((select v->>'token' is not null from r where k = 'i1'), true, 'con email hay enlace de reserva');
select tap_h.act('uE');
insert into r values ('i2', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA2'), tap_h.slot(162), 'Sin email', null, null, false));
insert into r values ('i3', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA1'), tap_h.slot(164), 'Para otro', null, null, false));
insert into r values ('i4', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA2'), tap_h.slot(160), 'Choca', null, null, false));
select tap_h.act('uO2');
insert into r values ('i5', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA1'), tap_h.slot(166), 'Otra empresa', null, null, false));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'i2'), 'true', 'un employee registra una reserva para sí mismo');
select is((select v->>'token' from r where k = 'i2'), null, 'sin email no hay enlace de reserva');
select is((select count(*)::int from private.booking_tokens where booking_id = (select (v->>'booking_id')::uuid from r where k = 'i2')), 0, 'y no se guarda ningún token');
select is((select v->>'code' from r where k = 'i3'), 'forbidden', 'un employee no registra reservas para otro empleado');
select is((select v->>'code' from r where k = 'i4'), 'slot_taken', 'la reserva interna respeta el anti solape');
select is((select v->>'code' from r where k = 'i5'), 'forbidden', 'el owner de otra empresa no registra reservas aquí');
select is((select count(*)::int from public.audit_log where action = 'booking.created' and entity_id = (select (v->>'booking_id')::uuid from r where k = 'i1')), 1, 'la reserva interna queda auditada');

-- Cancelación del salón: sin límite de tiempo
insert into r values ('s1', to_jsonb(tap_h.mk(now() + interval '1 hour', now() + interval '1 hour 30 minutes', 'eA2')));
select tap_h.act('uE');
insert into r values ('s1c', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's1')));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 's1c'), 'true', 'el empleado asignado cancela sin límite de tiempo');
select is((select count(*)::int from public.bookings where id = (select (v#>>'{}')::uuid from r where k = 's1') and status = 'cancelled' and cancelled_by_ref is not null), 1, 'queda registrado quién canceló');
select is((select count(*)::int from public.audit_log a join public.bookings b on b.id = a.entity_id where a.action = 'booking.cancelled' and a.entity_id = (select (v#>>'{}')::uuid from r where k = 's1') and a.actor_ref = b.cancelled_by_ref), 1, 'REQ-027: la cancelación del salón queda auditada con su actor');
insert into r values ('s2', to_jsonb(tap_h.mk(now() + interval '2 hours', now() + interval '2 hours 30 minutes', 'eA1')));
select tap_h.act('uE');
insert into r values ('s2c', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's2')));
select tap_h.act('uO2');
insert into r values ('s2d', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's2')));
select tap_h.act('uO');
insert into r values ('s2e', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's2')));
insert into r values ('s2f', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's2')));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 's2c'), 'not_found', 'un employee no cancela la reserva de otro empleado');
select is((select v->>'code' from r where k = 's2d'), 'not_found', 'el owner de otra empresa no cancela reservas ajenas');
select is((select v->>'ok' from r where k = 's2e'), 'true', 'el owner cancela cualquier reserva de su empresa');
select is((select v->>'changed' from r where k = 's2f'), 'false', 'cancelar otra vez no cambia nada');

-- Un miembro sin ficha de empleado no tiene ningún permiso sobre reservas (NULL en la autorización)
insert into r values ('s3', to_jsonb(tap_h.mk(tap_h.slot(170), tap_h.slot(172), 'eA1')));
select tap_h.act('uN');
insert into r values ('n1', public.cancel_as_staff((select (v#>>'{}')::uuid from r where k = 's3')));
insert into r values ('n2', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA1'), tap_h.slot(180), 'Intruso', null, null, false));
insert into r values ('n3', public.book_internal(tap_h.u('cA'), tap_h.u('sA'), tap_h.u('eA2'), tap_h.slot(182), 'Intruso 2', null, null, false));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'n1'), 'not_found', 'un miembro sin ficha de empleado no cancela reservas');
select is(tap_h.status((select (v#>>'{}')::uuid from r where k = 's3')), 'confirmed', 'y la reserva sigue confirmada');
select is((select v->>'code' from r where k = 'n2'), 'forbidden', 'un miembro sin ficha de empleado no registra reservas para otro');
select is((select v->>'code' from r where k = 'n3'), 'forbidden', 'ni para ningún otro empleado');
select is((select count(*)::int from public.bookings b join public.customers c on c.id = b.customer_id where c.name like 'Intruso%'), 0, 'no queda ninguna reserva del intruso');

-- Permisos de ejecución. Se comprueban con has_function_privilege: en la imagen local de Supabase (PostgreSQL 17.6)
-- ejecutar una función sin permiso de EXECUTE tumba el servidor con un segfault, así que no se prueba llamándola.
select is(
  (select count(*)::int from unnest(array[
    'public.book_public(uuid,uuid,uuid,timestamptz,text,text,text,text,boolean,uuid,text)',
    'public.cancel_as_customer(text,uuid,uuid)', 'public.reschedule_as_customer(timestamptz,text,uuid,uuid,uuid)',
    'public.book_internal(uuid,uuid,uuid,timestamptz,text,text,text,boolean)', 'public.cancel_as_staff(uuid)'
  ]) f where has_function_privilege('anon', f, 'EXECUTE')), 0, 'anon no ejecuta ninguna función de reservas');
select is(
  (select count(*)::int from unnest(array[
    'public.book_public(uuid,uuid,uuid,timestamptz,text,text,text,text,boolean,uuid,text)',
    'public.cancel_as_customer(text,uuid,uuid)', 'public.reschedule_as_customer(timestamptz,text,uuid,uuid,uuid)'
  ]) f where has_function_privilege('authenticated', f, 'EXECUTE')), 0, 'authenticated no ejecuta las funciones del servidor');
select is(
  (select count(*)::int from unnest(array[
    'public.book_internal(uuid,uuid,uuid,timestamptz,text,text,text,boolean)', 'public.cancel_as_staff(uuid)'
  ]) f where has_function_privilege('service_role', f, 'EXECUTE')), 0, 'service_role no ejecuta las funciones del personal');
select is(
  (select count(*)::int from unnest(array[
    'public.book_public(uuid,uuid,uuid,timestamptz,text,text,text,text,boolean,uuid,text)',
    'public.cancel_as_customer(text,uuid,uuid)', 'public.reschedule_as_customer(timestamptz,text,uuid,uuid,uuid)'
  ]) f where has_function_privilege('service_role', f, 'EXECUTE')), 3, 'service_role ejecuta las tres funciones del servidor');
select is(
  (select count(*)::int from unnest(array[
    'public.book_internal(uuid,uuid,uuid,timestamptz,text,text,text,boolean)', 'public.cancel_as_staff(uuid)'
  ]) f where has_function_privilege('authenticated', f, 'EXECUTE')), 2, 'authenticated ejecuta las dos funciones del personal');

select * from finish();
rollback;
