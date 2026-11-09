-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261108110000_privacy_review.sql. No editar a mano.
-- T-09: correcciones de la revisión independiente.
--  A-01  «Persona» ya no se une por teléfono: un fijo compartido (salón, familia, pareja) fundiría a personas distintas y el
--        borrado, irreversible, alcanzaría a quien no lo pidió. Persona = misma cuenta o mismo email (sin distinguir mayúsculas).
--        La lista del owner agrupa con la misma regla.
--  A-02  Anonimizar bloquea las fichas y repite las comprobaciones tras el bloqueo; y una ficha anonimizada no admite reservas
--        nuevas (cierra la carrera con una reserva que se está creando a la vez).
--  A-04  La retención aísla cada ficha en su propia subtransacción (un fallo no aborta el resto), descarta los avisos atascados
--        de reservas que terminaron hace más del plazo, fecha la anonimización con el reloj recibido y avisa de lo que salta.
--  A-07  Anonimizar borra también los intentos de límite de SMS ligados a los avisos que borra.

create or replace function reservafacil_private.person_customers(p_company uuid, p_seed uuid) returns uuid[]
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
         or (s.email is not null and lower(c.email::text) = lower(s.email::text)))
  where s.id = p_seed and s.company_id = p_company
$$;

-- Una ficha anonimizada no admite reservas nuevas. Toma un bloqueo compartido de la fila para esperar a una anonimización en curso
-- y ver su resultado (READ COMMITTED).
create function reservafacil_private.bookings_customer_not_anonymized() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from reservafacil.customers c where c.id = new.customer_id and c.anonymized_at is not null for key share of c) then
    raise exception 'ficha anonimizada' using errcode = 'P0T09';
  end if;
  return new;
end;
$$;
revoke all on function reservafacil_private.bookings_customer_not_anonymized() from public, anon, authenticated, service_role;
create trigger bookings_customer_not_anonymized
  before insert on reservafacil.bookings
  for each row execute function reservafacil_private.bookings_customer_not_anonymized();

create or replace function reservafacil_private.anonymize_customers(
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
  -- Bloquea las fichas y mira el estado ya bloqueado: una reserva que se esté creando a la vez termina antes o espera.
  select coalesce(array_agg(x.id order by x.id), '{}'::uuid[]) into v_todo
  from (
    select c.id from reservafacil.customers c
    where c.id = any(p_ids) and c.company_id = p_company and c.anonymized_at is null
    order by c.id for update
  ) x;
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

  -- Lo que permitiría contactar o reconocer a la persona: SMS guardados, avisos (y los intentos de límite que gastaron), enlaces
  -- personales y referencia de actor.
  delete from reservafacil_private.rate_limit_hits h using reservafacil.notification_outbox o, reservafacil.bookings b
    where h.outbox_id = o.id and b.id = o.booking_id and b.customer_id = any(v_todo);
  delete from reservafacil.notification_outbox o using reservafacil.bookings b where b.id = o.booking_id and b.customer_id = any(v_todo);
  delete from reservafacil_private.booking_tokens t using reservafacil.bookings b where b.id = t.booking_id and b.customer_id = any(v_todo);
  delete from reservafacil_private.actor_refs a where a.customer_id = any(v_todo);

  update reservafacil.customers c
  set name = '[eliminado]', email = null, phone = null, user_id = null,
      sms_consent = false, sms_consent_at = null, sms_consent_source = null, sms_consent_actor = null,
      anonymized_at = p_now
  where c.id = any(v_todo);
  get diagnostics v_count = row_count;

  perform reservafacil_private.audit_write(p_company, p_actor, p_action, 'customer', v_todo[1]);
  return jsonb_build_object('ok', true, 'code', null, 'anonymized', v_count);
end;
$$;

-- Lista del owner: agrupa con la misma regla que person_customers (cuenta o email), no por teléfono.
create or replace function reservafacil.list_customer_people(p_company uuid, p_query text) returns jsonb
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
    select jsonb_build_object(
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
    group by coalesce(lower(c.email::text), c.user_id::text, c.id::text)
    order by max(lower(b.period)) desc nulls last
    limit 200
  ) people;
  return jsonb_build_object('ok', true, 'code', null, 'people', v_people);
end;
$$;

create or replace function reservafacil_private.apply_retention(p_now timestamptz default now()) returns integer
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
  v_skipped integer := 0;
begin
  select int_value into v_months from reservafacil_private.settings where key = 'retention.customer_months';
  select int_value into v_days from reservafacil_private.settings where key = 'retention.outbox_days';
  if v_months is null or v_days is null then
    return 0;
  end if;

  delete from reservafacil_private.rate_limit_hits h using reservafacil.notification_outbox o
    where h.outbox_id = o.id and o.status in ('sent', 'skipped', 'failed') and o.created_at < p_now - make_interval(days => v_days);
  delete from reservafacil.notification_outbox o
  where o.status in ('sent', 'skipped', 'failed') and o.created_at < p_now - make_interval(days => v_days);
  -- Avisos que nunca salieron de reservas que terminaron hace más del plazo (cola atascada): ya no sirven y no deben impedir la
  -- retención.
  delete from reservafacil_private.rate_limit_hits h using reservafacil.notification_outbox o
    where h.outbox_id = o.id and o.status in ('pending', 'sending') and o.created_at < p_now - make_interval(months => v_months)
      and not exists (select 1 from reservafacil.bookings b where b.id = o.booking_id and upper(b.period) >= p_now - make_interval(months => v_months));
  delete from reservafacil.notification_outbox o
  where o.status in ('pending', 'sending') and o.created_at < p_now - make_interval(months => v_months)
    and not exists (select 1 from reservafacil.bookings b where b.id = o.booking_id and upper(b.period) >= p_now - make_interval(months => v_months));

  for v_row in
    select c.id, c.company_id
    from reservafacil.customers c
    where c.anonymized_at is null
      and coalesce((select max(upper(b.period)) from reservafacil.bookings b where b.customer_id = c.id), c.created_at) < p_now - make_interval(months => v_months)
    order by c.created_at, c.id
    limit 500
  loop
    begin
      v_result := reservafacil_private.anonymize_customers(v_row.company_id, array[v_row.id], null, 'customer.retention_anonymized', p_now);
      if (v_result->>'ok')::boolean then
        v_total := v_total + coalesce((v_result->>'anonymized')::int, 0);
      else
        v_skipped := v_skipped + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
    end;
  end loop;
  if v_skipped > 0 then
    raise warning 'apply_retention: % fichas saltadas (reserva futura, avisos sin enviar o error)', v_skipped;
  end if;
  return v_total;
end;
$$;

revoke all on function reservafacil_private.person_customers(uuid, uuid), reservafacil_private.anonymize_customers(uuid, uuid[], uuid, text, timestamptz),
  reservafacil_private.apply_retention(timestamptz) from public, anon, authenticated, service_role;
revoke all on function reservafacil.list_customer_people(uuid, text) from public, anon, authenticated, service_role;
grant execute on function reservafacil.list_customer_people(uuid, text) to authenticated;
