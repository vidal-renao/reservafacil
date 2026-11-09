-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261108100000_privacy_rights.sql. No editar a mano.
-- T-09 etapa A: derechos sobre los datos (REQ-029) y retención.
--
-- · Exportar y anonimizar los datos personales de una persona en una empresa: lo hace el owner sobre una persona de SU empresa
--   o el propio cliente (con cuenta) sobre sus datos. «Persona» = las fichas de la empresa con el mismo email, teléfono o cuenta.
-- · Anonimizar conserva las reservas (historial anónimo) y la auditoría, y borra el contacto, el consentimiento, el vínculo con la
--   cuenta (la cuenta de acceso auth.users NO se borra), los enlaces personales, los avisos y los SMS guardados. Borra la referencia de actor (reservafacil_private.actor_refs): el
--   identificador opaco que queda en la auditoría y en las reservas deja de poder resolverse.
-- · No se anonimiza mientras haya una reserva futura confirmada ni avisos sin enviar: antes hay que cancelarla y el cliente debe
--   recibir su aviso (después de anonimizar ya no hay a dónde enviarlo).
-- · La retención (ADR-0008): fichas sin actividad en 24 meses y avisos antiguos se anonimizan o purgan cada día con pg_cron.

insert into reservafacil_private.settings (key, int_value) values ('retention.customer_months', 24), ('retention.outbox_days', 90);

-- Fichas de la misma persona en una empresa (el mismo email sin distinguir mayúsculas, el mismo teléfono o la misma cuenta).
create function reservafacil_private.person_customers(p_company uuid, p_seed uuid) returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
  from reservafacil.customers s
  join reservafacil.customers c on c.company_id = s.company_id
    and (c.id = s.id
         or (s.user_id is not null and c.user_id = s.user_id)
         or (s.email is not null and lower(c.email::text) = lower(s.email::text))
         or (s.phone is not null and c.phone = s.phone))
  where s.id = p_seed and s.company_id = p_company
$$;

-- Fichas de una cuenta en una empresa: las ligadas a la cuenta y las de invitado con su email VERIFICADO.
create function reservafacil_private.identity_customers(p_company uuid, p_user uuid) returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from reservafacil.customers c
  where c.company_id = p_company and p_user is not null
    and (c.user_id = p_user
         or (c.user_id is null and c.email is not null and lower(c.email::text) = reservafacil_private.verified_email_of(p_user)))
$$;

create function reservafacil_private.export_customers(p_company uuid, p_ids uuid[]) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', true, 'code', null,
    'format', 1,
    'exported_at', now(),
    'company', (select jsonb_build_object('name', co.name) from reservafacil.companies co where co.id = p_company),
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'email', c.email, 'phone', c.phone, 'locale', c.locale,
        'sms_consent', c.sms_consent, 'sms_consent_at', c.sms_consent_at, 'sms_consent_source', c.sms_consent_source,
        'created_at', c.created_at, 'anonymized_at', c.anonymized_at) order by c.created_at, c.id)
      from reservafacil.customers c where c.id = any(p_ids) and c.company_id = p_company), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'status', b.status, 'source', b.source, 'start', lower(b.period), 'end', upper(b.period),
        'service', s.name, 'employee', e.display_name, 'created_at', b.created_at, 'cancelled_at', b.cancelled_at)
        order by lower(b.period), b.id)
      from reservafacil.bookings b
      join reservafacil.services s on s.id = b.service_id
      join reservafacil.employees e on e.id = b.employee_id
      where b.customer_id = any(p_ids) and b.company_id = p_company), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'booking_id', o.booking_id, 'channel', o.channel, 'kind', o.kind, 'status', o.status, 'created_at', o.created_at, 'sent_at', o.sent_at)
        order by o.created_at, o.id)
      from reservafacil.notification_outbox o join reservafacil.bookings b on b.id = o.booking_id
      where b.customer_id = any(p_ids) and b.company_id = p_company), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('to', m.to_phone, 'body', m.body, 'at', m.created_at) order by m.created_at, m.outbox_id)
      from reservafacil_private.sms_simulated m
      join reservafacil.notification_outbox o on o.id = m.outbox_id
      join reservafacil.bookings b on b.id = o.booking_id
      where b.customer_id = any(p_ids) and b.company_id = p_company), '[]'::jsonb)
  )
$$;

-- Anonimiza las fichas indicadas. Devuelve {ok, anonymized} o el motivo por el que no se puede ahora.
create function reservafacil_private.anonymize_customers(
  p_company uuid, p_ids uuid[], p_actor uuid, p_action text default 'customer.anonymized', p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_todo uuid[];
  v_count integer;
begin
  select coalesce(array_agg(c.id), '{}'::uuid[]) into v_todo
  from reservafacil.customers c where c.id = any(p_ids) and c.company_id = p_company and c.anonymized_at is null;
  if coalesce(array_length(v_todo, 1), 0) = 0 then
    return jsonb_build_object('ok', true, 'code', null, 'anonymized', 0);
  end if;

  if exists (select 1 from reservafacil.bookings b where b.customer_id = any(v_todo) and b.status = 'confirmed' and upper(b.period) > p_now) then
    return reservafacil_private.result(false, 'has_future_bookings');
  end if;
  if exists (
    select 1 from reservafacil.notification_outbox o join reservafacil.bookings b on b.id = o.booking_id
    where b.customer_id = any(v_todo) and o.status in ('pending', 'sending')
  ) then
    return reservafacil_private.result(false, 'notifications_pending');
  end if;

  -- Lo que permitiría contactar o reconocer a la persona: SMS guardados, avisos, enlaces personales y referencia de actor.
  delete from reservafacil.notification_outbox o using reservafacil.bookings b where b.id = o.booking_id and b.customer_id = any(v_todo);
  delete from reservafacil_private.booking_tokens t using reservafacil.bookings b where b.id = t.booking_id and b.customer_id = any(v_todo);
  delete from reservafacil_private.actor_refs a where a.customer_id = any(v_todo);

  update reservafacil.customers c
  set name = '[eliminado]', email = null, phone = null, user_id = null,
      sms_consent = false, sms_consent_at = null, sms_consent_source = null, sms_consent_actor = null,
      anonymized_at = now()
  where c.id = any(v_todo);
  get diagnostics v_count = row_count;

  perform reservafacil_private.audit_write(p_company, p_actor, p_action, 'customer', v_todo[1]);
  return jsonb_build_object('ok', true, 'code', null, 'anonymized', v_count);
end;
$$;

-- Owner ---------------------------------------------------------------------------------------------------------------------------
create function reservafacil.export_customer_data(p_company uuid, p_customer uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_company is null or p_customer is null or not coalesce(reservafacil_private.is_member(p_company), false) then
    return reservafacil_private.result(false, 'not_found');
  end if;
  if not coalesce(reservafacil_private.is_owner(p_company), false) then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  v_ids := reservafacil_private.person_customers(p_company, p_customer);
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return reservafacil_private.result(false, 'not_found');
  end if;
  perform reservafacil_private.audit_write(p_company, reservafacil_private.actor_ref_for_user(v_uid), 'customer.exported', 'customer', p_customer);
  return reservafacil_private.export_customers(p_company, v_ids);
end;
$$;

create function reservafacil.anonymize_customer(p_company uuid, p_customer uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_company is null or p_customer is null or not coalesce(reservafacil_private.is_member(p_company), false) then
    return reservafacil_private.result(false, 'not_found');
  end if;
  if not coalesce(reservafacil_private.is_owner(p_company), false) then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  v_ids := reservafacil_private.person_customers(p_company, p_customer);
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return reservafacil_private.result(false, 'not_found');
  end if;
  return reservafacil_private.anonymize_customers(p_company, v_ids, reservafacil_private.actor_ref_for_user(v_uid));
end;
$$;

-- Personas de la empresa (las fichas del mismo email, teléfono o cuenta se agrupan), con búsqueda por nombre, email o teléfono.
create function reservafacil.list_customer_people(p_company uuid, p_query text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_like text := '%' || replace(replace(replace(coalesce(btrim(p_query), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_people jsonb;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_company is null or not coalesce(reservafacil_private.is_member(p_company), false) then
    return reservafacil_private.result(false, 'not_found');
  end if;
  if not coalesce(reservafacil_private.is_owner(p_company), false) then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  select coalesce(jsonb_agg(person order by last_booking desc nulls last, name), '[]'::jsonb) into v_people
  from (
    select (array_agg(c.id order by c.created_at desc, c.id))[1] as seed,
           jsonb_build_object(
             'id', (array_agg(c.id order by c.created_at desc, c.id))[1],
             'name', (array_agg(c.name order by c.created_at desc, c.id))[1],
             'email', (array_agg(c.email::text order by c.created_at desc, c.id))[1],
             'phone', (array_agg(c.phone order by c.created_at desc, c.id) filter (where c.phone is not null))[1],
             'bookings', count(b.id)::int,
             'last_booking', max(lower(b.period))) as person,
           (array_agg(c.name order by c.created_at desc, c.id))[1] as name,
           max(lower(b.period)) as last_booking
    from reservafacil.customers c
    left join reservafacil.bookings b on b.customer_id = c.id
    where c.company_id = p_company and c.anonymized_at is null
      and (btrim(coalesce(p_query, '')) = ''
           or c.name ilike v_like escape '\' or c.email::text ilike v_like escape '\' or coalesce(c.phone, '') ilike v_like escape '\')
    group by coalesce(lower(c.email::text), c.phone, c.user_id::text, c.id::text)
    order by max(lower(b.period)) desc nulls last
    limit 200
  ) people;
  return jsonb_build_object('ok', true, 'code', null, 'people', v_people);
end;
$$;

-- El propio cliente -------------------------------------------------------------------------------------------------------------------
create function reservafacil.my_customer_companies() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('company_id', x.company_id, 'company_name', x.name, 'slug', x.slug, 'bookings', x.bookings) order by x.name), '[]'::jsonb)
  from (
    select co.id as company_id, co.name, co.slug, count(b.id)::int as bookings
    from reservafacil.customers c
    join reservafacil.companies co on co.id = c.company_id
    left join reservafacil.bookings b on b.customer_id = c.id
    where c.anonymized_at is null and (select auth.uid()) is not null
      and (c.user_id = (select auth.uid()) or (c.user_id is null and c.email is not null and lower(c.email::text) = reservafacil_private.verified_email()))
    group by co.id, co.name, co.slug
  ) x
$$;

create function reservafacil.export_my_data(p_company uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  v_ids := reservafacil_private.identity_customers(p_company, v_uid);
  if v_uid is null or coalesce(array_length(v_ids, 1), 0) = 0 then
    return reservafacil_private.result(false, 'not_found');
  end if;
  perform reservafacil_private.audit_write(p_company, null, 'customer.exported', 'customer', v_ids[1]);
  return reservafacil_private.export_customers(p_company, v_ids);
end;
$$;

create function reservafacil.anonymize_my_data(p_company uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  v_ids := reservafacil_private.identity_customers(p_company, v_uid);
  if v_uid is null or coalesce(array_length(v_ids, 1), 0) = 0 then
    return reservafacil_private.result(false, 'not_found');
  end if;
  -- Quien se da de baja a sí mismo no queda atribuido a nadie en la auditoría.
  return reservafacil_private.anonymize_customers(p_company, v_ids, null);
end;
$$;

-- Retención (ADR-0008) ------------------------------------------------------------------------------------------------------------------
-- Anonimiza las fichas sin actividad durante el plazo (la última reserva terminó hace más, o no tiene reservas y se creó hace más)
-- y purga los avisos ya cerrados con más de N días. Salta lo que tenga una reserva futura o avisos sin enviar. Devuelve cuántas
-- fichas anonimizó. Recibe el reloj para poder fijarlo en las pruebas.
create function reservafacil_private.apply_retention(p_now timestamptz default now()) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_months integer;
  v_days integer;
  v_row record;
  v_result jsonb;
  v_total integer := 0;
begin
  select int_value into v_months from reservafacil_private.settings where key = 'retention.customer_months';
  select int_value into v_days from reservafacil_private.settings where key = 'retention.outbox_days';
  if v_months is null or v_days is null then
    return 0;
  end if;

  delete from reservafacil.notification_outbox o
  where o.status in ('sent', 'skipped', 'failed') and o.created_at < p_now - make_interval(days => v_days);

  for v_row in
    select c.id, c.company_id
    from reservafacil.customers c
    where c.anonymized_at is null
      and coalesce((select max(upper(b.period)) from reservafacil.bookings b where b.customer_id = c.id), c.created_at) < p_now - make_interval(months => v_months)
    order by c.created_at, c.id
  loop
    v_result := reservafacil_private.anonymize_customers(v_row.company_id, array[v_row.id], null, 'customer.retention_anonymized', p_now);
    if (v_result->>'ok')::boolean then
      v_total := v_total + coalesce((v_result->>'anonymized')::int, 0);
    end if;
  end loop;
  return v_total;
end;
$$;

revoke all on function reservafacil_private.person_customers(uuid, uuid), reservafacil_private.identity_customers(uuid, uuid), reservafacil_private.export_customers(uuid, uuid[]),
  reservafacil_private.anonymize_customers(uuid, uuid[], uuid, text, timestamptz), reservafacil_private.apply_retention(timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function reservafacil.export_customer_data(uuid, uuid), reservafacil.anonymize_customer(uuid, uuid), reservafacil.list_customer_people(uuid, text),
  reservafacil.my_customer_companies(), reservafacil.export_my_data(uuid), reservafacil.anonymize_my_data(uuid)
  from public, anon, authenticated, service_role;
grant execute on function reservafacil.export_customer_data(uuid, uuid), reservafacil.anonymize_customer(uuid, uuid), reservafacil.list_customer_people(uuid, text),
  reservafacil.my_customer_companies(), reservafacil.export_my_data(uuid), reservafacil.anonymize_my_data(uuid) to authenticated;

select cron.schedule('reservafacil_apply_retention', '47 3 * * *', 'select reservafacil_private.apply_retention()');
