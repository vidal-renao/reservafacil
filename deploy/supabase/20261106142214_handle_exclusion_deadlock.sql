-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106142214_handle_exclusion_deadlock.sql. No editar a mano.
-- T-03: las restricciones EXCLUDE pueden provocar «deadlock detected» (40P01) cuando dos transacciones insertan a la vez
-- reservas que solapan: ambas insertan su fila y cada una espera a la otra, y PostgreSQL aborta una. A diferencia de
-- UNIQUE, es un comportamiento normal de EXCLUDE. Se trata igual que exclusion_violation: la transacción abortada pierde
-- el hueco (slot_taken) y, con «cualquier empleado», prueba con el siguiente empleado.
-- Se descubrió con las pruebas de concurrencia (tests/integration/bookings-concurrency.test.ts).
--
-- Capturar el deadlock no basta: cada uno tarda deadlock_timeout (1 s por defecto) en detectarse y con mucha contención se
-- encadenan. Por eso las inserciones se serializan por empleado con pg_advisory_xact_lock, siempre en el mismo orden
-- (empleados por sort_order, después bloqueos de reserva), así que no hay ciclos. La restricción EXCLUDE sigue siendo la
-- garantía final; el bloqueo solo evita conflictos simultáneos.

create or replace function reservafacil_private.try_book(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_customer uuid,
  p_source text,
  p_actor_ref uuid,
  p_with_token boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duration integer;
  v_candidate record;
  v_violation text;
  v_first_violation text;
  v_taken boolean := false;
  v_booking uuid;
  v_token text;
  v_end timestamptz;
begin
  select s.duration_min into v_duration
  from reservafacil.services s
  where s.id = p_service and s.company_id = p_company and s.active;
  if v_duration is null then
    return reservafacil_private.result(false, 'service_unavailable');
  end if;
  v_end := p_start + make_interval(mins => v_duration);

  for v_candidate in
    select e.id
    from reservafacil.employees e
    where e.company_id = p_company and (p_employee is null or e.id = p_employee)
    order by e.sort_order, e.created_at, e.id
  loop
    v_violation := reservafacil_private.slot_rule_violation(p_company, p_service, v_candidate.id, p_start, now());
    if v_violation is not null then
      v_first_violation := coalesce(v_first_violation, v_violation);
      continue;
    end if;

    -- Serializa a quienes reservan al mismo empleado (se libera al terminar la transacción).
    perform pg_advisory_xact_lock(hashtextextended('employee:' || v_candidate.id::text, 0));
    begin
      insert into reservafacil.bookings (company_id, customer_id, employee_id, service_id, period, source)
      values (p_company, p_customer, v_candidate.id, p_service, tstzrange(p_start, v_end, '[)'), p_source)
      returning id into v_booking;
    exception when exclusion_violation or deadlock_detected then
      v_taken := true;
      continue;
    end;

    if p_with_token then
      v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
      insert into reservafacil_private.booking_tokens (token_hash, booking_id, expires_at)
      values (sha256(convert_to(v_token, 'UTF8')), v_booking, v_end);
    end if;
    perform reservafacil_private.audit_write(p_company, p_actor_ref, 'booking.created', 'booking', v_booking);
    return reservafacil_private.result(true, null, v_booking, v_candidate.id, v_token);
  end loop;

  if v_taken then
    return reservafacil_private.result(false, 'slot_taken');
  end if;
  return reservafacil_private.result(false, coalesce(v_first_violation, 'employee_unavailable'));
end;
$$;

create or replace function reservafacil.reschedule_as_customer(
  p_new_start timestamptz,
  p_token text,
  p_user uuid,
  p_booking uuid,
  p_new_employee uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_b reservafacil.bookings%rowtype;
  v_employee uuid;
  v_violation text;
  v_duration integer;
  v_new uuid;
  v_actor uuid;
begin
  if p_new_start is null then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  v_id := reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking);
  if v_id is null then
    return reservafacil_private.result(false, 'not_found');
  end if;

  -- Bloqueo de la reserva antigua: dos modificaciones simultáneas se serializan y la segunda la ve ya modificada.
  select * into v_b from reservafacil.bookings b where b.id = v_id for update;
  if v_b.status <> 'confirmed' then
    return reservafacil_private.result(false, 'not_modifiable', v_b.id);
  end if;
  if lower(v_b.period) - now() < interval '12 hours' then
    return reservafacil_private.result(false, 'too_late', v_b.id);
  end if;

  v_employee := coalesce(p_new_employee, v_b.employee_id);
  if v_employee = v_b.employee_id and lower(v_b.period) = p_new_start then
    return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;

  v_violation := reservafacil_private.slot_rule_violation(v_b.company_id, v_b.service_id, v_employee, p_new_start, now());
  if v_violation is not null then
    return reservafacil_private.result(false, v_violation, v_b.id);
  end if;
  select s.duration_min into v_duration from reservafacil.services s where s.id = v_b.service_id;

  perform pg_advisory_xact_lock(hashtextextended('employee:' || v_employee::text, 0));
  begin
    update reservafacil.bookings set status = 'rescheduled' where id = v_b.id;
    insert into reservafacil.bookings (company_id, customer_id, employee_id, service_id, period, source, rescheduled_from_id)
    values (v_b.company_id, v_b.customer_id, v_employee, v_b.service_id,
            tstzrange(p_new_start, p_new_start + make_interval(mins => v_duration), '[)'), v_b.source, v_b.id)
    returning id into v_new;
  exception when exclusion_violation or deadlock_detected then
    -- El sub-bloque se deshace entero: la reserva antigua queda exactamente como estaba.
    return reservafacil_private.result(false, 'slot_taken', v_b.id);
  end;

  update reservafacil_private.booking_tokens
  set booking_id = v_new, expires_at = p_new_start + make_interval(mins => v_duration)
  where booking_id = v_b.id;

  v_actor := reservafacil_private.actor_ref_for_customer(v_b.customer_id);
  perform reservafacil_private.audit_write(v_b.company_id, v_actor, 'booking.rescheduled', 'booking', v_new);
  return reservafacil_private.result(true, null, v_new, v_employee, null, true);
end;
$$;
