-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106133128_rls_and_grants.sql. No editar a mano.
-- T-02: funciones auxiliares, privilegios por columna y políticas RLS.
-- Los helpers son SECURITY DEFINER y los ejecuta postgres (BYPASSRLS), así que leer memberships desde una
-- política no provoca recursión. Solo cuentan membresías activas: una baja corta el acceso en la siguiente consulta.

create function reservafacil_private.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from reservafacil.memberships m
    where m.company_id = p_company and m.user_id = (select auth.uid()) and m.active
  )
$$;

create function reservafacil_private.is_owner(p_company uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from reservafacil.memberships m
    where m.company_id = p_company and m.user_id = (select auth.uid()) and m.active and m.role = 'owner'
  )
$$;

create function reservafacil_private.my_employee_id(p_company uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id
  from reservafacil.employees e
  join reservafacil.memberships m on m.company_id = e.company_id and m.user_id = e.user_id
  where e.company_id = p_company and e.user_id = (select auth.uid()) and e.active and m.active
  limit 1
$$;

revoke all on function reservafacil_private.is_member(uuid), reservafacil_private.is_owner(uuid), reservafacil_private.my_employee_id(uuid) from public, anon;
grant usage on schema reservafacil_private to authenticated;
grant execute on function reservafacil_private.is_member(uuid), reservafacil_private.is_owner(uuid), reservafacil_private.my_employee_id(uuid) to authenticated;

-- Privilegios: sin nada por defecto, solo lo que cada tabla necesita (principio de mínimo privilegio).
revoke all on all tables in schema reservafacil from anon, authenticated;

grant select on reservafacil.companies to authenticated;
grant update (name, address, phone, booking_horizon_days) on reservafacil.companies to authenticated;

grant select on reservafacil.memberships to authenticated;
grant update (role, active) on reservafacil.memberships to authenticated;

grant select (id, company_id, email, expires_at, accepted_at, created_at) on reservafacil.staff_invitations to authenticated;

grant select on reservafacil.employees to authenticated;
grant insert (company_id, user_id, display_name, active, sort_order) on reservafacil.employees to authenticated;
grant update (display_name, active, sort_order) on reservafacil.employees to authenticated;

grant select on reservafacil.services to authenticated;
grant insert (company_id, name, duration_min, price_chf, active) on reservafacil.services to authenticated;
grant update (name, duration_min, price_chf, active) on reservafacil.services to authenticated;

grant select, delete on reservafacil.employee_services to authenticated;
grant insert (company_id, employee_id, service_id) on reservafacil.employee_services to authenticated;

grant select, delete on reservafacil.weekly_schedules to authenticated;
grant insert (company_id, employee_id, weekday, start_min, end_min) on reservafacil.weekly_schedules to authenticated;
grant update (weekday, start_min, end_min) on reservafacil.weekly_schedules to authenticated;

grant select, delete on reservafacil.absences to authenticated;
grant insert (company_id, employee_id, period) on reservafacil.absences to authenticated;
grant update (period) on reservafacil.absences to authenticated;

grant select on reservafacil.customers to authenticated;

-- Políticas (solo para authenticated; anon no tiene privilegios).
create policy companies_select on reservafacil.companies for select to authenticated
  using (reservafacil_private.is_member(id));
create policy companies_update on reservafacil.companies for update to authenticated
  using (reservafacil_private.is_owner(id)) with check (reservafacil_private.is_owner(id));

create policy memberships_select on reservafacil.memberships for select to authenticated
  using (reservafacil_private.is_member(company_id));
create policy memberships_update on reservafacil.memberships for update to authenticated
  using (reservafacil_private.is_owner(company_id)) with check (reservafacil_private.is_owner(company_id));

create policy staff_invitations_select on reservafacil.staff_invitations for select to authenticated
  using (reservafacil_private.is_owner(company_id));

create policy employees_select on reservafacil.employees for select to authenticated
  using (reservafacil_private.is_member(company_id));
create policy employees_insert on reservafacil.employees for insert to authenticated
  with check (reservafacil_private.is_owner(company_id));
create policy employees_update on reservafacil.employees for update to authenticated
  using (reservafacil_private.is_owner(company_id)) with check (reservafacil_private.is_owner(company_id));

create policy services_select on reservafacil.services for select to authenticated
  using (reservafacil_private.is_member(company_id));
create policy services_insert on reservafacil.services for insert to authenticated
  with check (reservafacil_private.is_owner(company_id));
create policy services_update on reservafacil.services for update to authenticated
  using (reservafacil_private.is_owner(company_id)) with check (reservafacil_private.is_owner(company_id));

create policy employee_services_select on reservafacil.employee_services for select to authenticated
  using (reservafacil_private.is_member(company_id));
create policy employee_services_insert on reservafacil.employee_services for insert to authenticated
  with check (reservafacil_private.is_owner(company_id));
create policy employee_services_delete on reservafacil.employee_services for delete to authenticated
  using (reservafacil_private.is_owner(company_id));

-- Horarios y ausencias: el owner gestiona todos; un employee, solo los suyos.
create policy weekly_schedules_select on reservafacil.weekly_schedules for select to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy weekly_schedules_insert on reservafacil.weekly_schedules for insert to authenticated
  with check (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy weekly_schedules_update on reservafacil.weekly_schedules for update to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id))
  with check (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy weekly_schedules_delete on reservafacil.weekly_schedules for delete to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));

create policy absences_select on reservafacil.absences for select to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy absences_insert on reservafacil.absences for insert to authenticated
  with check (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy absences_update on reservafacil.absences for update to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id))
  with check (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));
create policy absences_delete on reservafacil.absences for delete to authenticated
  using (reservafacil_private.is_owner(company_id) or employee_id = reservafacil_private.my_employee_id(company_id));

-- Clientes: el owner ve los de su empresa y el cliente con cuenta, sus propias fichas.
-- La política del employee (clientes con citas suyas) llega con las reservas, en T-03.
create policy customers_select on reservafacil.customers for select to authenticated
  using (reservafacil_private.is_owner(company_id) or user_id = (select auth.uid()));
