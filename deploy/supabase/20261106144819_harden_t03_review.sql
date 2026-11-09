-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106144819_harden_t03_review.sql. No editar a mano.
-- T-03: correcciones de la revisión independiente.
--
-- T-01  Las fichas de invitado ya no se reutilizan por email. Sin verificar el email, quien lo conociera podía fijar el
--       teléfono y el consentimiento de SMS de otra persona. Cada reserva de invitado lleva su propia ficha; la
--       vinculación con una cuenta se hará tras verificar el email (T-05).
-- T-02  service_role ya no escribe directamente en bookings ni toca la secuencia de la auditoría, y un trigger impide
--       cambiar los datos de una reserva y reabrirla.
-- T-03  La IP y el teléfono se normalizan antes de aplicar los límites de uso.
-- T-04  La auditoría de cambios de membresía guarda una referencia opaca, no el user_id real.
-- T-07  Si falta la configuración de un límite, la reserva falla cerrada.
-- T-08  Un usuario inexistente devuelve invalid_input.
-- T-12  El consentimiento de SMS se registra siempre en la ficha de la reserva (efecto de T-01).

-- T-01 ------------------------------------------------------------------------------------------------------------
drop index reservafacil.customers_guest_email_unique;

-- T-02 ------------------------------------------------------------------------------------------------------------
revoke insert, update, delete, truncate on reservafacil.bookings from service_role;
revoke usage, update on sequence reservafacil.audit_log_id_seq from service_role;

create function reservafacil_private.bookings_guard_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.company_id is distinct from old.company_id
     or new.customer_id is distinct from old.customer_id
     or new.employee_id is distinct from old.employee_id
     or new.service_id is distinct from old.service_id
     or new.period is distinct from old.period
     or new.source is distinct from old.source
     or new.rescheduled_from_id is distinct from old.rescheduled_from_id
     or new.created_at is distinct from old.created_at then
    raise exception 'los datos de una reserva no se pueden modificar' using errcode = 'P0001';
  end if;

  if new.status is distinct from old.status then
    if old.status <> 'confirmed' or new.status not in ('cancelled', 'rescheduled') then
      raise exception 'transición de estado no permitida: % -> %', old.status, new.status using errcode = 'P0001';
    end if;
  elsif new.cancelled_at is distinct from old.cancelled_at or new.cancelled_by_ref is distinct from old.cancelled_by_ref then
    raise exception 'los datos de cancelación solo cambian al cancelar' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function reservafacil_private.bookings_guard_update() from public, anon, authenticated, service_role;

create trigger bookings_guard_update
before update on reservafacil.bookings
for each row execute function reservafacil_private.bookings_guard_update();

-- T-03 ------------------------------------------------------------------------------------------------------------
-- IPv4 mapeada en IPv6 equivale a la IPv4; las direcciones IPv6 se agrupan por /64 (un abonado recibe un /64 entero).
create function reservafacil_private.normalize_ip(p text) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p, ''));
  v_ip inet;
  v_host text;
begin
  if v_text = '' then
    return null;
  end if;
  begin
    v_ip := v_text::inet;
  exception when others then
    return lower(v_text);
  end;
  v_host := host(v_ip);
  if family(v_ip) = 6 then
    if v_host ~* '^::ffff:[0-9.]+$' then
      return substr(v_host, 8);
    end if;
    return host(network(set_masklen(v_ip, 64))) || '/64';
  end if;
  return v_host;
end;
$$;

-- E.164. Los números nacionales (con un 0 inicial) se interpretan como suizos (+41). Devuelve null si no es válido.
-- Limitación declarada: no se trata la forma «+41 (0)79 ...», que conserva el 0 de más.
create function reservafacil_private.normalize_phone(p text) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p, ''), '[ ()./-]', '', 'g');
begin
  if v_phone = '' then
    return null;
  end if;
  if v_phone ~ '^00[0-9]+$' then
    v_phone := '+' || substr(v_phone, 3);
  elsif v_phone ~ '^0[0-9]+$' then
    v_phone := '+41' || substr(v_phone, 2);
  end if;
  if v_phone ~ '^\+[0-9]{6,15}$' then
    return v_phone;
  end if;
  return null;
end;
$$;
revoke all on function reservafacil_private.normalize_ip(text), reservafacil_private.normalize_phone(text) from public, anon, authenticated, service_role;

-- T-04 ------------------------------------------------------------------------------------------------------------
create or replace function reservafacil_private.audit_membership_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from old.role or new.active is distinct from old.active then
    perform reservafacil_private.audit_write(
      old.company_id, reservafacil_private.actor_ref_for_user((select auth.uid())), 'membership.updated', 'membership',
      reservafacil_private.actor_ref_for_user(old.user_id)
    );
  end if;
  return new;
end;
$$;

-- T-01, T-03, T-07, T-08, T-12 ------------------------------------------------------------------------------------
create or replace function reservafacil.book_public(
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
  v_phone text := reservafacil_private.normalize_phone(p_phone);
  v_locale text := coalesce(p_locale, 'de');
  v_ip_key text := reservafacil_private.normalize_ip(p_ip);
  v_ip_hash bytea;
  v_limit integer;
  v_active integer;
  v_customer uuid;
  v_consent boolean;
  v_result jsonb;
begin
  if p_company is null or p_service is null or p_start is null
     or char_length(v_name) not between 1 and 120
     or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or (nullif(btrim(coalesce(p_phone, '')), '') is not null and v_phone is null)
     or v_locale not in ('de', 'en', 'es')
     or v_ip_key is null then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  if p_user is not null and not exists (select 1 from auth.users u where u.id = p_user) then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  if not exists (select 1 from reservafacil.companies c where c.id = p_company) then
    return reservafacil_private.result(false, 'service_unavailable');
  end if;
  v_consent := coalesce(p_sms_consent, false) and v_phone is not null;

  -- Límite por IP (REQ-028), serializado por IP. Si falta la configuración, se falla cerrado.
  v_ip_hash := sha256(convert_to(v_ip_key, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('ip:' || encode(v_ip_hash, 'hex'), 0));
  select int_value into v_limit from reservafacil_private.settings where key = 'rate.bookings_per_ip_per_hour';
  if (select count(*) from reservafacil_private.rate_limit_hits h
      where h.scope = 'ip' and h.key_hash = v_ip_hash and h.created_at > now() - interval '1 hour') >= coalesce(v_limit, 0) then
    return reservafacil_private.result(false, 'rate_limited');
  end if;
  insert into reservafacil_private.rate_limit_hits (scope, key_hash) values ('ip', v_ip_hash);

  -- Límite de reservas activas (confirmed que no han terminado) por email, teléfono y cuenta en la empresa.
  select int_value into v_limit from reservafacil_private.settings where key = 'rate.active_bookings_per_contact_per_company';
  perform pg_advisory_xact_lock(hashtextextended('contact:' || p_company::text || ':email:' || v_email, 0));
  if v_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended('contact:' || p_company::text || ':phone:' || v_phone, 0));
  end if;
  if p_user is not null then
    perform pg_advisory_xact_lock(hashtextextended('contact:' || p_company::text || ':user:' || p_user::text, 0));
  end if;
  select count(*) into v_active
  from reservafacil.bookings b
  join reservafacil.customers c on c.id = b.customer_id
  where b.company_id = p_company and b.status = 'confirmed' and upper(b.period) > now()
    and (lower(c.email::text) = v_email or (v_phone is not null and c.phone = v_phone)
         or (p_user is not null and c.user_id = p_user));
  if v_active >= coalesce(v_limit, 0) then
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
      -- Invitado: una ficha por reserva, con los datos y el consentimiento de esa reserva (no se reutiliza la de otro).
      insert into reservafacil.customers (company_id, name, email, phone, locale, sms_consent, sms_consent_at, sms_consent_source)
      values (p_company, v_name, v_email, v_phone, v_locale, v_consent,
              case when v_consent then now() end, case when v_consent then 'customer' end)
      returning id into v_customer;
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

create or replace function reservafacil.book_internal(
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
  v_phone text := reservafacil_private.normalize_phone(p_phone);
  v_consent boolean;
  v_allowed boolean;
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
     or (nullif(btrim(coalesce(p_phone, '')), '') is not null and v_phone is null) then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  v_consent := coalesce(p_sms_consent_declared, false) and v_phone is not null;
  -- El owner reserva para cualquier empleado de su empresa; un employee, solo para sí mismo.
  v_allowed := coalesce(reservafacil_private.is_owner(p_company), false)
    or (coalesce(reservafacil_private.is_member(p_company), false)
        and coalesce(p_employee = reservafacil_private.my_employee_id(p_company), false));
  if not v_allowed then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  v_actor := reservafacil_private.actor_ref_for_user(v_uid);

  begin
    -- Una ficha por reserva, con el consentimiento declarado por el personal, su actor y su fecha (REQ-013).
    insert into reservafacil.customers (company_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source, sms_consent_actor)
    values (p_company, v_name, v_email, v_phone, v_consent,
            case when v_consent then now() end, case when v_consent then 'staff_declared' end, case when v_consent then v_actor end)
    returning id into v_customer;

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
