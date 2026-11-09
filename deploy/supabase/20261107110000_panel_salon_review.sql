-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261107110000_panel_salon_review.sql. No editar a mano.
-- T-06: correcciones de la revisión independiente.
--
-- A-02  reassign_booking validaba con la duración ACTUAL del servicio, pero la reserva conserva su periodo. REQ-006: editar la
--       duración no cambia las reservas existentes. Ahora se valida con la duración real de la reserva.
-- A-03  Una reserva de un servicio desactivado se conserva (REQ-006) y debe poder reasignarse (REQ-030): la reasignación ya
--       no exige que el servicio siga activo.
-- A-12  El bloqueo por empleado quedaba fuera del sub-bloque con manejo de excepciones: un deadlock al esperarlo no se
--       capturaba y el usuario veía la página de error.

-- La regla de hueco se separa en una función con la duración y la exigencia de servicio activo como parámetros. La función de
-- siempre (reservafacil_private.slot_rule_violation) la llama con la duración del servicio y exigiendo que esté activo.
create function reservafacil_private.slot_rule_check(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_now timestamptz,
  p_duration integer,
  p_require_active_service boolean
) returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'Europe/Zurich';
  v_horizon integer;
  v_end timestamptz;
  v_local timestamp;
  v_local_end timestamp;
  v_minute integer;
  v_weekday integer;
begin
  select c.booking_horizon_days into v_horizon from reservafacil.companies c where c.id = p_company;
  if not found or p_duration is null or p_duration <= 0 then
    return 'service_unavailable';
  end if;

  if p_require_active_service and not exists (
    select 1 from reservafacil.services s where s.id = p_service and s.company_id = p_company and s.active
  ) then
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

  v_end := p_start + make_interval(mins => p_duration);
  v_local := p_start at time zone v_tz;
  v_local_end := v_end at time zone v_tz;

  if ((p_start - interval '1 hour') at time zone v_tz) = v_local then
    return 'ambiguous_time';
  end if;

  if v_local::date > (p_now at time zone v_tz)::date + v_horizon then
    return 'beyond_horizon';
  end if;

  if (v_local - (p_start at time zone 'UTC')) <> (v_local_end - (v_end at time zone 'UTC')) then
    return 'clock_change';
  end if;

  if extract(second from v_local) <> 0 then
    return 'outside_schedule';
  end if;

  v_minute := (extract(hour from v_local) * 60 + extract(minute from v_local))::integer;
  v_weekday := extract(isodow from v_local)::integer;

  if not exists (
    select 1
    from reservafacil.weekly_schedules w
    where w.company_id = p_company and w.employee_id = p_employee and w.weekday = v_weekday
      and v_minute >= w.start_min
      and v_minute + p_duration <= w.end_min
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
revoke all on function reservafacil_private.slot_rule_check(uuid, uuid, uuid, timestamptz, timestamptz, integer, boolean) from public, anon, authenticated, service_role;

create or replace function reservafacil_private.slot_rule_violation(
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
  v_duration integer;
begin
  select s.duration_min into v_duration
  from reservafacil.services s
  where s.id = p_service and s.company_id = p_company and s.active;
  if v_duration is null then
    return 'service_unavailable';
  end if;
  return reservafacil_private.slot_rule_check(p_company, p_service, p_employee, p_start, p_now, v_duration, true);
end;
$$;

create or replace function reservafacil.reassign_booking(p_booking uuid, p_employee uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b reservafacil.bookings%rowtype;
  v_violation text;
  v_new uuid;
  v_actor uuid;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_booking is null or p_employee is null then
    return reservafacil_private.result(false, 'invalid_input');
  end if;

  select * into v_b from reservafacil.bookings b where b.id = p_booking;
  -- Quien no es miembro de la empresa de la reserva no debe saber ni que existe.
  if not found or not coalesce(reservafacil_private.is_member(v_b.company_id), false) then
    return reservafacil_private.result(false, 'not_found');
  end if;
  if not coalesce(reservafacil_private.is_owner(v_b.company_id), false) then
    return reservafacil_private.result(false, 'forbidden');
  end if;

  -- Bloqueo de la reserva (dos reasignaciones simultáneas se serializan) y comprobación con la fila ya bloqueada.
  select * into v_b from reservafacil.bookings b where b.id = p_booking for update;
  if v_b.status <> 'confirmed' or lower(v_b.period) <= now() then
    return reservafacil_private.result(false, 'not_modifiable', v_b.id);
  end if;
  if v_b.employee_id = p_employee then
    return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;

  -- Misma regla que una reserva nueva, pero con la duración REAL de la reserva (editar la duración del servicio no cambia
  -- las reservas existentes, REQ-006) y sin exigir que el servicio siga activo (las reservas de un servicio desactivado se
  -- conservan y deben poder reasignarse).
  v_violation := reservafacil_private.slot_rule_check(
    v_b.company_id, v_b.service_id, p_employee, lower(v_b.period), now(),
    (extract(epoch from (upper(v_b.period) - lower(v_b.period))) / 60)::integer, false
  );
  if v_violation is not null then
    return reservafacil_private.result(false, v_violation, v_b.id);
  end if;

  begin
    -- Misma serialización por empleado que las reservas nuevas. Dentro del sub-bloque, un deadlock al esperar el bloqueo
    -- también se convierte en 'slot_taken' en lugar de un error.
    perform pg_advisory_xact_lock(hashtextextended('employee:' || p_employee::text, 0));
    update reservafacil.bookings set status = 'rescheduled' where id = v_b.id;
    insert into reservafacil.bookings (company_id, customer_id, employee_id, service_id, period, source, rescheduled_from_id)
    values (v_b.company_id, v_b.customer_id, p_employee, v_b.service_id, v_b.period, v_b.source, v_b.id)
    returning id into v_new;
  exception when exclusion_violation or deadlock_detected then
    return reservafacil_private.result(false, 'slot_taken', v_b.id);
  end;

  update reservafacil_private.booking_tokens set booking_id = v_new where booking_id = v_b.id;

  v_actor := reservafacil_private.actor_ref_for_user(v_uid);
  perform reservafacil_private.audit_write(v_b.company_id, v_actor, 'booking.reassigned', 'booking', v_new);
  return reservafacil_private.result(true, null, v_new, p_employee, null, true);
end;
$$;
