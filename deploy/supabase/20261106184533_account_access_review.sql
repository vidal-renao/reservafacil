-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106184533_account_access_review.sql. No editar a mano.
-- T-05: correcciones de la revisión independiente.
--
-- A-05  accept_staff_invitation: si el email de la cuenta era NULL, `lower(v_inv.email) <> NULL` es NULL y el `if` no
--       saltaba, de modo que una cuenta sin email (hoy inalcanzable) aceptaba la invitación de otro. Mismo fallo de tres
--       valores que se corrigió en T-03. Ahora se compara con `is distinct from` y un email nulo se rechaza.
-- A-07  reservafacil.my_bookings(): «mis reservas» son las del propio usuario. La política general de bookings deja que un owner
--       o un empleado vean las de todo su salón, así que la pantalla de la cuenta no puede consultarlas sin filtro.
-- A-08  slugs reservados: T-07 publicará el perfil de cada salón en /{locale}/{slug}; no pueden coincidir con rutas.
-- A-11  máximo de invitaciones de personal pendientes por empresa (anti spam desde el nombre de la plataforma).
-- A-13  deactivate_employee solo interpreta como «último owner» el error del trigger correspondiente.

-- A-08 y alta de empresa -------------------------------------------------------------------------------------------
create or replace function reservafacil.accept_company_invitation(p_token text, p_user uuid, p_slug text, p_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv reservafacil_private.company_invitations%rowtype;
  v_slug text := btrim(coalesce(p_slug, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_confirmed timestamptz;
  v_company uuid;
  -- Rutas de la aplicación y nombres de la plataforma que no pueden ser el slug de un salón.
  c_reserved constant text[] := array[
    'login', 'signup', 'forgot-password', 'reset-password', 'dashboard', 'account', 'onboarding', 'staff-invite',
    'booking', 'auth', 'api', 'admin', 'de', 'en', 'es', 'reservafacil', 'www', 'app', 'static', 'public', 'assets'
  ];
begin
  if p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  select u.email_confirmed_at into v_confirmed from auth.users u where u.id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select * into v_inv from reservafacil_private.company_invitations i
  where i.token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found or v_inv.used_at is not null or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;
  if v_confirmed is null then
    return jsonb_build_object('ok', false, 'code', 'email_not_verified');
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 40 or v_slug = any(c_reserved) then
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

-- A-11 ---------------------------------------------------------------------------------------------------------------
create or replace function reservafacil.create_staff_invitation(p_company uuid, p_email text) returns jsonb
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
  if (select count(*) from reservafacil.staff_invitations i
      where i.company_id = p_company and i.accepted_at is null and i.expires_at > now()) >= 20 then
    return jsonb_build_object('ok', false, 'code', 'too_many_pending');
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into reservafacil.staff_invitations (company_id, email, token_hash, expires_at)
  values (p_company, v_email, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;
  perform reservafacil_private.audit_write(p_company, reservafacil_private.actor_ref_for_user(v_uid), 'staff_invitation.created', 'staff_invitation', v_id);
  return jsonb_build_object('ok', true, 'token', v_token, 'invitation_id', v_id, 'expires_at', v_expires);
end;
$$;

-- A-05 ---------------------------------------------------------------------------------------------------------------
create or replace function reservafacil.accept_staff_invitation(p_token text, p_user uuid, p_display_name text) returns jsonb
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
  -- Una cuenta sin email nunca coincide con una invitación (NULL no es igual a nada).
  if v_email is null or lower(v_inv.email::text) is distinct from v_email then
    return jsonb_build_object('ok', false, 'code', 'invalid_invitation');
  end if;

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

-- A-13 ---------------------------------------------------------------------------------------------------------------
create or replace function reservafacil.deactivate_employee(p_employee uuid) returns jsonb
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

  begin
    update reservafacil.employees set active = false where id = v_e.id;
    if v_e.user_id is not null then
      update reservafacil.memberships set active = false where company_id = v_e.company_id and user_id = v_e.user_id;
    end if;
  exception when sqlstate 'P0001' then
    -- Solo el trigger del último owner da este error aquí; cualquier otro se propaga.
    if sqlerrm like '%sin owner activo%' then
      return jsonb_build_object('ok', false, 'code', 'last_owner');
    end if;
    raise;
  end;

  select count(*)::int into v_future from reservafacil.bookings b
  where b.employee_id = v_e.id and b.status = 'confirmed' and lower(b.period) > now();
  perform reservafacil_private.audit_write(v_e.company_id, reservafacil_private.actor_ref_for_user(v_uid), 'employee.deactivated', 'employee', v_e.id);
  return jsonb_build_object('ok', true, 'future_bookings', v_future);
end;
$$;

-- A-07 ---------------------------------------------------------------------------------------------------------------
create function reservafacil.my_bookings()
returns table (id uuid, status text, period tstzrange, service_name text, employee_name text, company_name text)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.status, b.period, s.name, e.display_name, c.name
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
