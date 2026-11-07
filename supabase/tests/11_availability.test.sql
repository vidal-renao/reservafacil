-- T-04: disponibilidad (REQ-009, REQ-034 datos, D-4). Las funciones públicas usan now(); las pruebas con relojes fijos
-- (cambios de hora) llaman a private.free_slots, que recibe el reloj. Los días se construyen relativos a hoy (hora de Zurich).
begin;
select plan(61);

-- Ayudante para llamar como anon o authenticated. En la imagen local de Supabase (PostgreSQL 17.6), ejecutar una función
-- sin permiso EXECUTE tumba el servidor, así que no se ejecuta si el rol no tiene el permiso: la prueba falla con -1.
create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.rowcount(p_sql text, p_fn text) returns int language plpgsql as $$
declare
  n int;
begin
  if not has_function_privilege(current_user, p_fn, 'EXECUTE') then
    return -1;
  end if;
  execute p_sql into n;
  return n;
end $$;
grant execute on function tap_h.rowcount(text, text) to anon, authenticated;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Europe/Zurich')::date $$;
-- instante a partir de una fecha y hora local de Zurich
create function pg_temp.lt(d date, h int, m int default 0) returns timestamptz language sql immutable as $$
  select (d::timestamp + make_interval(hours => h, mins => m)) at time zone 'Europe/Zurich'
$$;
create function pg_temp.slots(p_emp text, p_day date, p_svc text default 'sA', p_slug text default 'salon-a') returns int language sql stable as $$
  select count(*)::int from public.available_slots(p_slug, pg_temp.u(p_svc), case when p_emp is null then null else pg_temp.u(p_emp) end, p_day)
$$;
create function pg_temp.days(p_emp text, p_from date, p_to date, p_svc text default 'sA') returns int language sql stable as $$
  select count(*)::int from public.available_days('salon-a', pg_temp.u(p_svc), case when p_emp is null then null else pg_temp.u(p_emp) end, p_from, p_to)
$$;

insert into auth.users (id, email) values (pg_temp.u('uA'), 'a@test.local'), (pg_temp.u('uM'), 'm@test.local');
insert into public.companies (id, slug, name) values (pg_temp.u('cA'), 'salon-a', 'Salon A'), (pg_temp.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role, active) values
  (pg_temp.u('cA'), pg_temp.u('uA'), 'owner', true), (pg_temp.u('cA'), pg_temp.u('uM'), 'employee', false);
insert into public.employees (id, company_id, user_id, display_name, active) values
  (pg_temp.u('E1'), pg_temp.u('cA'), pg_temp.u('uA'), 'E1', true),
  (pg_temp.u('E2'), pg_temp.u('cA'), null, 'E2', true),
  (pg_temp.u('E3'), pg_temp.u('cA'), null, 'E3 todo el día', true),
  (pg_temp.u('E4'), pg_temp.u('cA'), null, 'E4 desde las 14:10', true),
  (pg_temp.u('E5'), pg_temp.u('cA'), null, 'E5 hasta medianoche', true),
  (pg_temp.u('E6'), pg_temp.u('cA'), null, 'E6 una hora', true),
  (pg_temp.u('E8'), pg_temp.u('cA'), null, 'E8 lunes a viernes', true),
  (pg_temp.u('E9'), pg_temp.u('cA'), null, 'E9', true),
  (pg_temp.u('E10'), pg_temp.u('cA'), null, 'E10 dos tramos', true),
  (pg_temp.u('eInact'), pg_temp.u('cA'), null, 'Inactivo', false),
  (pg_temp.u('eMem'), pg_temp.u('cA'), pg_temp.u('uM'), 'Membresía inactiva', true),
  (pg_temp.u('eNoSvc'), pg_temp.u('cA'), null, 'No hace el servicio', true),
  (pg_temp.u('eB'), pg_temp.u('cB'), null, 'Otra empresa', true);
insert into public.services (id, company_id, name, duration_min, active) values
  (pg_temp.u('sA'), pg_temp.u('cA'), 'Corte', 30, true),
  (pg_temp.u('sA60'), pg_temp.u('cA'), 'Tinte', 60, true),
  (pg_temp.u('sPair'), pg_temp.u('cA'), 'Solo E1 y E2', 30, true),
  (pg_temp.u('sOff'), pg_temp.u('cA'), 'Retirado', 30, false),
  (pg_temp.u('sB'), pg_temp.u('cB'), 'Corte B', 30, true);
insert into public.employee_services (company_id, employee_id, service_id)
select pg_temp.u('cA'), pg_temp.u(e), pg_temp.u(s)
from unnest(array['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E8', 'E9', 'E10', 'eInact', 'eMem']) e, unnest(array['sA', 'sOff']) s;
insert into public.employee_services (company_id, employee_id, service_id) values
  (pg_temp.u('cA'), pg_temp.u('E1'), pg_temp.u('sA60')), (pg_temp.u('cB'), pg_temp.u('eB'), pg_temp.u('sB')),
  (pg_temp.u('cA'), pg_temp.u('E1'), pg_temp.u('sPair')), (pg_temp.u('cA'), pg_temp.u('E2'), pg_temp.u('sPair'));
-- horarios: se insertan para todos los días de la semana salvo E8 (lunes a viernes)
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select pg_temp.u('cA'), pg_temp.u(e), d, a, b
from (values ('E1', 540, 720), ('E2', 540, 720), ('E3', 0, 1440), ('E4', 850, 970), ('E5', 1380, 1440), ('E6', 540, 600), ('E9', 540, 720),
             ('eInact', 540, 720), ('eMem', 540, 720), ('eNoSvc', 540, 720)) v (e, a, b), generate_series(1, 7) d;
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select pg_temp.u('cA'), pg_temp.u('E8'), d, 600, 720 from generate_series(1, 5) d;
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select pg_temp.u('cA'), pg_temp.u('E10'), d, a, b from generate_series(1, 7) d, (values (540, 600), (840, 900)) t (a, b);
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select pg_temp.u('cB'), pg_temp.u('eB'), d, 540, 720 from generate_series(1, 7) d;
insert into public.customers (id, company_id, name) values (pg_temp.u('cu'), pg_temp.u('cA'), 'Cliente');

-- Reservas y ausencias de partida (días relativos a hoy)
create function pg_temp.bk(emp text, d date, h1 int, m1 int, h2 int, m2 int, st text default 'confirmed') returns void language sql as $$
  insert into public.bookings (company_id, customer_id, employee_id, service_id, period, status, cancelled_at)
  values (pg_temp.u('cA'), pg_temp.u('cu'), pg_temp.u(emp), pg_temp.u('sA'), tstzrange(pg_temp.lt(d, h1, m1), pg_temp.lt(d, h2, m2)), st,
          case when st = 'cancelled' then now() end)
$$;
select pg_temp.bk('E1', pg_temp.today() + 11, 10, 0, 10, 30);
select pg_temp.bk('E1', pg_temp.today() + 12, 10, 0, 10, 30, 'cancelled');
select pg_temp.bk('E1', pg_temp.today() + 13, 10, 0, 10, 30, 'rescheduled');
insert into public.absences (company_id, employee_id, period) values
  (pg_temp.u('cA'), pg_temp.u('E1'), tstzrange(pg_temp.lt(pg_temp.today() + 14, 11, 0), pg_temp.lt(pg_temp.today() + 14, 11, 30)));
select pg_temp.bk('E1', pg_temp.today() + 15, 10, 0, 10, 30);
select pg_temp.bk('E2', pg_temp.today() + 16, 10, 0, 10, 30);
select pg_temp.bk('E1', pg_temp.today() + 16, 10, 0, 10, 30);
select pg_temp.bk('E1', pg_temp.today() + 17, 10, 0, 10, 30);
select pg_temp.bk('E6', pg_temp.today() + 20, 9, 0, 9, 30);
select pg_temp.bk('E6', pg_temp.today() + 20, 9, 30, 10, 0);
insert into public.absences (company_id, employee_id, period) values
  (pg_temp.u('cA'), pg_temp.u('E9'), tstzrange(pg_temp.lt(pg_temp.today() + 21, 0, 0), pg_temp.lt(pg_temp.today() + 22, 0, 0)));

-- Huecos de un día ------------------------------------------------------------------------------------------
select is(pg_temp.slots('E1', pg_temp.today() + 10), 11, 'un día sin reservas: 09:00 a 12:00 en pasos de 15 minutos con un servicio de 30 minutos da 11 huecos');
select is(
  (select to_char(min(s) at time zone 'Europe/Zurich', 'HH24:MI') || '-' || to_char(max(s) at time zone 'Europe/Zurich', 'HH24:MI')
     from public.available_slots('salon-a', pg_temp.u('sA'), pg_temp.u('E1'), pg_temp.today() + 10) s),
  '09:00-11:30', 'el primero es a las 09:00 y el último a las 11:30 (termina justo al cierre)');
select is(
  (select array_agg(s) = array_agg(distinct s order by s) from public.available_slots('salon-a', pg_temp.u('sA'), null, pg_temp.today() + 10) s),
  true, 'los huecos salen ordenados y sin repetir (se compara el orden real de salida, sin ORDER BY interno)');
select is(pg_temp.slots('E10', pg_temp.today() + 10), 6, 'dos tramos el mismo día: 09:00-10:00 y 14:00-15:00 dan 3 + 3 huecos');
select is(pg_temp.slots('E1', pg_temp.today() + 11), 8, 'una reserva confirmada de 10:00 a 10:30 quita los huecos de 09:45, 10:00 y 10:15');
select is(
  (select count(*)::int from public.available_slots('salon-a', pg_temp.u('sA'), pg_temp.u('E1'), pg_temp.today() + 11) s
    where to_char(s at time zone 'Europe/Zurich', 'HH24:MI') in ('09:30', '10:30')), 2, 'pero 09:30 (termina a las 10:00) y 10:30 (empieza justo al terminar) siguen libres');
select is(pg_temp.slots('E1', pg_temp.today() + 12), 11, 'una reserva cancelada no bloquea');
select is(pg_temp.slots('E1', pg_temp.today() + 13), 11, 'una reserva modificada no bloquea');
select is(pg_temp.slots('E1', pg_temp.today() + 14), 8, 'una ausencia de 11:00 a 11:30 quita los huecos de 10:45, 11:00 y 11:15');

-- Cualquier empleado y filtros
select is(pg_temp.slots(null, pg_temp.today() + 15, 'sPair'), 11, 'cualquier empleado: si E2 está libre, el hueco de E1 ocupado sigue ofreciéndose');
select is(pg_temp.slots('E1', pg_temp.today() + 15), 8, 'pidiendo a E1 ocupado, faltan sus tres huecos');
select is(pg_temp.slots('E2', pg_temp.today() + 15), 11, 'pidiendo a E2, no se ve la reserva de E1');
select is(pg_temp.slots(null, pg_temp.today() + 16, 'sPair'), 8, 'cualquier empleado: con todos ocupados a las 10:00 faltan esos huecos');
select is(pg_temp.slots('eInact', pg_temp.today() + 10), 0, 'un empleado inactivo no ofrece huecos');
select is(pg_temp.slots('eMem', pg_temp.today() + 10), 0, 'un empleado con membresía inactiva no ofrece huecos');
select is(pg_temp.slots('eNoSvc', pg_temp.today() + 10), 0, 'un empleado que no hace el servicio no ofrece huecos');
select is(pg_temp.slots('eB', pg_temp.today() + 10), 0, 'un empleado de otra empresa no ofrece huecos');
select is(pg_temp.slots(null, pg_temp.today() + 10, 'sOff'), 0, 'un servicio desactivado no ofrece huecos');
select is(pg_temp.slots(null, pg_temp.today() + 10, 'sB'), 0, 'un servicio de otra empresa no ofrece huecos');
select is(pg_temp.slots(null, pg_temp.today() + 10, 'sA', 'no-existe'), 0, 'un slug inexistente no ofrece huecos');
select is(pg_temp.slots('E1', pg_temp.today() + 10, 'sA60'), 9, 'un servicio de 60 minutos da 9 huecos entre las 09:00 y las 12:00');
select is(pg_temp.slots('E1', pg_temp.today() + 11, 'sA60'), 4, 'un servicio de 60 minutos junto a una reserva de 10:00 a 10:30 solo cabe a las 09:00, 10:30, 10:45 y 11:00');

-- Alineado y límites del tramo
select is(
  (select to_char(min(s) at time zone 'Europe/Zurich', 'HH24:MI') || ' x' || count(*) from public.available_slots('salon-a', pg_temp.u('sA'), pg_temp.u('E4'), pg_temp.today() + 10) s),
  '14:10 x7', 'el alineado cuenta desde el inicio del tramo (14:10, 14:25...)');
select is(pg_temp.slots('E5', pg_temp.today() + 10), 3, 'un tramo que acaba a medianoche da 23:00, 23:15 y 23:30');

-- Hoy y horizonte (D-4: 60 días)
select is((select count(*)::int from public.available_slots('salon-a', pg_temp.u('sA'), pg_temp.u('E3'), pg_temp.today()) s where s <= now()), 0, 'hoy no se ofrece ningún hueco pasado');
select is((select count(*)::int from public.available_slots('salon-a', pg_temp.u('sA'), pg_temp.u('E3'), pg_temp.today() - 1)), 0, 'ayer no ofrece huecos');
select cmp_ok(pg_temp.slots('E1', pg_temp.today() + 60), '>', 0, 'el último día del horizonte (hoy + 60) ofrece huecos');
select is(pg_temp.slots('E1', pg_temp.today() + 61), 0, 'el día siguiente al horizonte no ofrece huecos');

-- Días con huecos (REQ-034) --------------------------------------------------------------------------------
select is(pg_temp.days('E1', pg_temp.today() + 1, pg_temp.today() + 14), 14, 'E1 tiene huecos los 14 días');
select is(
  pg_temp.days('E8', pg_temp.today() + 1, pg_temp.today() + 14),
  (select count(*)::int from generate_series(pg_temp.today() + 1, pg_temp.today() + 14, interval '1 day') d where extract(isodow from d) <= 5),
  'solo salen los días laborables del horario de E8');
select is(pg_temp.days('E6', pg_temp.today() + 20, pg_temp.today() + 20), 0, 'un día completamente reservado no sale en la lista');
select is(pg_temp.days('E6', pg_temp.today() + 19, pg_temp.today() + 21), 2, 'y los días de alrededor sí');
select is(pg_temp.days('E9', pg_temp.today() + 21, pg_temp.today() + 21), 0, 'un día con una ausencia de todo el día no sale en la lista');
select is(pg_temp.days('E1', pg_temp.today() + 58, pg_temp.today() + 64), 3, 'solo salen los días dentro del horizonte (hoy + 58, 59 y 60)');
select is(pg_temp.days(null, pg_temp.today() + 16, pg_temp.today() + 16), 1, 'cualquier empleado: el día sale si alguien tiene huecos');
select is(pg_temp.days('E1', pg_temp.today() + 14, pg_temp.today() + 1), 0, 'un rango invertido devuelve vacío');
select is(pg_temp.days('E1', pg_temp.today(), pg_temp.today() + 63), 0, 'un rango de más de 62 días devuelve vacío');
select is(pg_temp.days('E1', pg_temp.today() + 1, pg_temp.today() + 62), 60, 'un rango de exactamente 62 días se admite (y llega hasta el horizonte: 60 días)');
select is(pg_temp.days('E1', pg_temp.today() + 1, pg_temp.today() + 63), 0, 'un rango de 63 días devuelve vacío');
select is((select count(*)::int from public.available_slots('salon-a', pg_temp.u('sA'), null, null)), 0, 'available_slots con fecha nula devuelve vacío, no todo el horizonte (D-01)');
select is((select count(*)::int from public.available_slots('salon-a', pg_temp.u('sA'), null, 'infinity')), 0, 'available_slots con fecha infinita devuelve vacío');
select is((select count(*)::int from public.available_days('salon-a', pg_temp.u('sA'), null, '-infinity', 'infinity')), 0, 'available_days con fechas infinitas devuelve vacío, sin error interno (D-05)');
select is(pg_temp.days('E1', null, pg_temp.today() + 3), 0, 'un rango sin fecha de inicio devuelve vacío');
select is(pg_temp.days(null, pg_temp.today() + 10, pg_temp.today() + 12, 'sOff'), 0, 'un servicio desactivado no tiene días');

-- Cambios de hora con reloj fijo (private.free_slots recibe el reloj)
select is(
  (select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E3'), date '2026-03-29', date '2026-03-29', timestamptz '2026-03-20 08:00:00+00')),
  89, 'marzo: el día de 23 horas ofrece 89 huecos de 30 minutos');
select is(
  (select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E3'), date '2026-03-29', date '2026-03-29', timestamptz '2026-03-20 08:00:00+00') f
    where extract(hour from f.slot_start at time zone 'Europe/Zurich') = 2), 0, 'marzo: ninguna hora local 02:xx (no existe)');
select is(
  (select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E3'), date '2026-10-25', date '2026-10-25', timestamptz '2026-10-20 08:00:00+00')),
  93, 'octubre: el día de 25 horas ofrece 93 huecos (la hora repetida solo en su primera aparición)');
select is(
  (select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E3'), date '2026-10-25', date '2026-10-25', timestamptz '2026-10-20 08:00:00+00') f
    where f.slot_start >= timestamptz '2026-10-25 00:00:00+00' and f.slot_start < timestamptz '2026-10-25 00:30:00+00'), 2,
  'octubre: se ofrecen 02:00 y 02:15 CEST (primera aparición)');
select is(
  (select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E3'), date '2026-10-25', date '2026-10-25', timestamptz '2026-10-20 08:00:00+00') f
    where f.slot_start >= timestamptz '2026-10-25 01:00:00+00' and f.slot_start < timestamptz '2026-10-25 02:00:00+00'), 0,
  'octubre: no se ofrece ninguno de la segunda aparición (02:00 a 02:45 CET)');

-- La parada anticipada de available_days no cambia el resultado: los días son exactamente los días con huecos
select is(
  (select array_agg(d order by d) from public.available_days('salon-a', pg_temp.u('sA'), null, pg_temp.today() + 1, pg_temp.today() + 40) d),
  (select array_agg(distinct (f.slot_start at time zone 'Europe/Zurich')::date order by (f.slot_start at time zone 'Europe/Zurich')::date)
     from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), null, pg_temp.today() + 1, pg_temp.today() + 40, now()) f),
  'available_days devuelve exactamente los días que tienen algún hueco en free_slots');
select is(
  (select array_agg(d order by d) from public.available_days('salon-a', pg_temp.u('sA'), pg_temp.u('E6'), pg_temp.today() + 15, pg_temp.today() + 25) d),
  (select array_agg(distinct (f.slot_start at time zone 'Europe/Zurich')::date order by (f.slot_start at time zone 'Europe/Zurich')::date)
     from private.free_slots(pg_temp.u('cA'), pg_temp.u('sA'), pg_temp.u('E6'), pg_temp.today() + 15, pg_temp.today() + 25, now()) f),
  'lo mismo para un empleado con un día completo reservado');

-- Todo hueco ofrecido se puede reservar con la misma ruta que usa book_public (private.try_book). Cada intento se deshace.
create function pg_temp.unbookable(p_days int) returns int language plpgsql as $$
declare
  r record;
  bad int := 0;
  res jsonb;
begin
  for r in select * from private.free_slots(pg_temp.u('cA'), pg_temp.u('sPair'), null, pg_temp.today() + 1, pg_temp.today() + p_days, now()) loop
    begin
      res := private.try_book(pg_temp.u('cA'), pg_temp.u('sPair'), r.employee_id, r.slot_start, pg_temp.u('cu'), 'public', null, false);
      if not (res->>'ok')::boolean then
        bad := bad + 1;
      end if;
      raise exception 'deshacer el intento' using errcode = 'P0T01';
    exception when sqlstate 'P0T01' then
      null;
    end;
  end loop;
  return bad;
end $$;
select cmp_ok((select count(*)::int from private.free_slots(pg_temp.u('cA'), pg_temp.u('sPair'), null, pg_temp.today() + 1, pg_temp.today() + 20, now())), '>', 200, 'hay muchos huecos que comprobar');
select is(pg_temp.unbookable(20), 0, 'ningún hueco ofrecido en 20 días es rechazado al reservarlo');

-- Privacidad y permisos
select is(
  (select count(*)::int from pg_proc p
    where p.oid in ('public.available_slots(text,uuid,uuid,date)'::regprocedure, 'public.available_days(text,uuid,uuid,date,date)'::regprocedure)
      and p.prosecdef and p.proconfig @> array['search_path=""']),
  2, 'las dos funciones públicas son SECURITY DEFINER con search_path vacío');
set local role anon;
select is(tap_h.rowcount($q$select count(*)::int from public.available_slots('salon-a', md5('sA')::uuid, md5('E1')::uuid, (now() at time zone 'Europe/Zurich')::date + 10)$q$, 'public.available_slots(text,uuid,uuid,date)'), 11, 'anon consulta los huecos sin acceso a las tablas');
select is(tap_h.rowcount($q$select count(*)::int from public.available_days('salon-a', md5('sA')::uuid, md5('E1')::uuid, (now() at time zone 'Europe/Zurich')::date + 1, (now() at time zone 'Europe/Zurich')::date + 14)$q$, 'public.available_days(text,uuid,uuid,date,date)'), 14, 'anon consulta los días libres');
reset role;
set local role authenticated;
select is(tap_h.rowcount($q$select count(*)::int from public.available_slots('salon-a', md5('sA')::uuid, md5('E1')::uuid, (now() at time zone 'Europe/Zurich')::date + 10)$q$, 'public.available_slots(text,uuid,uuid,date)'), 11, 'authenticated consulta los huecos');
reset role;
select is(pg_get_function_result('public.available_slots(text,uuid,uuid,date)'::regprocedure), 'TABLE(slot_start timestamp with time zone)', 'available_slots solo devuelve horas: ni empleados ni datos de otras reservas');
select is(pg_get_function_result('public.available_days(text,uuid,uuid,date,date)'::regprocedure), 'TABLE(day date)', 'available_days solo devuelve fechas');
select is(
  (select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, 'public.available_slots(text,uuid,uuid,date)', 'EXECUTE') and has_function_privilege(r, 'public.available_days(text,uuid,uuid,date,date)', 'EXECUTE')),
  3, 'anon, authenticated y service_role pueden consultar la disponibilidad');
select is(
  (select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, 'private.free_slots(uuid,uuid,uuid,date,date,timestamptz,integer,uuid)', 'EXECUTE')),
  0, 'nadie ejecuta private.free_slots desde la API');

select * from finish();
rollback;
