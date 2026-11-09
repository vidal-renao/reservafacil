-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106152426_availability_hardening.sql. No editar a mano.
-- T-04: correcciones de la revisión independiente.
--
-- D-01  available_slots con fecha nula devolvía todo el horizonte (greatest/least ignoran los NULL) y esquivaba el límite
--       de la función. Ahora una fecha nula o infinita devuelve vacío, y free_slots lo exige también por sí misma.
-- D-05  available_days con fechas infinitas lanzaba un error interno ("cannot subtract infinite dates").
-- D-02  El calendario de días tardaba más que el statement_timeout de anon (3 s) en un salón grande. Dos cambios:
--       · available_days solo necesita saber SI un día tiene algún hueco, así que free_slots admite un límite de filas y
--         la consulta se detiene en el primer hueco válido de cada día (antes calculaba todos).
--       · Índice GiST sobre absences (employee_id, period): la regla de hueco consulta las ausencias por candidato.
--       Para que el límite pueda cortar la consulta, free_slots ya no usa DISTINCT. Los candidatos de una hora local
--       inexistente (marzo) se descartan comprobando que el instante vuelve a la misma hora local.

create index absences_employee_period_idx on reservafacil.absences using gist (employee_id, period);

drop function reservafacil_private.free_slots(uuid, uuid, uuid, date, date, timestamptz);

create function reservafacil_private.free_slots(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_from date,
  p_to date,
  p_now timestamptz,
  p_limit integer default null
) returns table (slot_start timestamptz, employee_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select c.booking_horizon_days as horizon, s.duration_min as duration,
           (p_now at time zone 'Europe/Zurich')::date as today
    from reservafacil.companies c
    join reservafacil.services s on s.company_id = c.id
    where c.id = p_company and s.id = p_service and s.active
  ),
  bounds as (
    select greatest(p_from, today) as d0, least(p_to, today + horizon) as d1, duration
    from params
    where p_from is not null and p_to is not null and isfinite(p_from) and isfinite(p_to)
  ),
  emps as (
    select e.id
    from reservafacil.employees e
    join reservafacil.employee_services es on es.employee_id = e.id and es.service_id = p_service
    where e.company_id = p_company and e.active and (p_employee is null or e.id = p_employee)
      and (
        e.user_id is null
        or exists (select 1 from reservafacil.memberships m where m.company_id = e.company_id and m.user_id = e.user_id and m.active)
      )
  ),
  days as (
    select d::date as day, b.duration
    from bounds b, generate_series(b.d0::timestamp, b.d1::timestamp, interval '1 day') d
    where b.d0 <= b.d1
  ),
  local_starts as (
    select e.id as emp, d.duration,
           d.day::timestamp + make_interval(mins => w.start_min + k * 15) as local_start
    from days d
    cross join emps e
    join reservafacil.weekly_schedules w
      on w.company_id = p_company and w.employee_id = e.id and w.weekday = extract(isodow from d.day)::int
    cross join lateral generate_series(0, greatest((w.end_min - w.start_min - d.duration) / 15, -1)) k
    where w.start_min + k * 15 + d.duration <= w.end_min
  ),
  candidates as (
    select ls.emp, ls.duration, ls.local_start,
           case
             when ((ls.local_start at time zone 'Europe/Zurich') - interval '1 hour') at time zone 'Europe/Zurich' = ls.local_start
               then (ls.local_start at time zone 'Europe/Zurich') - interval '1 hour'
             else ls.local_start at time zone 'Europe/Zurich'
           end as instant
    from local_starts ls
  )
  select c.instant, c.emp
  from candidates c
  where (c.instant at time zone 'Europe/Zurich') = c.local_start
    and reservafacil_private.slot_rule_violation(p_company, p_service, c.emp, c.instant, p_now) is null
    and not exists (
      select 1 from reservafacil.bookings b
      where b.employee_id = c.emp and b.status = 'confirmed'
        and b.period && tstzrange(c.instant, c.instant + make_interval(mins => c.duration))
    )
  limit p_limit
$$;

revoke all on function reservafacil_private.free_slots(uuid, uuid, uuid, date, date, timestamptz, integer) from public, anon, authenticated, service_role;

-- Huecos libres de un día. Una fecha nula o infinita devuelve vacío.
create or replace function reservafacil.available_slots(p_slug text, p_service uuid, p_employee uuid, p_day date)
returns table (slot_start timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct f.slot_start
  from (select c.id from reservafacil.companies c where c.slug = p_slug) co,
       lateral (select case when p_day is null then false else isfinite(p_day) end as ok) a,
       lateral reservafacil_private.free_slots(co.id, p_service, p_employee, case when a.ok then p_day end, case when a.ok then p_day end, now()) f
  where a.ok
  order by 1
$$;

-- Días con al menos un hueco libre en un rango de hasta 62 días (REQ-034). Un rango inválido, nulo o infinito devuelve
-- vacío. Para cada día basta con encontrar el primer hueco.
create or replace function reservafacil.available_days(p_slug text, p_service uuid, p_employee uuid, p_from date, p_to date)
returns table (day date)
language sql
stable
security definer
set search_path = ''
as $$
  select g.dd::date
  from (select c.id, c.booking_horizon_days as horizon from reservafacil.companies c where c.slug = p_slug) co,
       lateral (
         select case
                  when p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) then false
                  else p_to >= p_from and p_to - p_from <= 61
                end as ok
       ) a,
       lateral generate_series(
         case when a.ok then greatest(p_from, (now() at time zone 'Europe/Zurich')::date)::timestamp end,
         case when a.ok then least(p_to, (now() at time zone 'Europe/Zurich')::date + co.horizon)::timestamp end,
         interval '1 day'
       ) as g(dd)
  where exists (select 1 from reservafacil_private.free_slots(co.id, p_service, p_employee, g.dd::date, g.dd::date, now(), 1))
  order by 1
$$;
