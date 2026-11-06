-- T-02: restricciones del esquema base (REQ-001, 002, 006, 007, 008, 030). Se ejecuta como postgres.
begin;
select plan(33);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;

insert into auth.users (id, email)
select pg_temp.u(n), n || '@test.local' from unnest(array['o1', 'o2', 'e1']) n;
insert into public.companies (id, slug, name) values
  (pg_temp.u('cA'), 'salon-a', 'Salon A'),
  (pg_temp.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (pg_temp.u('cA'), pg_temp.u('o1'), 'owner'),
  (pg_temp.u('cA'), pg_temp.u('e1'), 'employee');
insert into public.employees (id, company_id, display_name) values
  (pg_temp.u('eA'), pg_temp.u('cA'), 'Ana'),
  (pg_temp.u('eB'), pg_temp.u('cB'), 'Bea');
insert into public.services (id, company_id, name, duration_min) values
  (pg_temp.u('sA'), pg_temp.u('cA'), 'Corte', 30),
  (pg_temp.u('sB'), pg_temp.u('cB'), 'Corte', 30);

insert into public.companies (id, slug, name) values (pg_temp.u('cC'), 'cascade-co', 'Cascada');
insert into public.memberships (company_id, user_id, role) values (pg_temp.u('cC'), pg_temp.u('o2'), 'owner');

-- companies
select throws_ok($$insert into public.companies (slug, name) values ('Salon A', 'x')$$, '23514', null, 'slug con mayúsculas se rechaza');
select throws_ok($$insert into public.companies (slug, name) values ('ab', 'x')$$, '23514', null, 'slug demasiado corto se rechaza');
select throws_ok($$insert into public.companies (slug, name) values ('salon-a', 'x')$$, '23505', null, 'slug duplicado se rechaza');
select throws_ok($$insert into public.companies (slug, name, booking_horizon_days) values ('h-6', 'x', 6)$$, '23514', null, 'horizonte de 6 días se rechaza');
select throws_ok($$insert into public.companies (slug, name, booking_horizon_days) values ('h-181', 'x', 181)$$, '23514', null, 'horizonte de 181 días se rechaza');
select lives_ok($$insert into public.companies (slug, name, booking_horizon_days) values ('h-180', 'x', 180)$$, 'horizonte de 180 días se admite');
select is((select booking_horizon_days from public.companies where slug = 'salon-a'), 60, 'D-4: el horizonte por defecto es de 60 días');
select throws_ok($$insert into public.companies (slug, name, timezone) values ('tz-x', 'x', 'UTC')$$, '23514', null, 'solo Europe/Zurich en la v1');

-- services (REQ-006)
select throws_ok(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 0)$$, pg_temp.u('cA')), '23514', null, 'duración 0 se rechaza');
select throws_ok(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 10)$$, pg_temp.u('cA')), '23514', null, 'duración no múltiplo de 15 se rechaza');
select throws_ok(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 495)$$, pg_temp.u('cA')), '23514', null, 'duración superior a 8 h se rechaza');
select lives_ok(format($$insert into public.services (company_id, name, duration_min) values (%L, 'x', 480)$$, pg_temp.u('cA')), 'duración de 8 h se admite');
select throws_ok(format($$insert into public.services (company_id, name, duration_min, price_chf) values (%L, 'y', 30, -1)$$, pg_temp.u('cA')), '23514', null, 'precio negativo se rechaza');

-- claves foráneas compuestas: nunca se mezclan empresas
select throws_ok(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, pg_temp.u('cA'), pg_temp.u('eA'), pg_temp.u('sB')), '23503', null, 'servicio de otra empresa no se asigna');
select throws_ok(format($$insert into public.employee_services (company_id, employee_id, service_id) values (%L, %L, %L)$$, pg_temp.u('cB'), pg_temp.u('eA'), pg_temp.u('sB')), '23503', null, 'empleado de otra empresa no se asigna');
select throws_ok(format($$insert into public.employees (company_id, user_id, display_name) values (%L, %L, 'x')$$, pg_temp.u('cB'), pg_temp.u('e1')), '23503', null, 'un empleado solo se vincula a un usuario miembro de su empresa');

-- horarios (REQ-008)
select lives_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 1, 540, 720)$$, pg_temp.u('cA'), pg_temp.u('eA')), 'tramo de 9:00 a 12:00');
select throws_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 1, 700, 800)$$, pg_temp.u('cA'), pg_temp.u('eA')), '23P01', null, 'tramo solapado se rechaza');
select lives_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 1, 720, 780)$$, pg_temp.u('cA'), pg_temp.u('eA')), 'tramo contiguo se admite');
select lives_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 2, 540, 720)$$, pg_temp.u('cA'), pg_temp.u('eA')), 'mismo tramo en otro día se admite');
select throws_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 3, 600, 1500)$$, pg_temp.u('cA'), pg_temp.u('eA')), '23514', null, 'tramo que pasa de medianoche se rechaza');
select throws_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 8, 600, 700)$$, pg_temp.u('cA'), pg_temp.u('eA')), '23514', null, 'día de la semana 8 se rechaza');
select throws_ok(format($$insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min) values (%L, %L, 1, 540, 720)$$, pg_temp.u('cA'), pg_temp.u('eB')), '23503', null, 'horario con empleado de otra empresa se rechaza');
select throws_ok(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, 'empty')$$, pg_temp.u('cA'), pg_temp.u('eA')), '23514', null, 'ausencia vacía se rechaza');
select throws_ok(format($$insert into public.absences (company_id, employee_id, period) values (%L, %L, tstzrange('2027-01-04', null))$$, pg_temp.u('cA'), pg_temp.u('eA')), '23514', null, 'ausencia sin fin se rechaza');

-- invitaciones (REQ-001, REQ-002)
select throws_ok(format($$insert into public.staff_invitations (company_id, email, token_hash, expires_at) values (%L, 'x@test.local', '\x00'::bytea, now() + interval '7 days')$$, pg_temp.u('cA')), '23514', null, 'el hash del token debe tener 32 bytes');
select throws_ok($$insert into private.company_invitations (token_hash, expires_at) values ('\x00'::bytea, now() + interval '7 days')$$, '23514', null, 'invitación de empresa: hash de 32 bytes');

-- último owner (REQ-030)
select throws_ok(format($$delete from public.memberships where company_id = %L and user_id = %L$$, pg_temp.u('cA'), pg_temp.u('o1')), 'P0001', null, 'no se puede borrar al único owner');
select throws_ok(format($$update public.memberships set active = false where company_id = %L and user_id = %L$$, pg_temp.u('cA'), pg_temp.u('o1')), 'P0001', null, 'no se puede desactivar al único owner');
select throws_ok(format($$update public.memberships set role = 'employee' where company_id = %L and user_id = %L$$, pg_temp.u('cA'), pg_temp.u('o1')), 'P0001', null, 'no se puede degradar al único owner');

-- revisión S-05 y S-06
select lives_ok(format($$delete from public.companies where id = %L$$, pg_temp.u('cC')), 'borrar una empresa con su único owner funciona (cascada)');
select throws_ok(format($$update public.memberships set company_id = %L where company_id = %L and user_id = %L$$, pg_temp.u('cB'), pg_temp.u('cA'), pg_temp.u('e1')), 'P0001', null, 'una membresía no cambia de empresa');
select throws_ok(format($$update public.memberships set user_id = %L where company_id = %L and user_id = %L$$, pg_temp.u('o2'), pg_temp.u('cA'), pg_temp.u('e1')), 'P0001', null, 'una membresía no cambia de usuario');

select * from finish();
rollback;
