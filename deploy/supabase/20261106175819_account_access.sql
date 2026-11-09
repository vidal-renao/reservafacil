-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106175819_account_access.sql. No editar a mano.
-- T-05: acceso y cuentas (REQ-001, 002, 004, 005, 030, 031).
--
--  * Alta de peluquería por invitación: reservafacil.accept_company_invitation (solo service_role). La invitación la genera
--    Vidal con un comando de servidor y se guarda solo su hash en reservafacil_private.company_invitations.
--  * Invitar empleados: crear la invitación es del owner; aceptarla (solo service_role) exige el email VERIFICADO de la
--    cuenta y que coincida con el de la invitación. Un enlace reenviado no da acceso.
--  * Baja de un empleado: una sola función cambia a la vez la membresía y la ficha (S-02 de T-02).
--  * Cuenta de cliente: como cada reserva de invitado lleva su propia ficha (T-03), la cuenta se vincula al LEER, por email
--    verificado. Una cuenta con el email sin verificar no ve nada.
--  * Reserva con enlace: reservafacil.get_booking_by_token devuelve un resumen sin datos personales del cliente.
--  * customers deja de ser escribible por service_role (pendiente de T-03).
--
-- Las funciones devuelven un jsonb con un código estable. Todas son SECURITY DEFINER con search_path vacío y solo las
-- ejecuta el rol que las necesita.

-- Email verificado ------------------------------------------------------------------------------------------------
create function reservafacil_private.verified_email_of(p_user uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select lower(u.email::text) from auth.users u where u.id = p_user and u.email_confirmed_at is not null
$$;

create function reservafacil_private.verified_email() returns text
language sql stable security definer set search_path = ''
as $$
  select reservafacil_private.verified_email_of((select auth.uid()))
$$;

revoke all on function reservafacil_private.verified_email_of(uuid) from public, anon, authenticated, service_role;
revoke all on function reservafacil_private.verified_email() from public, anon, authenticated, service_role;
grant execute on function reservafacil_private.verified_email() to authenticated;

-- Vinculación de la cuenta por email verificado (REQ-004) ----------------------------------------------------------------
create or replace function reservafacil_private.is_my_customer(p_customer uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from reservafacil.customers c
    where c.id = p_customer
      and (
        c.user_id = (select auth.uid())
        or (c.user_id is null and c.email is not null and lower(c.email::text) = reservafacil_private.verified_email())
      )
  )
$$;

drop policy customers_select on reservafacil.customers;
create policy customers_select on reservafacil.customers for select to authenticated
  using (
    reservafacil_private.is_owner(company_id)
    or user_id = (select auth.uid())
    or (user_id is null and email is not null and lower(email::text) = (select reservafacil_private.verified_email()))
    or reservafacil_private.employee_serves_customer(company_id, id)
  );

create or replace function reservafacil_private.resolve_customer_booking(p_token text, p_user uuid, p_booking uuid) returns uuid
language plpgsql stable security definer set search_path = ''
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

revoke insert, update, delete, truncate on reservafacil.customers from service_role;

-- Alta de peluquería (REQ-001) ------------------------------------------------------------------------------------
create function reservafacil.accept_company_invitation(p_token text, p_user uuid, p_slug text, p_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv reservafacil_private.company_invitations%rowtype;
  v_slug text := btrim(coalesce(p_slug, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_confirmed timestamptz;
  v_company uuid;
begin
  if p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  select u.email_confirmed_at into v_confirmed from auth.users u where u.id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  -- Bloqueo de la invitación: dos aceptaciones simultáneas se serializan y la segunda la ve ya usada.
  select * into v_inv from reservafacil_private.company_invitations i
  where i.token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found or v_inv.used_at is not null or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  if v_confirmed is null then
    return jsonb_build_object('ok', false, 'code', 'email_not_verified');
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 40 then
    return jsonb_build_object('ok', false, 'code', 'invalid_slug');
  end if;
  if char_length(v_name) not between 1 and 120 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  begin
    insert into reservafacil.companies (slug, name) values (v_slug, v_name) returning id into v_company;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'slug_taken');
  end;
  insert into reservafacil.memberships (company_id, user_id, role, active) values (v_company, p_user, 'owner', true);
  update reservafacil_private.company_invitations set used_at = now(), used_company_id = v_company where id = v_inv.id;
  perform reservafacil_private.audit_write(v_company, reservafacil_private.actor_ref_for_user(p_user), 'company.created', 'company', v_company);
  return jsonb_build_object('ok', true, 'company_id', v_company);
end;
$$;

-- Invitar empleados (REQ-002) ---------------------------------------------------------------------------------------
create function reservafacil.create_staff_invitation(p_company uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text;
  v_id uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not coalesce(reservafacil_private.is_owner(p_company), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into reservafacil.staff_invitations (company_id, email, token_hash, expires_at)
  values (p_company, v_email, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;
  perform reservafacil_private.audit_write(p_company, reservafacil_private.actor_ref_for_user(v_uid), 'staff_invitation.created', 'staff_invitation', v_id);
  return jsonb_build_object('ok', true, 'token', v_token, 'invitation_id', v_id, 'expires_at', v_expires);
end;
$$;

create function reservafacil.accept_staff_invitation(p_token text, p_user uuid, p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv reservafacil.staff_invitations%rowtype;
  v_email text;
  v_confirmed timestamptz;
  v_name text;
begin
  if p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  select lower(u.email::text), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select * into v_inv from reservafacil.staff_invitations i
  where i.token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found or v_inv.accepted_at is not null or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  if v_confirmed is null then
    return jsonb_build_object('ok', false, 'code', 'email_not_verified');
  end if;
  if lower(v_inv.email::text) <> v_email then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;

  -- Un owner existente conserva su rol; un empleado dado de baja se reactiva.
  insert into reservafacil.memberships (company_id, user_id, role, active)
  values (v_inv.company_id, p_user, 'employee', true)
  on conflict (company_id, user_id) do update set active = true where reservafacil.memberships.role = 'employee';

  v_name := left(coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), split_part(v_email, '@', 1)), 80);
  if exists (select 1 from reservafacil.employees e where e.company_id = v_inv.company_id and e.user_id = p_user) then
    update reservafacil.employees set active = true where company_id = v_inv.company_id and user_id = p_user;
  else
    insert into reservafacil.employees (company_id, user_id, display_name) values (v_inv.company_id, p_user, v_name);
  end if;

  update reservafacil.staff_invitations set accepted_at = now() where id = v_inv.id;
  perform reservafacil_private.audit_write(v_inv.company_id, reservafacil_private.actor_ref_for_user(p_user), 'staff_invitation.accepted', 'staff_invitation', v_inv.id);
  return jsonb_build_object('ok', true, 'company_id', v_inv.company_id);
end;
$$;

-- Baja de un empleado (REQ-030) -------------------------------------------------------------------------------------
create function reservafacil.deactivate_employee(p_employee uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_e reservafacil.employees%rowtype;
  v_future integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into v_e from reservafacil.employees e where e.id = p_employee;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not coalesce(reservafacil_private.is_owner(v_e.company_id), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- Las dos banderas cambian juntas o ninguna. Si es el último owner, el trigger de memberships lo impide.
  begin
    update reservafacil.employees set active = false where id = v_e.id;
    if v_e.user_id is not null then
      update reservafacil.memberships set active = false where company_id = v_e.company_id and user_id = v_e.user_id;
    end if;
  exception when sqlstate 'P0001' then
    return jsonb_build_object('ok', false, 'code', 'last_owner');
  end;

  select count(*)::int into v_future from reservafacil.bookings b
  where b.employee_id = v_e.id and b.status = 'confirmed' and lower(b.period) > now();
  perform reservafacil_private.audit_write(v_e.company_id, reservafacil_private.actor_ref_for_user(v_uid), 'employee.deactivated', 'employee', v_e.id);
  return jsonb_build_object('ok', true, 'future_bookings', v_future);
end;
$$;

-- Reserva con enlace (REQ-005) ----------------------------------------------------------------------------------------
create function reservafacil.get_booking_by_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select jsonb_build_object(
    'ok', true,
    'booking', jsonb_build_object(
      'id', b.id, 'status', b.status, 'start', lower(b.period), 'end', upper(b.period),
      'service', s.name, 'employee', e.display_name,
      'company', jsonb_build_object('name', c.name, 'slug', c.slug, 'phone', c.phone)
    )
  ) into v_result
  from reservafacil_private.booking_tokens t
  join reservafacil.bookings b on b.id = t.booking_id
  join reservafacil.services s on s.id = b.service_id
  join reservafacil.employees e on e.id = b.employee_id
  join reservafacil.companies c on c.id = b.company_id
  where t.token_hash = sha256(convert_to(p_token, 'UTF8')) and t.expires_at > now();
  return coalesce(v_result, jsonb_build_object('ok', false, 'code', 'not_found'));
end;
$$;

-- Permisos ------------------------------------------------------------------------------------------------------------
revoke all on function reservafacil.accept_company_invitation(text, uuid, text, text),
  reservafacil.accept_staff_invitation(text, uuid, text),
  reservafacil.get_booking_by_token(text),
  reservafacil.create_staff_invitation(uuid, text),
  reservafacil.deactivate_employee(uuid) from public, anon, authenticated, service_role;
grant execute on function reservafacil.accept_company_invitation(text, uuid, text, text),
  reservafacil.accept_staff_invitation(text, uuid, text),
  reservafacil.get_booking_by_token(text) to service_role;
grant execute on function reservafacil.create_staff_invitation(uuid, text), reservafacil.deactivate_employee(uuid) to authenticated;
