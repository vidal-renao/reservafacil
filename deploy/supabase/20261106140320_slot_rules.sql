-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106140320_slot_rules.sql. No editar a mano.
-- T-03 etapa 2: regla de hueco, la única definición de «un hueco es válido» (REQ-009, REQ-011).
-- La reutilizarán la disponibilidad (T-04) y las funciones de reservar y modificar (etapa 3).
-- El anti solape con otras reservas NO se comprueba aquí: lo garantiza la restricción EXCLUDE de bookings.
--
-- Interpretación (a confirmar por el propietario): un servicio cuyo inicio y fin quedan a ambos lados de un
-- cambio de hora no se ofrece (clock_change), porque la especificación no dice cómo medir su duración.
--
-- Códigos devueltos: service_unavailable, employee_unavailable, in_past, ambiguous_time, beyond_horizon,
-- clock_change, outside_schedule, absent. Null significa que el hueco cumple todas las reglas.

create function reservafacil_private.slot_rule_violation(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_now timestamptz
) returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'Europe/Zurich';
  v_horizon integer;
  v_duration integer;
  v_end timestamptz;
  v_local timestamp;
  v_local_end timestamp;
  v_minute integer;
  v_weekday integer;
begin
  select c.booking_horizon_days into v_horizon from reservafacil.companies c where c.id = p_company;
  if not found then
    return 'service_unavailable';
  end if;

  select s.duration_min into v_duration
  from reservafacil.services s
  where s.id = p_service and s.company_id = p_company and s.active;
  if v_duration is null then
    return 'service_unavailable';
  end if;

  -- El empleado está activo, hace el servicio y, si tiene usuario, su membresía está activa (S-02 de T-02).
  if not exists (
    select 1
    from reservafacil.employees e
    join reservafacil.employee_services es on es.employee_id = e.id and es.service_id = p_service
    where e.id = p_employee and e.company_id = p_company and e.active
      and (
        e.user_id is null
        or exists (
          select 1 from reservafacil.memberships m
          where m.company_id = e.company_id and m.user_id = e.user_id and m.active
        )
      )
  ) then
    return 'employee_unavailable';
  end if;

  if p_start <= p_now then
    return 'in_past';
  end if;

  v_end := p_start + make_interval(mins => v_duration);
  v_local := p_start at time zone v_tz;
  v_local_end := v_end at time zone v_tz;

  -- PostgreSQL resuelve una hora local repetida hacia la segunda aparición. Si una hora antes era la misma hora local,
  -- este instante es la segunda aparición y no se ofrece (solo la primera).
  if ((p_start - interval '1 hour') at time zone v_tz) = v_local then
    return 'ambiguous_time';
  end if;

  if v_local::date > (p_now at time zone v_tz)::date + v_horizon then
    return 'beyond_horizon';
  end if;

  -- Inicio y fin con el mismo desfase respecto a UTC: no hay cambio de hora en medio.
  if (v_local - (p_start at time zone 'UTC')) <> (v_local_end - (v_end at time zone 'UTC')) then
    return 'clock_change';
  end if;

  if extract(second from v_local) <> 0 then
    return 'outside_schedule';
  end if;

  v_minute := (extract(hour from v_local) * 60 + extract(minute from v_local))::integer;
  v_weekday := extract(isodow from v_local)::integer;

  -- Cabe entero en un tramo y empieza en pasos de 15 minutos desde el inicio de ese tramo.
  if not exists (
    select 1
    from reservafacil.weekly_schedules w
    where w.company_id = p_company and w.employee_id = p_employee and w.weekday = v_weekday
      and v_minute >= w.start_min
      and v_minute + v_duration <= w.end_min
      and (v_minute - w.start_min) % 15 = 0
  ) then
    return 'outside_schedule';
  end if;

  if exists (
    select 1 from reservafacil.absences a
    where a.company_id = p_company and a.employee_id = p_employee and a.period && tstzrange(p_start, v_end)
  ) then
    return 'absent';
  end if;

  return null;
end;
$$;

revoke all on function reservafacil_private.slot_rule_violation(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
