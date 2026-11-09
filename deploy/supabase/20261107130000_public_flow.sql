-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261107130000_public_flow.sql. No editar a mano.
-- T-07 etapa A: funciones del flujo público (REQ-011, 014, 015, 033, 034, 004).
--
-- 1. reservafacil_private.free_slots admite una reserva a ignorar (REQ-033: el hueco nuevo puede solapar con el de la propia reserva
--    antigua). available_slots y available_days no cambian: la llaman sin ese argumento.
-- 2. La cuenta del cliente actúa sobre las reservas de invitado de su email verificado.
-- 3. get_customer_booking: «mi reserva» por enlace o por cuenta, con los identificadores que necesita el servidor.
-- 4. get_service_staff: empleados que pueden hacer un servicio.
-- 5. available_slots_for_change y available_days_for_change: huecos para modificar sin contar la propia reserva.
-- 6. my_bookings con empresa, servicio y empleado. 7. get_public_profile con la empresa y el horizonte.

drop function reservafacil_private.free_slots(uuid, uuid, uuid, date, date, timestamptz, integer);

-- 1. free_slots con la reserva a ignorar
create function reservafacil_private.free_slots(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_from date,
  p_to date,
  p_now timestamptz,
  p_limit integer default null,
  p_ignore_booking uuid default null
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
    where p_from is not null and p_to is not null and isfinite(p_from) and isfinite(p_to)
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
  select c.instant, c.emp
  from candidates c
  where (c.instant at time zone 'Europe/Zurich') = c.local_start
    and reservafacil_private.slot_rule_violation(p_company, p_service, c.emp, c.instant, p_now) is null
    and not exists (
      select 1 from reservafacil.bookings b
      where b.employee_id = c.emp and b.status = 'confirmed'
        and (p_ignore_booking is null or b.id <> p_ignore_booking)
        and b.period && tstzrange(c.instant, c.instant + make_interval(mins => c.duration))
    )
  limit p_limit
$$;

revoke all on function reservafacil_private.free_slots(uuid, uuid, uuid, date, date, timestamptz, integer, uuid) from public, anon, authenticated, service_role;

-- 2. La cuenta del cliente actúa (cancelar, modificar) sobre las reservas de invitado de su email VERIFICADO (ADR-0004,
--    decisión 7). «Mis reservas» ya las mostraba; resolve_customer_booking solo comparaba el user_id, así que actuar daba not_found.
create or replace function reservafacil_private.resolve_customer_booking(p_token text, p_user uuid, p_booking uuid) returns uuid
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
      where b.id = p_booking
        and (
          c.user_id = p_user
          or (c.user_id is null and c.email is not null and lower(c.email::text) = reservafacil_private.verified_email_of(p_user))
        )
    );
  end if;
  return null;
end;
$$;

-- 3. «Mi reserva» por enlace o por cuenta. Los identificadores son solo para el servidor (cambiar la reserva); la pantalla no
--    los muestra. Solo service_role.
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
    )
  ) into v_result
  from reservafacil.bookings b
  join reservafacil.services s on s.id = b.service_id
  join reservafacil.employees e on e.id = b.employee_id
  join reservafacil.companies c on c.id = b.company_id
  where b.id = v_id;
  return coalesce(v_result, jsonb_build_object('ok', false, 'code', 'not_found'));
end;
$$;

create or replace function reservafacil.get_booking_by_token(p_token text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select reservafacil.get_customer_booking(p_token, null, null)
$$;

-- 4. Empleados que pueden hacer un servicio (solo identificador y nombre), para elegir empleado al reservar.
create or replace function reservafacil.get_service_staff(p_slug text, p_service uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_staff jsonb;
begin
  if p_slug is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select c.id into v_company from reservafacil.companies c where c.slug = p_slug;
  if v_company is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.display_name) order by e.sort_order, e.created_at, e.id), '[]'::jsonb)
  into v_staff
  from reservafacil.employees e
  join reservafacil.employee_services es on es.employee_id = e.id and es.service_id = p_service
  join reservafacil.services s on s.id = es.service_id and s.company_id = v_company and s.active
  where e.company_id = v_company and e.active
    and (
      e.user_id is null
      or exists (select 1 from reservafacil.memberships m where m.company_id = e.company_id and m.user_id = e.user_id and m.active)
    );
  return jsonb_build_object('ok', true, 'code', null, 'staff', v_staff);
end;
$$;

-- 5. Huecos para modificar una reserva (REQ-033): igual que available_slots, pero la propia reserva no cuenta como ocupada
--    (el hueco nuevo puede solapar con el de la antigua). La reserva se identifica por enlace o por cuenta, nunca por un
--    identificador suelto: así nadie puede comparar la disponibilidad con y sin una reserva ajena para averiguar cuándo es.
--    Solo se ofrecen huecos si la reserva está confirmada y faltan 12 h o más (REQ-015). Sin empleado no hay «cualquiera»:
--    la modificación conserva o cambia a un empleado concreto.
create or replace function reservafacil.available_slots_for_change(p_token text, p_user uuid, p_booking uuid, p_employee uuid, p_day date)
returns table (slot_start timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct f.slot_start
  from (
    select b.id, b.company_id, b.service_id
    from reservafacil.bookings b
    where b.id = reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking)
      and b.status = 'confirmed' and lower(b.period) - now() >= interval '12 hours'
  ) bk,
  lateral (select p_employee is not null and p_day is not null and isfinite(p_day) as ok) a,
  lateral reservafacil_private.free_slots(bk.company_id, bk.service_id, p_employee, case when a.ok then p_day end, case when a.ok then p_day end, now(), null, bk.id) f
  where a.ok
  order by 1
$$;

create or replace function reservafacil.available_days_for_change(p_token text, p_user uuid, p_booking uuid, p_employee uuid, p_from date, p_to date)
returns table (day date)
language sql
stable
security definer
set search_path = ''
as $$
  select g.dd::date
  from (
    select b.id, b.company_id, b.service_id, c.booking_horizon_days as horizon
    from reservafacil.bookings b
    join reservafacil.companies c on c.id = b.company_id
    where b.id = reservafacil_private.resolve_customer_booking(p_token, p_user, p_booking)
      and b.status = 'confirmed' and lower(b.period) - now() >= interval '12 hours'
  ) bk,
  lateral (
    select case
             when p_employee is null or p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) then false
             else p_to >= p_from and p_to - p_from <= 61
           end as ok
  ) a,
  lateral generate_series(
    case when a.ok then greatest(p_from, (now() at time zone 'Europe/Zurich')::date)::timestamp end,
    case when a.ok then least(p_to, (now() at time zone 'Europe/Zurich')::date + bk.horizon)::timestamp end,
    interval '1 day'
  ) as g(dd)
  where exists (select 1 from reservafacil_private.free_slots(bk.company_id, bk.service_id, p_employee, g.dd::date, g.dd::date, now(), 1, bk.id))
  order by 1
$$;

-- 6. «Mis reservas» con lo necesario para cancelar y modificar (empresa, servicio, empleado).
drop function reservafacil.my_bookings();
create function reservafacil.my_bookings()
returns table (
  id uuid, status text, period tstzrange, service_name text, employee_name text, company_name text,
  company_slug text, company_phone text, company_id uuid, service_id uuid, employee_id uuid
)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.status, b.period, s.name, e.display_name, c.name, c.slug, c.phone, b.company_id, b.service_id, b.employee_id
  from reservafacil.bookings b
  join reservafacil.customers cu on cu.id = b.customer_id
  join reservafacil.services s on s.id = b.service_id
  join reservafacil.employees e on e.id = b.employee_id
  join reservafacil.companies c on c.id = b.company_id
  where cu.user_id = (select auth.uid())
     or (cu.user_id is null and cu.email is not null and lower(cu.email::text) = reservafacil_private.verified_email())
  order by lower(b.period) desc
  limit 100
$$;
revoke all on function reservafacil.my_bookings() from public, anon, authenticated, service_role;
grant execute on function reservafacil.my_bookings() to authenticated;

-- 7. El perfil público trae también la empresa y el horizonte (solo para el servidor: la página no los muestra).
create or replace function reservafacil.get_public_profile(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company reservafacil.companies%rowtype;
  v_services jsonb;
begin
  if p_slug is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select * into v_company from reservafacil.companies c where c.slug = p_slug;
  if not found then
    return reservafacil_private.result(false, 'not_found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'name', s.name, 'duration_min', s.duration_min, 'price_chf', s.price_chf
         ) order by s.name, s.id), '[]'::jsonb)
  into v_services
  from reservafacil.services s
  where s.company_id = v_company.id and s.active
    and exists (
      select 1
      from reservafacil.employee_services es
      join reservafacil.employees e on e.id = es.employee_id
      where es.service_id = s.id and e.company_id = v_company.id and e.active
        and (
          e.user_id is null
          or exists (select 1 from reservafacil.memberships m where m.company_id = e.company_id and m.user_id = e.user_id and m.active)
        )
    );

  return jsonb_build_object(
    'ok', true, 'code', null,
    'company_id', v_company.id, 'horizon_days', v_company.booking_horizon_days,
    'company', jsonb_build_object('name', v_company.name, 'address', v_company.address, 'phone', v_company.phone),
    'services', v_services
  );
end;
$$;

-- Permisos
revoke all on function reservafacil.get_customer_booking(text, uuid, uuid), reservafacil.get_service_staff(text, uuid),
  reservafacil.available_slots_for_change(text, uuid, uuid, uuid, date), reservafacil.available_days_for_change(text, uuid, uuid, uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function reservafacil.get_customer_booking(text, uuid, uuid), reservafacil.get_service_staff(text, uuid),
  reservafacil.available_slots_for_change(text, uuid, uuid, uuid, date), reservafacil.available_days_for_change(text, uuid, uuid, uuid, date, date)
  to service_role;
