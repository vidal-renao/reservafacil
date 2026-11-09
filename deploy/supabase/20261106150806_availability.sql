-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106150806_availability.sql. No editar a mano.
-- T-04: disponibilidad (REQ-009 y datos de REQ-034, D-4).
--
-- reservafacil_private.free_slots es el cálculo único de huecos libres. Genera candidatos a partir de los horarios y deja que
-- reservafacil_private.slot_rule_violation (T-03) decida si cada uno es válido, la misma regla que aplica el servidor al reservar,
-- así que lo que se ofrece siempre se puede reservar. Después descarta los que solapan con una reserva confirmada.
-- Recibe el reloj (p_now) para poder probar los cambios de hora; las funciones públicas pasan now().
--
-- Candidatos: para cada tramo de horario y cada día se generan las horas locales de inicio (inicio del tramo + k × 15 min)
-- y se convierten a instantes. PostgreSQL resuelve una hora local repetida (octubre) hacia su segunda aparición, así que
-- cuando una hora antes tenía la misma hora local se toma esa primera aparición. Una hora local inexistente (marzo) cae en
-- otra hora válida y se elimina como duplicado.
--
-- Las funciones públicas devuelven solo horas libres y fechas: ni empleados, ni reservas, ni ausencias (matriz 4.1).

create function reservafacil_private.free_slots(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_from date,
  p_to date,
  p_now timestamptz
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
  select distinct c.instant, c.emp
  from candidates c
  where reservafacil_private.slot_rule_violation(p_company, p_service, c.emp, c.instant, p_now) is null
    and not exists (
      select 1 from reservafacil.bookings b
      where b.employee_id = c.emp and b.status = 'confirmed'
        and b.period && tstzrange(c.instant, c.instant + make_interval(mins => c.duration))
    )
$$;

revoke all on function reservafacil_private.free_slots(uuid, uuid, uuid, date, date, timestamptz) from public, anon, authenticated, service_role;

-- Huecos libres de un día para un servicio, con un empleado o con cualquiera (p_employee nulo).
create function reservafacil.available_slots(p_slug text, p_service uuid, p_employee uuid, p_day date)
returns table (slot_start timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct f.slot_start
  from reservafacil_private.free_slots((select c.id from reservafacil.companies c where c.slug = p_slug), p_service, p_employee, p_day, p_day, now()) f
  order by 1
$$;

-- Días con al menos un hueco libre en un rango de hasta 62 días (REQ-034). Un rango inválido devuelve vacío.
create function reservafacil.available_days(p_slug text, p_service uuid, p_employee uuid, p_from date, p_to date)
returns table (day date)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct (f.slot_start at time zone 'Europe/Zurich')::date
  from reservafacil_private.free_slots((select c.id from reservafacil.companies c where c.slug = p_slug), p_service, p_employee, p_from, p_to, now()) f
  where p_from is not null and p_to is not null and p_to >= p_from and p_to - p_from <= 61
  order by 1
$$;

revoke all on function reservafacil.available_slots(text, uuid, uuid, date), reservafacil.available_days(text, uuid, uuid, date, date) from public;
grant execute on function reservafacil.available_slots(text, uuid, uuid, date), reservafacil.available_days(text, uuid, uuid, date, date)
  to anon, authenticated, service_role;
