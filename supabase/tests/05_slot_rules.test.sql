-- T-03 etapa 2: regla de hueco private.slot_rule_violation (REQ-009, REQ-011). T-04 la reutilizará para la disponibilidad.
-- Devuelve null si el hueco es válido o un código estable. Recibe el reloj (p_now) para poder fijarlo en las pruebas.
begin;
select plan(36);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function pg_temp.v(p_start text, p_now text default '2026-01-05 08:00:00+00', p_emp text default 'eA', p_svc text default 'sA', p_co text default 'cA')
returns text language sql as $$
  select private.slot_rule_violation(pg_temp.u(p_co), pg_temp.u(p_svc), pg_temp.u(p_emp), p_start::timestamptz, p_now::timestamptz)
$$;

insert into auth.users (id, email) values (pg_temp.u('uA'), 'a@test.local'), (pg_temp.u('uM'), 'm@test.local');
insert into public.companies (id, slug, name) values (pg_temp.u('cA'), 'salon-a', 'Salon A'), (pg_temp.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role, active) values
  (pg_temp.u('cA'), pg_temp.u('uA'), 'owner', true),
  (pg_temp.u('cA'), pg_temp.u('uM'), 'employee', false);
insert into public.employees (id, company_id, user_id, display_name, active) values
  (pg_temp.u('eA'), pg_temp.u('cA'), pg_temp.u('uA'), 'Ana', true),
  (pg_temp.u('eN'), pg_temp.u('cA'), null, 'Sin servicio', true),
  (pg_temp.u('eX'), pg_temp.u('cA'), null, 'Inactivo', false),
  (pg_temp.u('eM'), pg_temp.u('cA'), pg_temp.u('uM'), 'Membresía inactiva', true);
insert into public.services (id, company_id, name, duration_min, active) values
  (pg_temp.u('sA'), pg_temp.u('cA'), 'Corte', 30, true),
  (pg_temp.u('sOff'), pg_temp.u('cA'), 'Retirado', 30, false),
  (pg_temp.u('sB'), pg_temp.u('cB'), 'Corte B', 30, true);
insert into public.employee_services (company_id, employee_id, service_id) values
  (pg_temp.u('cA'), pg_temp.u('eA'), pg_temp.u('sA')),
  (pg_temp.u('cA'), pg_temp.u('eA'), pg_temp.u('sOff')),
  (pg_temp.u('cA'), pg_temp.u('eX'), pg_temp.u('sA')),
  (pg_temp.u('cA'), pg_temp.u('eM'), pg_temp.u('sA'));
-- Ana: lunes 09:00-12:00 y 14:10-18:00, domingo todo el día
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values
  (pg_temp.u('cA'), pg_temp.u('eA'), 1, 540, 720),
  (pg_temp.u('cA'), pg_temp.u('eA'), 1, 850, 1080),
  (pg_temp.u('cA'), pg_temp.u('eA'), 7, 0, 1440),
  (pg_temp.u('cA'), pg_temp.u('eA'), 5, 540, 720),
  (pg_temp.u('cA'), pg_temp.u('eA'), 6, 540, 720),
  (pg_temp.u('cA'), pg_temp.u('eX'), 1, 540, 720),
  (pg_temp.u('cA'), pg_temp.u('eM'), 1, 540, 720);
-- ausencia el lunes 2026-01-19 de 09:00 a 10:00 hora local (08:00Z a 09:00Z)
insert into public.absences (company_id, employee_id, period) values
  (pg_temp.u('cA'), pg_temp.u('eA'), tstzrange('2026-01-19 08:00:00+00', '2026-01-19 09:00:00+00'));

-- Horario y alineado a 15 minutos desde el inicio de cada tramo (lunes 2026-01-12, invierno: hora local = UTC + 1)
select is(pg_temp.v('2026-01-12 08:00:00+00'), null, 'lunes 09:00 es un hueco válido');
select is(pg_temp.v('2026-01-12 08:15:00+00'), null, 'lunes 09:15 es un hueco válido');
select is(pg_temp.v('2026-01-12 08:07:00+00'), 'outside_schedule', 'lunes 09:07 no está alineado a 15 minutos');
select is(pg_temp.v('2026-01-12 10:30:00+00'), null, 'lunes 11:30 termina justo al cierre y es válido');
select is(pg_temp.v('2026-01-12 10:45:00+00'), 'outside_schedule', 'lunes 11:45 se sale del tramo');
select is(pg_temp.v('2026-01-12 13:10:00+00'), null, 'lunes 14:10 es el inicio del segundo tramo');
select is(pg_temp.v('2026-01-12 13:25:00+00'), null, 'lunes 14:25 está alineado desde 14:10');
select is(pg_temp.v('2026-01-12 13:15:00+00'), 'outside_schedule', 'lunes 14:15 no está alineado desde 14:10');
select is(pg_temp.v('2026-01-13 08:00:00+00'), 'outside_schedule', 'el martes no hay horario');
select is(pg_temp.v('2026-01-12 08:00:05+00'), 'outside_schedule', 'un hueco con segundos se rechaza');

-- Pasado y horizonte (D-4: 60 días; el 2026-01-05 + 60 = 2026-03-06)
select is(pg_temp.v('2026-01-05 07:00:00+00', '2026-01-05 08:00:00+00'), 'in_past', 'una hora pasada se rechaza');
select is(pg_temp.v('2026-01-05 08:00:00+00', '2026-01-05 08:00:00+00'), 'in_past', 'justo ahora se rechaza');
select is(pg_temp.v('2026-03-02 08:00:00+00'), null, 'lunes 2 de marzo está dentro del horizonte');
select is(pg_temp.v('2026-03-09 08:00:00+00'), 'beyond_horizon', 'lunes 9 de marzo está fuera del horizonte');
select is(pg_temp.v('2026-03-06 08:00:00+00'), null, 'el último día del horizonte (viernes 6 de marzo) es válido');
select is(pg_temp.v('2026-03-07 08:00:00+00'), 'beyond_horizon', 'el día siguiente al último del horizonte se rechaza');

-- Servicio y empleado
select is(pg_temp.v('2026-01-12 08:00:00+00', p_svc => 'sOff'), 'service_unavailable', 'servicio desactivado');
select is(pg_temp.v('2026-01-12 08:00:00+00', p_svc => 'sB'), 'service_unavailable', 'servicio de otra empresa');
select is(pg_temp.v('2026-01-12 08:00:00+00', p_emp => 'eN'), 'employee_unavailable', 'empleado que no hace el servicio');
select is(pg_temp.v('2026-01-12 08:00:00+00', p_emp => 'eX'), 'employee_unavailable', 'empleado inactivo');
select is(pg_temp.v('2026-01-12 08:00:00+00', p_emp => 'eM'), 'employee_unavailable', 'empleado con membresía inactiva (S-02)');

-- Ausencias
select is(pg_temp.v('2026-01-19 08:00:00+00'), 'absent', 'hueco dentro de una ausencia');
select is(pg_temp.v('2026-01-19 08:30:00+00'), 'absent', 'hueco que solapa con una ausencia');
select is(pg_temp.v('2026-01-19 09:00:00+00'), null, 'hueco contiguo a la ausencia es válido');

-- Cambio de hora de octubre (domingo 2026-10-25: a las 03:00 CEST pasa a las 02:00 CET)
select is(pg_temp.v('2026-10-25 00:15:00+00', '2026-10-20 08:00:00+00'), null, 'octubre: 02:15 CEST (primera aparición) es válido');
select is(pg_temp.v('2026-10-25 01:15:00+00', '2026-10-20 08:00:00+00'), 'ambiguous_time', 'octubre: 02:15 CET (segunda aparición) se rechaza');
select is(pg_temp.v('2026-10-25 00:45:00+00', '2026-10-20 08:00:00+00'), 'clock_change', 'octubre: un servicio que cruza el cambio de hora se rechaza');
select is(pg_temp.v('2026-10-25 02:00:00+00', '2026-10-20 08:00:00+00'), null, 'octubre: 03:00 CET es válido');
select is(
  (select count(*)::int from generate_series('2026-10-25 01:00:00+00'::timestamptz, '2026-10-25 01:45:00+00'::timestamptz, interval '15 minutes') g
    where pg_temp.v(g::text, '2026-10-20 08:00:00+00') is null),
  0, 'octubre: la hora repetida no ofrece ningún hueco en su segunda aparición');

-- Cambio de hora de marzo (domingo 2026-03-29: a las 02:00 CET pasa a las 03:00 CEST)
select is(
  (select count(*)::int from generate_series('2026-03-28 23:00:00+00'::timestamptz, '2026-03-29 21:45:00+00'::timestamp with time zone, interval '15 minutes') g
    where pg_temp.v(g::text, '2026-03-20 08:00:00+00') is null
      and extract(hour from g at time zone 'Europe/Zurich') = 2),
  0, 'marzo: la hora local inexistente no ofrece huecos');
select is(
  (select count(*)::int from generate_series('2026-03-28 23:00:00+00'::timestamptz, '2026-03-29 21:45:00+00'::timestamp with time zone, interval '15 minutes') g
    where pg_temp.v(g::text, '2026-03-20 08:00:00+00') is null),
  89, 'marzo: el día de 23 horas ofrece 89 huecos de 30 minutos');
select is(pg_temp.v('2026-03-29 00:30:00+00', '2026-03-20 08:00:00+00'), 'clock_change', 'marzo: un servicio que cruza el cambio de hora se rechaza');
select is(pg_temp.v('2026-03-29 01:00:00+00', '2026-03-20 08:00:00+00'), null, 'marzo: 03:00 CEST es válido');

-- La regla es interna: nadie la ejecuta desde la API
select is(has_function_privilege('anon', 'private.slot_rule_violation(uuid, uuid, uuid, timestamptz, timestamptz)', 'EXECUTE'), false, 'anon no ejecuta la regla de hueco');
select is(has_function_privilege('authenticated', 'private.slot_rule_violation(uuid, uuid, uuid, timestamptz, timestamptz)', 'EXECUTE'), false, 'authenticated no ejecuta la regla de hueco');
select is(has_function_privilege('service_role', 'private.slot_rule_violation(uuid, uuid, uuid, timestamptz, timestamptz)', 'EXECUTE'), false, 'service_role no ejecuta la regla de hueco directamente');

select * from finish();
rollback;
