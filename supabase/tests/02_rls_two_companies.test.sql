-- T-02: RLS con dos empresas (REQ-024, REQ-030). Actores: owner A, employee A, employee A dado de baja,
-- owner B, cliente con cuenta, anónimo.
-- Los ayudantes viven en un esquema creado dentro de la transaccion (se deshace con el rollback). Con funciones en
-- pg_temp, PostgreSQL 17 (imagen local) se cae con un segfault al leer tablas con RLS como authenticated.
-- tap_h.n  cuenta filas visibles (-1 permiso denegado, -2 otro error).
-- tap_h.w  ejecuta una escritura y devuelve las filas afectadas (0 = la RLS la filtró; -1 permiso/RLS; -2 otro error).
-- Un 0 en una escritura prueba que la RLS no dejó tocar nada: la fila no cambia. Al final se relee como postgres.
begin;
select plan(102);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;

create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;

create function tap_h.act(who text) returns void language plpgsql as $$
begin
  execute 'reset role';
  if who = 'postgres' then
    return;
  elsif who = 'anon' then
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;

create function tap_h.n(q text) returns int language plpgsql as $$
declare c int;
begin
  execute 'select count(*) from (' || q || ') s' into c;
  return c;
exception
  when sqlstate '42501' then return -1;
  when others then return -2;
end $$;

create function tap_h.w(q text) returns int language plpgsql as $$
declare c int;
begin
  execute q;
  get diagnostics c = row_count;
  return c;
exception
  when sqlstate '42501' then return -1;
  when others then return -2;
end $$;

create function tap_h.ws(q text) returns text language plpgsql as $$
declare c int;
begin
  execute q;
  get diagnostics c = row_count;
  return c::text;
exception
  when others then return sqlstate;
end $$;

create function tap_h.snap() returns text language sql as $$
  select concat_ws(',',
    tap_h.n('select 1 from public.companies'),
    tap_h.n('select 1 from public.memberships'),
    tap_h.n('select 1 from public.employees'),
    tap_h.n('select 1 from public.services'),
    tap_h.n('select 1 from public.employee_services'),
    tap_h.n('select 1 from public.weekly_schedules'),
    tap_h.n('select 1 from public.absences'),
    tap_h.n('select 1 from public.customers'),
    tap_h.n('select 1 from public.staff_invitations'))
$$;

grant execute on all functions in schema tap_h to anon, authenticated;

-- Fixture ------------------------------------------------------------------
insert into auth.users (id, email)
select tap_h.u(n), n || '@test.local' from unnest(array['ownerA', 'empA', 'empAx', 'ownerB', 'cust', 'nobody']) n;

insert into public.companies (id, slug, name) values
  (tap_h.u('cA'), 'salon-a', 'Salon A'),
  (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role, active) values
  (tap_h.u('cA'), tap_h.u('ownerA'), 'owner', true),
  (tap_h.u('cA'), tap_h.u('empA'), 'employee', true),
  (tap_h.u('cA'), tap_h.u('empAx'), 'employee', false),
  (tap_h.u('cB'), tap_h.u('ownerB'), 'owner', true);
insert into public.employees (id, company_id, user_id, display_name, active) values
  (tap_h.u('eA1'), tap_h.u('cA'), tap_h.u('ownerA'), 'Owner A', true),
  (tap_h.u('eA2'), tap_h.u('cA'), tap_h.u('empA'), 'Emp A', true),
  (tap_h.u('eA3'), tap_h.u('cA'), tap_h.u('empAx'), 'Emp A baja', false),
  (tap_h.u('eB1'), tap_h.u('cB'), tap_h.u('ownerB'), 'Owner B', true);
insert into public.services (id, company_id, name, duration_min) values
  (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30),
  (tap_h.u('sB'), tap_h.u('cB'), 'Corte', 30);
insert into public.employee_services (company_id, employee_id, service_id) values
  (tap_h.u('cA'), tap_h.u('eA1'), tap_h.u('sA')),
  (tap_h.u('cA'), tap_h.u('eA2'), tap_h.u('sA')),
  (tap_h.u('cB'), tap_h.u('eB1'), tap_h.u('sB'));
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values
  (tap_h.u('cA'), tap_h.u('eA1'), 1, 540, 1080),
  (tap_h.u('cA'), tap_h.u('eA2'), 1, 540, 1080),
  (tap_h.u('cB'), tap_h.u('eB1'), 1, 540, 1080);
insert into public.absences (company_id, employee_id, period) values
  (tap_h.u('cA'), tap_h.u('eA1'), tstzrange('2027-01-04', '2027-01-05')),
  (tap_h.u('cA'), tap_h.u('eA2'), tstzrange('2027-01-04', '2027-01-05')),
  (tap_h.u('cB'), tap_h.u('eB1'), tstzrange('2027-01-04', '2027-01-05'));
insert into public.customers (id, company_id, user_id, name, email) values
  (tap_h.u('cuA'), tap_h.u('cA'), tap_h.u('cust'), 'Cliente', 'cust@test.local'),
  (tap_h.u('cuA2'), tap_h.u('cA'), null, 'Sin cuenta', 'x@test.local'),
  (tap_h.u('cuB'), tap_h.u('cB'), tap_h.u('cust'), 'Cliente', 'cust@test.local');
insert into public.staff_invitations (company_id, email, token_hash, expires_at) values
  (tap_h.u('cA'), 'inv-a@test.local', sha256('invA'::bytea), now() + interval '7 days'),
  (tap_h.u('cB'), 'inv-b@test.local', sha256('invB'::bytea), now() + interval '7 days');
insert into private.company_invitations (token_hash, expires_at)
values (sha256('invC'::bytea), now() + interval '7 days');

-- Lecturas: companies, memberships, employees, services, employee_services, weekly_schedules, absences, customers, staff_invitations
select tap_h.act('ownerA');
select is(tap_h.snap(), '1,3,3,1,2,2,2,2,1', 'owner A ve solo los datos de su empresa');
select is(tap_h.n('select id, email from public.staff_invitations'), 1, 'owner A lee las columnas no secretas de las invitaciones');
select is(tap_h.n('select token_hash from public.staff_invitations'), -1, 'nadie lee token_hash desde la API');
select is(tap_h.n('select 1 from private.company_invitations'), -1, 'owner A no accede al esquema private');

select tap_h.act('empA');
select is(tap_h.snap(), '1,3,3,1,2,1,1,0,0', 'employee A ve su empresa y solo su horario y sus ausencias');

select tap_h.act('empAx');
select is(tap_h.snap(), '0,0,0,0,0,0,0,0,0', 'employee A dado de baja no ve nada');

select tap_h.act('ownerB');
select is(tap_h.snap(), '1,1,1,1,1,1,1,1,1', 'owner B ve solo los datos de la empresa B');

select tap_h.act('cust');
select is(tap_h.snap(), '0,0,0,0,0,0,0,2,0', 'cliente con cuenta ve solo sus propias fichas de cliente');

select tap_h.act('nobody');
select is(tap_h.snap(), '0,0,0,0,0,0,0,0,0', 'usuario autenticado sin membresía no ve nada');

select tap_h.act('anon');
select is(tap_h.snap(), '-1,-1,-1,-1,-1,-1,-1,-1,-1', 'anónimo no tiene acceso a ninguna tabla');
select is(tap_h.n('select 1 from private.company_invitations'), -1, 'anónimo no accede al esquema private');

-- Escrituras de employee A
select tap_h.act('empA');
select is(tap_h.w(format($$update public.companies set name = 'h' where id = %L$$, tap_h.u('cA'))), 0, 'employee no edita la empresa');
select is(tap_h.w(format($$update public.memberships set role = 'owner' where company_id = %L and user_id = %L$$, tap_h.u('cA'), tap_h.u('empA'))), 0, 'employee no se asciende a owner');
select is(tap_h.w(format($$update public.memberships set active = true where company_id = %L and user_id = %L$$, tap_h.u('cA'), tap_h.u('empAx'))), 0, 'employee no reactiva a otro');
select is(tap_h.w(format($$insert into public.employees (company_id, display_name) values (%L, 'x')$$, tap_h.u('cA'))), -1, 'employee no crea empleados');
select is(tap_h.w(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 30)$$, tap_h.u('cA'))), -1, 'employee no crea servicios');
select is(tap_h.w(format($$update public.services set name = 'h' where id = %L$$, tap_h.u('sA'))), 0, 'employee no edita servicios');
select is(tap_h.w(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, tap_h.u('cA'), tap_h.u('eA3'), tap_h.u('sA'))), -1, 'employee no asigna servicios');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 2, 540, 600)$$, tap_h.u('cA'), tap_h.u('eA2'))), 1, 'employee crea su propio horario');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 3, 540, 600)$$, tap_h.u('cA'), tap_h.u('eA1'))), -1, 'employee no crea el horario de otro');
select is(tap_h.w(format($$update public.weekly_schedules set end_min = 1000 where employee_id = %L$$, tap_h.u('eA1'))), 0, 'employee no edita el horario de otro');
select is(tap_h.w(format($$update public.weekly_schedules set end_min = 1000 where employee_id = %L and weekday = 1$$, tap_h.u('eA2'))), 1, 'employee edita su propio horario');
select is(tap_h.w(format($$update public.weekly_schedules set employee_id = %L where employee_id = %L and weekday = 2$$, tap_h.u('eA1'), tap_h.u('eA2'))), -1, 'employee no traspasa su horario a otro');
select is(tap_h.w(format($$delete from public.weekly_schedules where employee_id = %L$$, tap_h.u('eA1'))), 0, 'employee no borra el horario de otro');
select is(tap_h.w(format($$delete from public.weekly_schedules where employee_id = %L and weekday = 2$$, tap_h.u('eA2'))), 1, 'employee borra su propio horario');
select is(tap_h.w(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-02-01', '2027-02-02'))$$, tap_h.u('cA'), tap_h.u('eA2'))), 1, 'employee registra su propia ausencia');
select is(tap_h.w(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-02-01', '2027-02-02'))$$, tap_h.u('cA'), tap_h.u('eA1'))), -1, 'employee no registra la ausencia de otro');
select is(tap_h.w(format($$delete from public.absences where employee_id = %L$$, tap_h.u('eA1'))), 0, 'employee no borra la ausencia de otro');
select is(tap_h.w(format($$insert into public.staff_invitations (company_id, email, token_hash, expires_at) values (%L, 'z@test.local', sha256('z'::bytea), now() + interval '1 day')$$, tap_h.u('cA'))), -1, 'employee no crea invitaciones');

-- Escrituras de employee dado de baja
select tap_h.act('empAx');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 4, 540, 600)$$, tap_h.u('cA'), tap_h.u('eA3'))), -1, 'employee de baja no crea horarios');
select is(tap_h.w(format($$update public.companies set name = 'h' where id = %L$$, tap_h.u('cA'))), 0, 'employee de baja no edita la empresa');

-- Escrituras de cliente y anónimo
select tap_h.act('cust');
select is(tap_h.w(format($$update public.customers set name = 'h' where id = %L$$, tap_h.u('cuA'))), -1, 'cliente no edita su ficha directamente');
select is(tap_h.w(format($$update public.memberships set active = false where company_id = %L$$, tap_h.u('cA'))), 0, 'cliente no toca membresías');
select is(tap_h.w($$insert into public.companies (slug, name) values ('cliente-co', 'x')$$), -1, 'cliente no crea empresas');

select tap_h.act('anon');
select is(tap_h.w($$insert into public.companies (slug, name) values ('anon-co', 'x')$$), -1, 'anónimo no crea empresas');
select is(tap_h.w(format($$insert into public.customers (company_id, name) values (%L, 'x')$$, tap_h.u('cA'))), -1, 'anónimo no crea clientes');

-- Escrituras de owner B contra la empresa A
select tap_h.act('ownerB');
select is(tap_h.w(format($$update public.companies set name = 'h' where id = %L$$, tap_h.u('cA'))), 0, 'owner B no edita la empresa A');
select is(tap_h.w(format($$insert into public.employees (company_id, display_name) values (%L, 'x')$$, tap_h.u('cA'))), -1, 'owner B no crea empleados en A');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 5, 540, 600)$$, tap_h.u('cA'), tap_h.u('eA1'))), -1, 'owner B no crea horarios en A');
select is(tap_h.w(format($$delete from public.weekly_schedules where employee_id = %L$$, tap_h.u('eA1'))), 0, 'owner B no borra horarios de A');
select is(tap_h.w(format($$update public.services set name = 'h' where id = %L$$, tap_h.u('sA'))), 0, 'owner B no edita servicios de A');
select is(tap_h.ws(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, tap_h.u('cB'), tap_h.u('eB1'), tap_h.u('sA'))), '23503', 'owner B no asigna un servicio de A a su empleado (FK compuesta)');

-- Escrituras de owner A
select tap_h.act('ownerA');
select is(tap_h.w(format($$update public.companies set name = 'Salon A2' where id = %L$$, tap_h.u('cA'))), 1, 'owner A edita su empresa');
select is(tap_h.w(format($$update public.companies set name = 'h' where id = %L$$, tap_h.u('cB'))), 0, 'owner A no edita la empresa B');
select is(tap_h.w(format($$update public.companies set slug = 'nuevo-slug' where id = %L$$, tap_h.u('cA'))), -1, 'owner A no cambia el slug');
select is(tap_h.w(format($$update public.companies set booking_horizon_days = 90 where id = %L$$, tap_h.u('cA'))), 1, 'owner A cambia el horizonte de reserva');
select is(tap_h.w($$insert into public.companies (slug, name) values ('nueva-co', 'x')$$), -1, 'owner A no crea empresas');
select is(tap_h.w(format($$delete from public.companies where id = %L$$, tap_h.u('cA'))), -1, 'owner A no borra su empresa');
select is(tap_h.ws(format($$update public.memberships set role = 'employee' where company_id = %L and user_id = %L$$, tap_h.u('cA'), tap_h.u('ownerA'))), 'P0001', 'owner A no se degrada si es el último owner');
select is(tap_h.w(format($$insert into public.memberships (company_id, user_id, role) values (%L, %L, 'employee')$$, tap_h.u('cA'), tap_h.u('nobody'))), -1, 'owner A no crea membresías directamente');
select is(tap_h.w(format($$delete from public.memberships where company_id = %L and user_id = %L$$, tap_h.u('cA'), tap_h.u('empAx'))), -1, 'owner A no borra membresías');
select is(tap_h.w(format($$update public.memberships set active = false where company_id = %L and user_id = %L$$, tap_h.u('cB'), tap_h.u('ownerB'))), 0, 'owner A no toca membresías de B');
select is(tap_h.w(format($$insert into public.employees (company_id, display_name) values (%L, 'Nueva')$$, tap_h.u('cA'))), 1, 'owner A crea un empleado');
select is(tap_h.w(format($$insert into public.employees (company_id, display_name) values (%L, 'x')$$, tap_h.u('cB'))), -1, 'owner A no crea empleados en B');
select is(tap_h.ws(format($$insert into public.employees (company_id, user_id, display_name) values (%L, %L, 'x')$$, tap_h.u('cA'), tap_h.u('ownerB'))), '23503', 'owner A no vincula a un usuario de B (FK compuesta)');
select is(tap_h.w(format($$update public.employees set display_name = 'h' where id = %L$$, tap_h.u('eB1'))), 0, 'owner A no edita empleados de B');
select is(tap_h.w(format($$delete from public.employees where id = %L$$, tap_h.u('eA3'))), -1, 'owner A no borra empleados (se dan de baja)');
select is(tap_h.w(format($$insert into public.services (company_id, name, duration_min) values (%L, 'Tinte', 60)$$, tap_h.u('cA'))), 1, 'owner A crea un servicio');
select is(tap_h.w(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 30)$$, tap_h.u('cB'))), -1, 'owner A no crea servicios en B');
select is(tap_h.w(format($$update public.services set name = 'h' where id = %L$$, tap_h.u('sB'))), 0, 'owner A no edita servicios de B');
select is(tap_h.ws(format($$insert into public.services (company_id, name, duration_min) values (%L, 'Mal', 20)$$, tap_h.u('cA'))), '23514', 'owner A no crea un servicio con duración inválida');
select is(tap_h.w(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, tap_h.u('cA'), tap_h.u('eA3'), tap_h.u('sA'))), 1, 'owner A asigna un servicio a un empleado');
select is(tap_h.ws(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, tap_h.u('cA'), tap_h.u('eA1'), tap_h.u('sB'))), '23503', 'owner A no asigna un servicio de B (FK compuesta)');
select is(tap_h.w(format($$delete from public.employee_services where company_id = %L and employee_id = %L$$, tap_h.u('cA'), tap_h.u('eA3'))), 1, 'owner A quita una asignación');
select is(tap_h.w(format($$delete from public.employee_services where company_id = %L$$, tap_h.u('cB'))), 0, 'owner A no quita asignaciones de B');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 2, 540, 600)$$, tap_h.u('cA'), tap_h.u('eA1'))), 1, 'owner A crea un horario');
select is(tap_h.w(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 2, 540, 600)$$, tap_h.u('cB'), tap_h.u('eB1'))), -1, 'owner A no crea horarios en B');
select is(tap_h.ws(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 1, 600, 700)$$, tap_h.u('cA'), tap_h.u('eA1'))), '23P01', 'owner A no crea un horario solapado');
select is(tap_h.w(format($$update public.weekly_schedules set end_min = 1000 where employee_id = %L and weekday = 1$$, tap_h.u('eA1'))), 1, 'owner A edita un horario');
select is(tap_h.w(format($$delete from public.weekly_schedules where employee_id = %L$$, tap_h.u('eB1'))), 0, 'owner A no borra horarios de B');
select is(tap_h.w(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-03-01', '2027-03-02'))$$, tap_h.u('cA'), tap_h.u('eA1'))), 1, 'owner A registra una ausencia');
select is(tap_h.w(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-03-01', '2027-03-02'))$$, tap_h.u('cB'), tap_h.u('eB1'))), -1, 'owner A no registra ausencias en B');
select is(tap_h.w(format($$delete from public.absences where employee_id = %L$$, tap_h.u('eB1'))), 0, 'owner A no borra ausencias de B');
select is(tap_h.w(format($$insert into public.customers (company_id, name) values (%L, 'x')$$, tap_h.u('cA'))), -1, 'owner A no crea clientes directamente');
select is(tap_h.w(format($$update public.customers set name = 'h' where company_id = %L$$, tap_h.u('cA'))), -1, 'owner A no edita clientes directamente');
select is(tap_h.w(format($$delete from public.customers where company_id = %L$$, tap_h.u('cA'))), -1, 'owner A no borra clientes directamente');
select is(tap_h.w(format($$insert into public.staff_invitations (company_id, email, token_hash, expires_at) values (%L, 'z@test.local', sha256('z'::bytea), now() + interval '1 day')$$, tap_h.u('cA'))), -1, 'las invitaciones se crean solo desde el servidor');
select is(tap_h.w(format($$delete from public.staff_invitations where company_id = %L$$, tap_h.u('cA'))), -1, 'owner A no borra invitaciones directamente');

-- Cobertura añadida tras la revisión independiente (S-03)
select tap_h.act('empA');
select is(tap_h.w(format($$update public.employees set display_name = 'h' where id = %L$$, tap_h.u('eA1'))), 0, 'employee no edita empleados');
select is(tap_h.w(format($$update public.employees set active = false where id = %L$$, tap_h.u('eA3'))), 0, 'employee no desactiva empleados');
select is(tap_h.w(format($$update public.absences set period = tstzrange('2027-05-01', '2027-05-02') where employee_id = %L$$, tap_h.u('eA1'))), 0, 'employee no edita la ausencia de otro');
select is(tap_h.w(format($$update public.absences set period = tstzrange('2027-05-01', '2027-05-02') where employee_id = %L$$, tap_h.u('eA2'))), 2, 'employee edita sus propias ausencias');
select is(tap_h.w(format($$delete from public.employee_services where company_id = %L$$, tap_h.u('cA'))), 0, 'employee no quita asignaciones de servicios');

select tap_h.act('ownerA');
select is(tap_h.w(format($$update public.memberships set user_id = %L where company_id = %L and user_id = %L$$, tap_h.u('nobody'), tap_h.u('cA'), tap_h.u('empAx'))), -1, 'owner A no cambia el user_id de una membresía');
select is(tap_h.w(format($$update public.memberships set company_id = %L where company_id = %L and user_id = %L$$, tap_h.u('cB'), tap_h.u('cA'), tap_h.u('empAx'))), -1, 'owner A no mueve una membresía a otra empresa');
select is(tap_h.w(format($$update public.employees set company_id = %L where id = %L$$, tap_h.u('cB'), tap_h.u('eA3'))), -1, 'owner A no mueve un empleado a B');
select is(tap_h.w(format($$update public.employees set user_id = %L where id = %L$$, tap_h.u('nobody'), tap_h.u('eA3'))), -1, 'owner A no cambia el user_id de un empleado');
select is(tap_h.w(format($$update public.services set company_id = %L where id = %L$$, tap_h.u('cB'), tap_h.u('sA'))), -1, 'owner A no mueve un servicio a B');
select is(tap_h.w(format($$update public.weekly_schedules set company_id = %L where employee_id = %L$$, tap_h.u('cB'), tap_h.u('eA1'))), -1, 'owner A no mueve un horario a B');
select is(tap_h.w(format($$update public.weekly_schedules set employee_id = %L where employee_id = %L and weekday = 2$$, tap_h.u('eA2'), tap_h.u('eA1'))), -1, 'owner A no reasigna un horario a otro empleado');

select tap_h.act('ownerB');
select is(tap_h.w(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-06-01', '2027-06-02'))$$, tap_h.u('cA'), tap_h.u('eA1'))), -1, 'owner B no registra ausencias en A');
select is(tap_h.w(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 30)$$, tap_h.u('cA'))), -1, 'owner B no crea servicios en A');
select is(tap_h.w(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, tap_h.u('cA'), tap_h.u('eA1'), tap_h.u('sA'))), -1, 'owner B no asigna servicios en A');
select is(tap_h.w(format($$update public.absences set period = tstzrange('2027-05-01', '2027-05-02') where employee_id = %L$$, tap_h.u('eA1'))), 0, 'owner B no edita ausencias de A');

-- Nada de B ha cambiado
select tap_h.act('postgres');
select is((select name from public.companies where id = tap_h.u('cB')), 'Salon B', 'la empresa B no cambió');
select is((select count(*)::int from public.employees where company_id = tap_h.u('cB')), 1, 'los empleados de B no cambiaron');
select is((select name from public.services where id = tap_h.u('sA')), 'Corte', 'el servicio de A no fue editado por quien no debía');

-- S-02: la baja es memberships.active. Con employees.active = false y la membresía activa se conserva la lectura
-- de la empresa, pero se pierde el acceso a horarios y ausencias. T-05/T-06 fijarán ambas banderas a la vez.
insert into auth.users (id, email) values (tap_h.u('empAy'), 'empAy@test.local');
insert into public.memberships (company_id, user_id, role, active) values (tap_h.u('cA'), tap_h.u('empAy'), 'employee', true);
insert into public.employees (company_id, user_id, display_name, active) values (tap_h.u('cA'), tap_h.u('empAy'), 'Emp Ay', false);
select tap_h.act('empAy');
select is(tap_h.n('select 1 from public.companies'), 1, 'employee con empleado inactivo y membresía activa sigue leyendo su empresa');
select is(tap_h.n('select 1 from public.weekly_schedules'), 0, 'employee con empleado inactivo no ve horarios');
select is(tap_h.n('select 1 from public.absences'), 0, 'employee con empleado inactivo no ve ausencias');
select tap_h.act('postgres');

-- REQ-030: la baja corta el acceso en la siguiente consulta
select tap_h.act('ownerA');
select is(tap_h.w(format($$update public.memberships set active = false where company_id = %L and user_id = %L$$, tap_h.u('cA'), tap_h.u('empA'))), 1, 'owner A da de baja a employee A');
select tap_h.act('empA');
select is(tap_h.snap(), '0,0,0,0,0,0,0,0,0', 'REQ-030: employee A pierde todo el acceso en la siguiente consulta');

select * from finish();
rollback;
