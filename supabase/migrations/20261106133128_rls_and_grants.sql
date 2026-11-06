-- T-02: funciones auxiliares, privilegios por columna y políticas RLS.
-- Los helpers son SECURITY DEFINER y los ejecuta postgres (BYPASSRLS), así que leer memberships desde una
-- política no provoca recursión. Solo cuentan membresías activas: una baja corta el acceso en la siguiente consulta.

create function private.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.company_id = p_company and m.user_id = (select auth.uid()) and m.active
  )
$$;

create function private.is_owner(p_company uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.company_id = p_company and m.user_id = (select auth.uid()) and m.active and m.role = 'owner'
  )
$$;

create function private.my_employee_id(p_company uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id
  from public.employees e
  join public.memberships m on m.company_id = e.company_id and m.user_id = e.user_id
  where e.company_id = p_company and e.user_id = (select auth.uid()) and e.active and m.active
  limit 1
$$;

revoke all on function private.is_member(uuid), private.is_owner(uuid), private.my_employee_id(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid), private.is_owner(uuid), private.my_employee_id(uuid) to authenticated;

-- Privilegios: sin nada por defecto, solo lo que cada tabla necesita (principio de mínimo privilegio).
revoke all on all tables in schema public from anon, authenticated;

grant select on public.companies to authenticated;
grant update (name, address, phone, booking_horizon_days) on public.companies to authenticated;

grant select on public.memberships to authenticated;
grant update (role, active) on public.memberships to authenticated;

grant select (id, company_id, email, expires_at, accepted_at, created_at) on public.staff_invitations to authenticated;

grant select on public.employees to authenticated;
grant insert (company_id, user_id, display_name, active, sort_order) on public.employees to authenticated;
grant update (display_name, active, sort_order) on public.employees to authenticated;

grant select on public.services to authenticated;
grant insert (company_id, name, duration_min, price_chf, active) on public.services to authenticated;
grant update (name, duration_min, price_chf, active) on public.services to authenticated;

grant select, delete on public.employee_services to authenticated;
grant insert (company_id, employee_id, service_id) on public.employee_services to authenticated;

grant select, delete on public.weekly_schedules to authenticated;
grant insert (company_id, employee_id, weekday, start_min, end_min) on public.weekly_schedules to authenticated;
grant update (weekday, start_min, end_min) on public.weekly_schedules to authenticated;

grant select, delete on public.absences to authenticated;
grant insert (company_id, employee_id, period) on public.absences to authenticated;
grant update (period) on public.absences to authenticated;

grant select on public.customers to authenticated;

-- Políticas (solo para authenticated; anon no tiene privilegios).
create policy companies_select on public.companies for select to authenticated
  using (private.is_member(id));
create policy companies_update on public.companies for update to authenticated
  using (private.is_owner(id)) with check (private.is_owner(id));

create policy memberships_select on public.memberships for select to authenticated
  using (private.is_member(company_id));
create policy memberships_update on public.memberships for update to authenticated
  using (private.is_owner(company_id)) with check (private.is_owner(company_id));

create policy staff_invitations_select on public.staff_invitations for select to authenticated
  using (private.is_owner(company_id));

create policy employees_select on public.employees for select to authenticated
  using (private.is_member(company_id));
create policy employees_insert on public.employees for insert to authenticated
  with check (private.is_owner(company_id));
create policy employees_update on public.employees for update to authenticated
  using (private.is_owner(company_id)) with check (private.is_owner(company_id));

create policy services_select on public.services for select to authenticated
  using (private.is_member(company_id));
create policy services_insert on public.services for insert to authenticated
  with check (private.is_owner(company_id));
create policy services_update on public.services for update to authenticated
  using (private.is_owner(company_id)) with check (private.is_owner(company_id));

create policy employee_services_select on public.employee_services for select to authenticated
  using (private.is_member(company_id));
create policy employee_services_insert on public.employee_services for insert to authenticated
  with check (private.is_owner(company_id));
create policy employee_services_delete on public.employee_services for delete to authenticated
  using (private.is_owner(company_id));

-- Horarios y ausencias: el owner gestiona todos; un employee, solo los suyos.
create policy weekly_schedules_select on public.weekly_schedules for select to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy weekly_schedules_insert on public.weekly_schedules for insert to authenticated
  with check (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy weekly_schedules_update on public.weekly_schedules for update to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id))
  with check (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy weekly_schedules_delete on public.weekly_schedules for delete to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));

create policy absences_select on public.absences for select to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy absences_insert on public.absences for insert to authenticated
  with check (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy absences_update on public.absences for update to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id))
  with check (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));
create policy absences_delete on public.absences for delete to authenticated
  using (private.is_owner(company_id) or employee_id = private.my_employee_id(company_id));

-- Clientes: el owner ve los de su empresa y el cliente con cuenta, sus propias fichas.
-- La política del employee (clientes con citas suyas) llega con las reservas, en T-03.
create policy customers_select on public.customers for select to authenticated
  using (private.is_owner(company_id) or user_id = (select auth.uid()));
