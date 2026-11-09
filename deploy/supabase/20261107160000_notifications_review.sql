-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261107160000_notifications_review.sql. No editar a mano.
-- T-08: correcciones de la revisión independiente.
--
-- A-01  El consentimiento de SMS de una cuenta pasaba al teléfono nuevo cuando cambiaba de teléfono: ahora es de UN teléfono.
-- A-04  Un SMS fallido que se reintenta ya no consume el cupo diario; una cancelación no se descarta por el límite diario
--       (avisa de un cambio en una reserva que ya existe).
-- A-06  Los avisos se reclaman bajo un único bloqueo (sin cruces de bloqueos entre despachadores).
-- A-07  Un aviso bloqueado no se reclama más allá de 5 intentos: queda fallido.
-- A-09  Mantenimiento con pg_cron: purga de intentos de límite y de enlaces caducados.
-- A-11  Un aviso cuya cita ya ha terminado no se envía (el enlace nacería caducado).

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
        -- El consentimiento de SMS es de UN teléfono: si la cuenta cambia de teléfono, el consentimiento del anterior no pasa al
        -- nuevo; vale lo que marque en esta reserva (A-01 de la revisión de T-08).
        update reservafacil.customers c
        set name = v_name, locale = v_locale, phone = coalesce(v_phone, c.phone),
            sms_consent = case when v_phone is not null and v_phone is distinct from c.phone
                               then coalesce(p_sms_consent, false)
                               else c.sms_consent or (coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null) end,
            sms_consent_at = case when v_phone is not null and v_phone is distinct from c.phone
                                  then case when coalesce(p_sms_consent, false) then now() end
                                  when not c.sms_consent and coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null then now()
                                  else c.sms_consent_at end,
            sms_consent_source = case when v_phone is not null and v_phone is distinct from c.phone
                                      then case when coalesce(p_sms_consent, false) then 'customer' end
                                      when not c.sms_consent and coalesce(p_sms_consent, false) and coalesce(v_phone, c.phone) is not null then 'customer'
                                      else c.sms_consent_source end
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

-- Los intentos de límite de SMS se ligan al aviso que los gastó, para devolverlos si el envío falla.
alter table reservafacil_private.rate_limit_hits add column outbox_id uuid;
create index rate_limit_hits_outbox_idx on reservafacil_private.rate_limit_hits (outbox_id) where outbox_id is not null;

create or replace function reservafacil.claim_notifications(p_limit integer default 20, p_now timestamptz default now())
returns table (id uuid, channel text, kind text, payload jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row reservafacil.notification_outbox%rowtype;
  v_ctx record;
  v_reason text;
  v_token text;
  v_limit integer;
  v_phone_hash bytea;
  v_company_hash bytea;
  v_to text;
begin
  -- Un solo bloqueo para todo el reclamo: dos despachadores se turnan y nunca se cruzan.
  perform pg_advisory_xact_lock(hashtextextended('claim_notifications', 0));

  -- Avisos bloqueados desde hace más de 10 minutos y sin intentos que gastar: fallidos, no se reclaman más.
  update reservafacil.notification_outbox o set status = 'failed', last_error = 'timeout', locked_at = null
  where o.status = 'sending' and o.attempts >= 5 and o.locked_at < p_now - interval '10 minutes';

  for v_row in
    select o.* from reservafacil.notification_outbox o
    where (o.status = 'pending' and o.next_attempt_at <= p_now)
       or (o.status = 'sending' and o.attempts < 5 and o.locked_at < p_now - interval '10 minutes')
    order by o.created_at, o.id
    limit greatest(coalesce(p_limit, 20), 0)
    for update skip locked
  loop
    -- Un reclamo anterior que no se completó ya no cuenta para los cupos.
    delete from reservafacil_private.rate_limit_hits h where h.outbox_id = v_row.id;

    select b.status as booking_status, lower(b.period) as starts_at, upper(b.period) as ends_at,
           s.name as service, e.display_name as employee, co.name as company, co.phone as company_phone,
           c.email, c.phone, c.sms_consent, c.anonymized_at, c.locale
      into v_ctx
    from reservafacil.bookings b
    join reservafacil.services s on s.id = b.service_id
    join reservafacil.employees e on e.id = b.employee_id
    join reservafacil.customers c on c.id = b.customer_id
    join reservafacil.companies co on co.id = b.company_id
    where b.id = v_row.booking_id;

    v_reason := null;
    if not found then
      v_reason := 'obsolete';
    elsif v_row.kind in ('confirmation', 'rescheduled', 'reminder') and v_ctx.booking_status <> 'confirmed' then
      v_reason := 'obsolete';
    elsif v_row.kind = 'cancellation' and v_ctx.booking_status <> 'cancelled' then
      v_reason := 'obsolete';
    elsif v_row.kind in ('confirmation', 'rescheduled', 'reminder') and v_ctx.ends_at <= p_now then
      v_reason := 'obsolete';
    elsif v_row.kind = 'reminder' and v_ctx.starts_at <= p_now then
      v_reason := 'obsolete';
    elsif v_ctx.anonymized_at is not null then
      v_reason := 'no_contact';
    elsif v_row.channel = 'email' and v_ctx.email is null then
      v_reason := 'no_contact';
    elsif v_row.channel = 'sms' and v_ctx.phone is null then
      v_reason := 'no_contact';
    elsif v_row.channel = 'sms' and not coalesce(v_ctx.sms_consent, false) then
      v_reason := 'no_consent';
    elsif v_row.channel = 'sms' then
      -- Límites de SMS por teléfono y día y por empresa y día (REQ-028), ajustables en reservafacil_private.settings. Una cancelación no se
      -- bloquea por el límite (avisa de un cambio en una reserva que ya existe), pero sí cuenta.
      v_phone_hash := sha256(convert_to('sms:' || v_ctx.phone, 'UTF8'));
      v_company_hash := sha256(convert_to('sms:' || v_row.company_id::text, 'UTF8'));
      select int_value into v_limit from reservafacil_private.settings where key = 'rate.sms_per_phone_per_day';
      if v_row.kind <> 'cancellation'
         and (select count(*) from reservafacil_private.rate_limit_hits h where h.scope = 'sms_phone' and h.key_hash = v_phone_hash and h.created_at > now() - interval '1 day') >= coalesce(v_limit, 0) then
        v_reason := 'rate_limited';
      else
        select int_value into v_limit from reservafacil_private.settings where key = 'rate.sms_per_company_per_day';
        if v_row.kind <> 'cancellation'
           and (select count(*) from reservafacil_private.rate_limit_hits h where h.scope = 'sms_company' and h.key_hash = v_company_hash and h.created_at > now() - interval '1 day') >= coalesce(v_limit, 0) then
          v_reason := 'rate_limited';
        else
          insert into reservafacil_private.rate_limit_hits (scope, key_hash, outbox_id)
          values ('sms_phone', v_phone_hash, v_row.id), ('sms_company', v_company_hash, v_row.id);
        end if;
      end if;
    end if;

    if v_reason is not null then
      update reservafacil.notification_outbox set status = 'skipped', last_error = v_reason, locked_at = null where reservafacil.notification_outbox.id = v_row.id;
      continue;
    end if;

    v_token := null;
    if v_row.channel = 'email' and v_row.kind in ('confirmation', 'rescheduled', 'reminder') then
      v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
      insert into reservafacil_private.booking_tokens (token_hash, booking_id, expires_at)
      values (sha256(convert_to(v_token, 'UTF8')), v_row.booking_id, v_ctx.ends_at);
    end if;
    v_to := case v_row.channel when 'email' then v_ctx.email::text else v_ctx.phone end;

    update reservafacil.notification_outbox
    set status = 'sending', attempts = reservafacil.notification_outbox.attempts + 1, locked_at = now()
    where reservafacil.notification_outbox.id = v_row.id;

    id := v_row.id;
    channel := v_row.channel;
    kind := v_row.kind;
    payload := jsonb_build_object(
      'to', v_to, 'locale', v_ctx.locale, 'service', v_ctx.service, 'employee', v_ctx.employee,
      'start', v_ctx.starts_at, 'end', v_ctx.ends_at, 'link_token', v_token,
      'company', jsonb_build_object('name', v_ctx.company, 'phone', v_ctx.company_phone)
    );
    return next;
  end loop;
end;
$$;

-- Un envío que falla devuelve el cupo de SMS que había gastado (solo cuentan los envíos que salen).
create or replace function reservafacil.complete_notification(p_id uuid, p_ok boolean, p_error text, p_retry boolean default true) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
begin
  select o.attempts into v_attempts from reservafacil.notification_outbox o where o.id = p_id and o.status = 'sending' for update;
  if not found then
    return false;
  end if;
  if coalesce(p_ok, false) then
    update reservafacil.notification_outbox set status = 'sent', sent_at = now(), locked_at = null, last_error = null where id = p_id;
  else
    delete from reservafacil_private.rate_limit_hits h where h.outbox_id = p_id;
    if coalesce(p_retry, true) and v_attempts < 5 then
      update reservafacil.notification_outbox
      set status = 'pending', locked_at = null, last_error = left(coalesce(p_error, 'error'), 200),
          next_attempt_at = now() + interval '5 minutes' * v_attempts
      where id = p_id;
    else
      update reservafacil.notification_outbox set status = 'failed', locked_at = null, last_error = left(coalesce(p_error, 'error'), 200) where id = p_id;
    end if;
  end if;
  return true;
end;
$$;

-- Mantenimiento diario: intentos de límite de hace más de 2 días y enlaces caducados hace más de un día.
create function reservafacil_private.purge_expired() returns void
language sql
security definer
set search_path = ''
as $$
  delete from reservafacil_private.rate_limit_hits where created_at < now() - interval '2 days';
  delete from reservafacil_private.booking_tokens where expires_at < now() - interval '1 day';
$$;
revoke all on function reservafacil_private.purge_expired() from public, anon, authenticated, service_role;
select cron.schedule('reservafacil_purge_expired', '17 3 * * *', 'select reservafacil_private.purge_expired()');
