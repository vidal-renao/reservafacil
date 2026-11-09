-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106140444_booking_functions.sql. No editar a mano.
-- T-03 etapa 3: funciones de reservar, cancelar y modificar (REQ-011, 012, 013, 014, 015, 016, 027, 028, 033).
--
-- Principios:
--  * Cliente con cuenta, enlace y anónimo nunca escriben en las tablas: llaman a funciones del servidor
--    (service_role) que validan todo. El personal usa funciones propias que comprueban el rol con auth.uid().
--  * Las funciones devuelven un jsonb con un código estable en lugar de lanzar excepciones, para que las marcas
--    de los límites de uso persistan aunque la reserva falle. Solo el INSERT de la reserva usa un sub-bloque
--    que captura exclusion_violation.
--  * search_path vacío: los operadores de citext no se resuelven, así que los emails se comparan siempre
--    con lower(email::text).
--  * Interpretación (a confirmar): las «3 reservas activas» del REQ-028 son reservas confirmed que aún no
--    han terminado; una cita pasada no cuenta.
--
-- Códigos: invalid_input, rate_limited, too_many_active, service_unavailable, employee_unavailable, in_past,
-- ambiguous_time, beyond_horizon, clock_change, outside_schedule, absent, slot_taken, not_found, too_late,
-- not_modifiable, forbidden.

create function reservafacil_private.result(
  p_ok boolean,
  p_code text default null,
  p_booking uuid default null,
  p_employee uuid default null,
  p_token text default null,
  p_changed boolean default true
) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', p_ok, 'code', p_code, 'booking_id', p_booking, 'employee_id', p_employee, 'token', p_token, 'changed', p_changed
  )
$$;

-- Crea la reserva. Con p_employee nulo («cualquier empleado») prueba a los empleados en un orden estable.
create function reservafacil_private.try_book(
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

    begin
      insert into reservafacil.bookings (company_id, customer_id, employee_id, service_id, period, source)
      values (p_company, p_customer, v_candidate.id, p_service, tstzrange(p_start, v_end, '[)'), p_source)
      returning id into v_booking;
    exception when exclusion_violation then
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

-- Identifica la reserva de un cliente por su enlace (solo el token) o por usuario + id de reserva.
create function reservafacil_private.resolve_customer_booking(p_token text, p_user uuid, p_booking uuid) returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_token is not null and btrim(p_token) <> '' then
    return (
      select t.booking_id from reservafacil_private.booking_tokens t
      where t.token_hash = sha256(convert_to(p_token, 'UTF8')) and t.expires_at > now()
    );
  elsif p_user is not null and p_booking is not null then
    return (
      select b.id from reservafacil.bookings b
      join reservafacil.customers c on c.id = b.customer_id
      where b.id = p_booking and c.user_id = p_user
    );
  end if;
  return null;
end;
$$;

-- Reserva pública (cliente con cuenta, con enlace o anónimo). Solo service_role.
create function reservafacil.book_public(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_locale text,
  p_sms_consent boolean,
  p_user uuid,
  p_ip text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[ ()-]', '', 'g'), '');
  v_locale text := coalesce(p_locale, 'de');
  v_ip_hash bytea;
  v_limit integer;
  v_active integer;
  v_customer uuid;
  v_consent boolean := coalesce(p_sms_consent, false) and v_phone is not null;
  v_result jsonb;
begin
  if p_company is null or p_service is null or p_start is null
     or char_length(v_name) not between 1 and 120
     or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or (v_phone is not null and v_phone !~ '^\+?[0-9]{6,15}$')
     or v_locale not in ('de', 'en', 'es')
     or btrim(coalesce(p_ip, '')) = '' then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  if not exists (select 1 from reservafacil.companies c where c.id = p_company) then
    return reservafacil_private.result(false, 'service_unavailable');
  end if;

  -- Límite por IP (REQ-028). Se serializa por IP: sin el bloqueo, peticiones paralelas verían todas el mismo recuento.
  v_ip_hash := sha256(convert_to(p_ip, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('ip:' || encode(v_ip_hash, 'hex'), 0));
  select int_value into v_limit from reservafacil_private.settings where key = 'rate.bookings_per_ip_per_hour';
  if (select count(*) from reservafacil_private.rate_limit_hits h
      where h.scope = 'ip' and h.key_hash = v_ip_hash and h.created_at > now() - interval '1 hour') >= v_limit then
    return reservafacil_private.result(false, 'rate_limited');
  end if;
  insert into reservafacil_private.rate_limit_hits (scope, key_hash) values ('ip', v_ip_hash);

  -- Límite de reservas activas por email y por teléfono en la empresa (REQ-028), también serializado.
  select int_value into v_limit from reservafacil_private.settings where key = 'rate.active_bookings_per_contact_per_company';
  perform pg_advisory_xact_lock(hashtextextended('contact:' || p_company::text || ':email:' || v_email, 0));
  if v_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended('contact:' || p_company::text || ':phone:' || v_phone, 0));
  end if;
  select count(*) into v_active
  from reservafacil.bookings b
  join reservafacil.customers c on c.id = b.customer_id
  where b.company_id = p_company and b.status = 'confirmed' and upper(b.period) > now()
    and (lower(c.email::text) = v_email or (v_phone is not null and c.phone = v_phone)
         or (p_user is not null and c.user_id = p_user));
  if v_active >= v_limit then
    return reservafacil_private.result(false, 'too_many_active');
  end if;

  -- Cliente y reserva en un sub-bloque: si la reserva falla se deshace también el cliente creado.
  begin
    if p_user is not null then
      insert into reservafacil.customers (company_id, user_id, name, email, phone, locale, sms_consent, sms_consent_at, sms_consent_source)
      values (p_company, p_user, v_name, v_email, v_phone, v_locale, v_consent,
              case when v_consent then now() end, case when v_consent then 'customer' end)
      on conflict (company_id, user_id) do nothing
      returning id into v_customer;
      if v_customer is null then
        select c.id into v_customer from reservafacil.customers c where c.company_id = p_company and c.user_id = p_user;
        update reservafacil.customers c
        set name = v_name, locale = v_locale, phone = coalesce(v_phone, c.phone),
            sms_consent = c.sms_consent or (coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null),
            sms_consent_at = case when not c.sms_consent and coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null then now() else c.sms_consent_at end,
            sms_consent_source = case when not c.sms_consent and coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null then 'customer' else c.sms_consent_source end
        where c.id = v_customer;
      end if;
    else
      -- Invitado: se reutiliza la ficha existente sin sobrescribir sus datos ni su consentimiento (REQ-004).
      insert into reservafacil.customers (company_id, name, email, phone, locale, sms_consent, sms_consent_at, sms_consent_source)
      values (p_company, v_name, v_email, v_phone, v_locale, v_consent,
              case when v_consent then now() end, case when v_consent then 'customer' end)
      on conflict (company_id, email) where user_id is null and email is not null and anonymized_at is null do nothing
      returning id into v_customer;
      if v_customer is null then
        select c.id into v_customer from reservafacil.customers c
        where c.company_id = p_company and lower(c.email::text) = v_email and c.user_id is null and c.anonymized_at is null;
      end if;
    end if;

    v_result := reservafacil_private.try_book(
      p_company, p_service, p_employee, p_start, v_customer, 'public', reservafacil_private.actor_ref_for_customer(v_customer), true
    );
    if not (v_result->>'ok')::boolean then
      raise exception 'deshacer cliente' using errcode = 'P0T01';
    end if;
  exception when sqlstate 'P0T01' then
    null;
  end;
  return v_result;
end;
$$;

-- Reserva interna del personal (REQ-013): mismas reglas de hueco y de solape. Sin límites por IP.
create function reservafacil.book_internal(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_sms_consent_declared boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[ ()-]', '', 'g'), '');
  v_consent boolean := coalesce(p_sms_consent_declared, false) and v_phone is not null;
  v_actor uuid;
  v_customer uuid;
  v_result jsonb;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_company is null or p_service is null or p_employee is null or p_start is null
     or char_length(v_name) not between 1 and 120
     or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
     or (v_phone is not null and v_phone !~ '^\+?[0-9]{6,15}$') then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  -- El owner reserva para cualquier empleado de su empresa; un employee, solo para sí mismo.
  if not (reservafacil_private.is_owner(p_company)
          or (reservafacil_private.is_member(p_company) and p_employee = reservafacil_private.my_employee_id(p_company))) then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  v_actor := reservafacil_private.actor_ref_for_user(v_uid);

  begin
    if v_email is not null then
      insert into reservafacil.customers (company_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source, sms_consent_actor)
      values (p_company, v_name, v_email, v_phone, v_consent,
              case when v_consent then now() end, case when v_consent then 'staff_declared' end, case when v_consent then v_actor end)
      on conflict (company_id, email) where user_id is null and email is not null and anonymized_at is null do nothing
      returning id into v_customer;
      if v_customer is null then
        select c.id into v_customer from reservafacil.customers c
        where c.company_id = p_company and lower(c.email::text) = v_email and c.user_id is null and c.anonymized_at is null;
      end if;
    else
      insert into reservafacil.customers (company_id, name, phone, sms_consent, sms_consent_at, sms_consent_source, sms_consent_actor)
      values (p_company, v_name, v_phone, v_consent,
              case when v_consent then now() end, case when v_consent then 'staff_declared' end, case when v_consent then v_actor end)
      returning id into v_customer;
    end if;

    v_result := reservafacil_private.try_book(p_company, p_service, p_employee, p_start, v_customer, 'internal', v_actor, v_email is not null);
    if not (v_result->>'ok')::boolean then
      raise exception 'deshacer cliente' using errcode = 'P0T01';
    end if;
  exception when sqlstate 'P0T01' then
    null;
  end;
  return v_result;
end;
$$;

-- Cancelación del cliente (REQ-014, REQ-015): hasta 12 h antes, comparado en tiempo absoluto. Idempotente.
create function reservafacil.cancel_as_customer(p_token text, p_user uuid, p_booking uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_b reservafacil.bookings%rowtype;
begin
  v_id := reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking);
  if v_id is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select * into v_b from reservafacil.bookings b where b.id = v_id for update;
  if v_b.status = 'cancelled' then
    return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;
  if v_b.status <> 'confirmed' then
    return reservafacil_private.result(false, 'not_modifiable', v_b.id);
  end if;
  if lower(v_b.period) - now() < interval '12 hours' then
    return reservafacil_private.result(false, 'too_late', v_b.id);
  end if;

  update reservafacil.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by_ref = reservafacil_private.actor_ref_for_customer(v_b.customer_id)
  where id = v_b.id;
  perform reservafacil_private.audit_write(v_b.company_id, reservafacil_private.actor_ref_for_customer(v_b.customer_id), 'booking.cancelled', 'booking', v_b.id);
  return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, true);
end;
$$;

-- Modificación de fecha en un solo paso (REQ-033). La reserva antigua se mantiene hasta que la nueva queda confirmada.
-- El cliente puede cambiar día, hora y empleado, no el servicio.
create function reservafacil.reschedule_as_customer(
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

  begin
    update reservafacil.bookings set status = 'rescheduled' where id = v_b.id;
    insert into reservafacil.bookings (company_id, customer_id, employee_id, service_id, period, source, rescheduled_from_id)
    values (v_b.company_id, v_b.customer_id, v_employee, v_b.service_id,
            tstzrange(p_new_start, p_new_start + make_interval(mins => v_duration), '[)'), v_b.source, v_b.id)
    returning id into v_new;
  exception when exclusion_violation then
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

-- Cancelación del salón (REQ-016): el owner o el empleado asignado, sin límite de tiempo.
create function reservafacil.cancel_as_staff(p_booking uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b reservafacil.bookings%rowtype;
  v_actor uuid;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  select * into v_b from reservafacil.bookings b where b.id = p_booking;
  if not found
     or not (reservafacil_private.is_owner(v_b.company_id) or v_b.employee_id = reservafacil_private.my_employee_id(v_b.company_id)) then
    return reservafacil_private.result(false, 'not_found');
  end if;

  select * into v_b from reservafacil.bookings b where b.id = p_booking for update;
  if v_b.status = 'cancelled' then
    return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;
  if v_b.status <> 'confirmed' then
    return reservafacil_private.result(false, 'not_modifiable', v_b.id);
  end if;

  v_actor := reservafacil_private.actor_ref_for_user(v_uid);
  update reservafacil.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by_ref = v_actor where id = v_b.id;
  perform reservafacil_private.audit_write(v_b.company_id, v_actor, 'booking.cancelled', 'booking', v_b.id);
  return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, true);
end;
$$;

-- Permisos: cada función solo es ejecutable por quien le corresponde.
revoke all on function reservafacil_private.result(boolean, text, uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
revoke all on function reservafacil_private.try_book(uuid, uuid, uuid, timestamptz, uuid, text, uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function reservafacil_private.resolve_customer_booking(text, uuid, uuid) from public, anon, authenticated, service_role;

revoke all on function reservafacil.book_public(uuid, uuid, uuid, timestamptz, text, text, text, text, boolean, uuid, text) from public, anon, authenticated;
revoke all on function reservafacil.cancel_as_customer(text, uuid, uuid) from public, anon, authenticated;
revoke all on function reservafacil.reschedule_as_customer(timestamptz, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function reservafacil.book_internal(uuid, uuid, uuid, timestamptz, text, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function reservafacil.cancel_as_staff(uuid) from public, anon, authenticated, service_role;

grant execute on function reservafacil.book_public(uuid, uuid, uuid, timestamptz, text, text, text, text, boolean, uuid, text) to service_role;
grant execute on function reservafacil.cancel_as_customer(text, uuid, uuid) to service_role;
grant execute on function reservafacil.reschedule_as_customer(timestamptz, text, uuid, uuid, uuid) to service_role;
grant execute on function reservafacil.book_internal(uuid, uuid, uuid, timestamptz, text, text, text, boolean) to authenticated;
grant execute on function reservafacil.cancel_as_staff(uuid) to authenticated;
