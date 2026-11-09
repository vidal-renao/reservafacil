-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261107150000_notifications.sql. No editar a mano.
-- T-08 etapa A: avisos por cola (REQ-016, 017, 018, 019, 020, 021, 028).
--
-- · notification_outbox: cola de avisos. Un trigger sobre bookings escribe el aviso en la MISMA transacción que la reserva
--   (confirmación, cambio, cancelación): un fallo de envío nunca deshace una reserva y una reserva confirmada nunca pierde su aviso.
-- · pg_cron encola cada 15 minutos los recordatorios de 48 h (reservafacil_private.enqueue_reminders).
-- · El despachador (la aplicación) reclama los avisos con claim_notifications, los envía y los marca con complete_notification.
--   Los SMS simulados se guardan en reservafacil_private.sms_simulated (REQ-019).
-- · Un enlace personal por mensaje: de los enlaces solo se guarda el hash, así que el despachador pide uno NUEVO al enviar
--   (reservafacil_private.booking_tokens admite varios enlaces por reserva; todos pasan a la reserva nueva al modificar).

-- Varios enlaces por reserva -------------------------------------------------------------------------------------------------
alter table reservafacil_private.booking_tokens drop constraint booking_tokens_booking_id_key;
create index booking_tokens_booking_idx on reservafacil_private.booking_tokens (booking_id);

-- Cola ------------------------------------------------------------------------------------------------------------------------
create table reservafacil.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  booking_id uuid not null,
  channel text not null check (channel in ('email', 'sms')),
  kind text not null check (kind in ('confirmation', 'reminder', 'cancellation', 'rescheduled')),
  idempotency_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text check (char_length(last_error) <= 200),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  foreign key (company_id, booking_id) references reservafacil.bookings (company_id, id) on delete cascade
);
create index notification_outbox_pending_idx on reservafacil.notification_outbox (next_attempt_at) where status in ('pending', 'sending');
create index notification_outbox_booking_idx on reservafacil.notification_outbox (booking_id);

alter table reservafacil.notification_outbox enable row level security;
alter table reservafacil.notification_outbox force row level security;
revoke all on reservafacil.notification_outbox from public, anon, authenticated, service_role;
grant select on reservafacil.notification_outbox to authenticated;
create policy notification_outbox_select on reservafacil.notification_outbox for select to authenticated
  using (reservafacil_private.is_owner(company_id));

-- SMS simulados (REQ-019): solo existen en base de datos, sin red ni coste. Ningún rol de la aplicación los lee.
create table reservafacil_private.sms_simulated (
  outbox_id uuid primary key references reservafacil.notification_outbox (id) on delete cascade,
  to_phone text not null,
  body text not null,
  created_at timestamptz not null default now()
);
alter table reservafacil_private.sms_simulated enable row level security;
alter table reservafacil_private.sms_simulated force row level security;
revoke all on reservafacil_private.sms_simulated from public, anon, authenticated, service_role;

-- Encolar ---------------------------------------------------------------------------------------------------------------------
-- Email si el cliente lo tiene; SMS solo con teléfono Y consentimiento. Un cliente anonimizado no recibe nada. Sin ningún
-- canal no se encola nada: el salón ve que debe avisar en persona (REQ-016). El recordatorio es solo por SMS (REQ-018).
create function reservafacil_private.enqueue_notifications(p_booking uuid, p_kind text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b record;
  v_c record;
begin
  select b.id, b.company_id, b.customer_id into v_b from reservafacil.bookings b where b.id = p_booking;
  if not found then
    return;
  end if;
  select c.email, c.phone, c.sms_consent, c.anonymized_at into v_c from reservafacil.customers c where c.id = v_b.customer_id;
  if not found or v_c.anonymized_at is not null then
    return;
  end if;
  if p_kind <> 'reminder' and v_c.email is not null then
    insert into reservafacil.notification_outbox (company_id, booking_id, channel, kind, idempotency_key)
    values (v_b.company_id, v_b.id, 'email', p_kind, p_kind || ':' || v_b.id::text || ':email')
    on conflict (idempotency_key) do nothing;
  end if;
  if v_c.phone is not null and coalesce(v_c.sms_consent, false) then
    insert into reservafacil.notification_outbox (company_id, booking_id, channel, kind, idempotency_key)
    values (v_b.company_id, v_b.id, 'sms', p_kind,
            case when p_kind = 'reminder' then 'reminder:' || v_b.id::text else p_kind || ':' || v_b.id::text || ':sms' end)
    on conflict (idempotency_key) do nothing;
  end if;
end;
$$;

create function reservafacil_private.bookings_notify() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'confirmed' then
      perform reservafacil_private.enqueue_notifications(new.id, case when new.rescheduled_from_id is null then 'confirmation' else 'rescheduled' end);
    end if;
  elsif old.status = 'confirmed' and new.status = 'cancelled' then
    perform reservafacil_private.enqueue_notifications(new.id, 'cancellation');
  end if;
  return null;
end;
$$;
create trigger bookings_notify
after insert or update of status on reservafacil.bookings
for each row execute function reservafacil_private.bookings_notify();

-- Recordatorios (REQ-018): reservas confirmadas que empiezan dentro de 48 h y se crearon con 48 h o más de antelación, con
-- teléfono y consentimiento. Una clave única por reserva impide duplicados. Recibe el reloj para poder fijarlo en las pruebas.
create function reservafacil_private.enqueue_reminders(p_now timestamptz default now()) returns integer
language sql
security definer
set search_path = ''
as $$
  with inserted as (
    insert into reservafacil.notification_outbox (company_id, booking_id, channel, kind, idempotency_key)
    select b.company_id, b.id, 'sms', 'reminder', 'reminder:' || b.id::text
    from reservafacil.bookings b
    join reservafacil.customers c on c.id = b.customer_id
    where b.status = 'confirmed'
      and lower(b.period) > p_now
      and p_now >= lower(b.period) - interval '48 hours'
      and b.created_at <= lower(b.period) - interval '48 hours'
      and c.phone is not null and c.sms_consent and c.anonymized_at is null
    on conflict (idempotency_key) do nothing
    returning 1
  )
  select count(*)::int from inserted
$$;
revoke all on function reservafacil_private.enqueue_notifications(uuid, text), reservafacil_private.bookings_notify(), reservafacil_private.enqueue_reminders(timestamptz)
  from public, anon, authenticated, service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('reservafacil_enqueue_reminders', '*/15 * * * *', 'select reservafacil_private.enqueue_reminders()');

-- Despachador -----------------------------------------------------------------------------------------------------------------
-- Reclama hasta p_limit avisos pendientes (o «enviándose» desde hace más de 10 minutos: el despachador murió). Cada aviso se
-- vuelve a comprobar AL ENVIAR: reserva todavía vigente, contacto y consentimiento actuales, límites de SMS (REQ-028). Si ya no
-- procede se marca «skipped» con su motivo. Los emails de una reserva vigente llevan un enlace personal NUEVO (solo se guarda su
-- hash); la cancelación no lleva enlace. Devuelve lo necesario para redactar el mensaje.
create function reservafacil.claim_notifications(p_limit integer default 20, p_now timestamptz default now())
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
  for v_row in
    select o.* from reservafacil.notification_outbox o
    where (o.status = 'pending' and o.next_attempt_at <= p_now)
       or (o.status = 'sending' and o.locked_at < p_now - interval '10 minutes')
    order by o.created_at, o.id
    limit greatest(coalesce(p_limit, 20), 0)
    for update skip locked
  loop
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
      -- Límites de SMS por teléfono y día y por empresa y día (REQ-028), ajustables en reservafacil_private.settings.
      v_phone_hash := sha256(convert_to('sms:' || v_ctx.phone, 'UTF8'));
      v_company_hash := sha256(convert_to('sms:' || v_row.company_id::text, 'UTF8'));
      perform pg_advisory_xact_lock(hashtextextended('sms:' || encode(v_phone_hash, 'hex'), 0));
      select int_value into v_limit from reservafacil_private.settings where key = 'rate.sms_per_phone_per_day';
      if (select count(*) from reservafacil_private.rate_limit_hits h where h.scope = 'sms_phone' and h.key_hash = v_phone_hash and h.created_at > now() - interval '1 day') >= coalesce(v_limit, 0) then
        v_reason := 'rate_limited';
      else
        perform pg_advisory_xact_lock(hashtextextended('sms:' || encode(v_company_hash, 'hex'), 0));
        select int_value into v_limit from reservafacil_private.settings where key = 'rate.sms_per_company_per_day';
        if (select count(*) from reservafacil_private.rate_limit_hits h where h.scope = 'sms_company' and h.key_hash = v_company_hash and h.created_at > now() - interval '1 day') >= coalesce(v_limit, 0) then
          v_reason := 'rate_limited';
        else
          insert into reservafacil_private.rate_limit_hits (scope, key_hash) values ('sms_phone', v_phone_hash), ('sms_company', v_company_hash);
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

-- Marca el resultado. Un fallo vuelve a pendiente con espera creciente hasta 5 intentos (o falla a la primera si p_retry es
-- falso: teléfono inválido, por ejemplo). Solo actúa sobre avisos «enviándose»; devuelve si cambió algo.
create function reservafacil.complete_notification(p_id uuid, p_ok boolean, p_error text, p_retry boolean default true) returns boolean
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
  elsif coalesce(p_retry, true) and v_attempts < 5 then
    update reservafacil.notification_outbox
    set status = 'pending', locked_at = null, last_error = left(coalesce(p_error, 'error'), 200),
        next_attempt_at = now() + interval '5 minutes' * v_attempts
    where id = p_id;
  else
    update reservafacil.notification_outbox set status = 'failed', locked_at = null, last_error = left(coalesce(p_error, 'error'), 200) where id = p_id;
  end if;
  return true;
end;
$$;

-- SMS simulado (REQ-019): se guarda una sola vez por aviso y solo para un aviso de SMS «enviándose».
create function reservafacil.record_simulated_sms(p_outbox uuid, p_to text, p_body text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_outbox is null or p_to is null or p_body is null then
    return false;
  end if;
  if not exists (select 1 from reservafacil.notification_outbox o where o.id = p_outbox and o.channel = 'sms' and o.status = 'sending') then
    return false;
  end if;
  insert into reservafacil_private.sms_simulated (outbox_id, to_phone, body) values (p_outbox, p_to, left(p_body, 1000))
  on conflict (outbox_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- Retirar el consentimiento de SMS (REQ-021), con el enlace de la reserva o con la cuenta. Vale por empresa: se retira en la
-- ficha de esa reserva y en las demás fichas de la MISMA empresa con el mismo teléfono (cada reserva de invitado tiene su
-- ficha). Los SMS ya encolados se descartan al enviar.
create function reservafacil.withdraw_sms_consent(p_token text, p_user uuid, p_booking uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking);
  v_company uuid;
  v_customer uuid;
  v_phone text;
  v_changed integer;
begin
  if v_id is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select b.company_id, c.id, c.phone into v_company, v_customer, v_phone
  from reservafacil.bookings b join reservafacil.customers c on c.id = b.customer_id where b.id = v_id;
  update reservafacil.customers c set sms_consent = false
  where c.company_id = v_company and c.sms_consent and (c.id = v_customer or (v_phone is not null and c.phone = v_phone));
  get diagnostics v_changed = row_count;
  if v_changed > 0 then
    perform reservafacil_private.audit_write(v_company, reservafacil_private.actor_ref_for_customer(v_customer), 'sms_consent.withdrawn', 'customer', v_customer);
  end if;
  return reservafacil_private.result(true, null, v_id, null, null, v_changed > 0);
end;
$$;

-- «Mi reserva» informa de si hay consentimiento de SMS (para ofrecer retirarlo). Solo banderas, ningún dato personal.
create or replace function reservafacil.get_customer_booking(p_token text, p_user uuid, p_booking uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid := reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking);
  v_result jsonb;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select jsonb_build_object(
    'ok', true,
    'booking', jsonb_build_object(
      'id', b.id, 'status', b.status, 'start', lower(b.period), 'end', upper(b.period),
      'service', s.name, 'employee', e.display_name,
      'company_id', b.company_id, 'service_id', b.service_id, 'employee_id', b.employee_id,
      'company', jsonb_build_object('name', c.name, 'slug', c.slug, 'phone', c.phone)
    ),
    'sms', jsonb_build_object('consent', coalesce(cu.sms_consent, false), 'has_phone', cu.phone is not null)
  ) into v_result
  from reservafacil.bookings b
  join reservafacil.services s on s.id = b.service_id
  join reservafacil.employees e on e.id = b.employee_id
  join reservafacil.companies c on c.id = b.company_id
  join reservafacil.customers cu on cu.id = b.customer_id
  where b.id = v_id;
  return coalesce(v_result, jsonb_build_object('ok', false, 'code', 'not_found'));
end;
$$;

revoke all on function reservafacil.claim_notifications(integer, timestamptz), reservafacil.complete_notification(uuid, boolean, text, boolean),
  reservafacil.record_simulated_sms(uuid, text, text), reservafacil.withdraw_sms_consent(text, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function reservafacil.claim_notifications(integer, timestamptz), reservafacil.complete_notification(uuid, boolean, text, boolean),
  reservafacil.record_simulated_sms(uuid, text, text), reservafacil.withdraw_sms_consent(text, uuid, uuid) to service_role;
