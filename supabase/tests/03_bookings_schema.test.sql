-- T-03 etapa 1: tabla de reservas, restricción anti solape y claves compuestas (REQ-012, REQ-024). Se ejecuta como postgres.
begin;
select plan(28);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function pg_temp.t(h int, m int default 0) returns timestamptz language sql immutable as $$
  select timestamptz '2027-03-01 00:00:00+00' + make_interval(hours => h, mins => m)
$$;

insert into public.companies (id, slug, name) values
  (pg_temp.u('cA'), 'salon-a', 'Salon A'),
  (pg_temp.u('cB'), 'salon-b', 'Salon B');
insert into public.employees (id, company_id, display_name) values
  (pg_temp.u('eA1'), pg_temp.u('cA'), 'Ana'),
  (pg_temp.u('eA2'), pg_temp.u('cA'), 'Ana 2'),
  (pg_temp.u('eB1'), pg_temp.u('cB'), 'Bea');
insert into public.services (id, company_id, name, duration_min) values
  (pg_temp.u('sA'), pg_temp.u('cA'), 'Corte', 30),
  (pg_temp.u('sB'), pg_temp.u('cB'), 'Corte', 30);
insert into public.customers (id, company_id, name, email) values
  (pg_temp.u('cuA'), pg_temp.u('cA'), 'Cliente A', 'a@test.local'),
  (pg_temp.u('cuB'), pg_temp.u('cB'), 'Cliente B', 'b@test.local');

create function pg_temp.book(emp text, h1 int, m1 int, h2 int, m2 int, st text default 'confirmed') returns text language sql as $$
  select format($f$insert into public.bookings (company_id, customer_id, employee_id, service_id, period, status, cancelled_at)
    values (%L, %L, %L, %L, tstzrange(%L, %L), %L, %s)$f$,
    pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u(emp), pg_temp.u('sA'), pg_temp.t(h1, m1), pg_temp.t(h2, m2), st,
    case when st = 'cancelled' then 'now()' else 'null' end)
$$;

-- REQ-012: sin solapes por empleado
select lives_ok(pg_temp.book('eA1', 10, 0, 10, 30), 'primera reserva 10:00-10:30');
select throws_ok(pg_temp.book('eA1', 10, 0, 10, 30), '23P01', null, 'misma reserva idéntica se rechaza');
select throws_ok(pg_temp.book('eA1', 10, 15, 10, 45), '23P01', null, 'reserva solapada se rechaza');
select throws_ok(pg_temp.book('eA1', 9, 45, 10, 15), '23P01', null, 'reserva solapada por delante se rechaza');
select throws_ok(pg_temp.book('eA1', 9, 0, 11, 0), '23P01', null, 'reserva que contiene a otra se rechaza');
select lives_ok(pg_temp.book('eA1', 10, 30, 11, 0), 'reserva contigua [inicio, fin) se admite');
select lives_ok(pg_temp.book('eA1', 9, 30, 10, 0), 'reserva contigua por delante se admite');
select lives_ok(pg_temp.book('eA2', 10, 0, 10, 30), 'mismo hueco con otro empleado se admite');
select lives_ok(pg_temp.book('eA1', 10, 0, 10, 30, 'cancelled'), 'una reserva cancelada no bloquea el hueco');

-- un hueco cancelado o modificado vuelve a estar libre
select lives_ok(format($$update public.bookings set status = 'cancelled', cancelled_at = now() where employee_id = %L and period = tstzrange(%L, %L)$$, pg_temp.u('eA1'), pg_temp.t(10, 0), pg_temp.t(10, 30)), 'cancelar la reserva de 10:00');
select lives_ok(pg_temp.book('eA1', 10, 0, 10, 30), 'el hueco cancelado se puede volver a reservar');
select lives_ok(format($$update public.bookings set status = 'rescheduled' where employee_id = %L and period = tstzrange(%L, %L) and status = 'confirmed'$$, pg_temp.u('eA1'), pg_temp.t(10, 0), pg_temp.t(10, 30)), 'marcar como modificada la reserva de 10:00');
select lives_ok(pg_temp.book('eA1', 10, 0, 10, 30), 'el hueco de una reserva modificada queda libre');

-- validez de los datos
select throws_ok(pg_temp.book('eA1', 12, 0, 12, 30, 'pendiente'), '23514', null, 'estado inválido se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, 'empty')$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sA')), '23514', null, 'periodo vacío se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(%L, null))$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sA'), pg_temp.t(12)), '23514', null, 'periodo sin fin se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(%L, %L, '(]'))$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sA'), pg_temp.t(13), pg_temp.t(13, 30)), '23514', null, 'periodo con límites no [) se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period, status) values (%L, %L, %L, %L, tstzrange(%L, %L), 'cancelled')$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sA'), pg_temp.t(14), pg_temp.t(14, 30)), '23514', null, 'cancelada sin fecha de cancelación se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period, cancelled_at) values (%L, %L, %L, %L, tstzrange(%L, %L), now())$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sA'), pg_temp.t(15), pg_temp.t(15, 30)), '23514', null, 'confirmada con fecha de cancelación se rechaza');

-- claves compuestas: nunca se mezclan empresas
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(%L, %L))$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eB1'), pg_temp.u('sA'), pg_temp.t(16), pg_temp.t(16, 30)), '23503', null, 'empleado de otra empresa se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(%L, %L))$$, pg_temp.u('cA'), pg_temp.u('cuA'), pg_temp.u('eA1'), pg_temp.u('sB'), pg_temp.t(16), pg_temp.t(16, 30)), '23503', null, 'servicio de otra empresa se rechaza');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(%L, %L))$$, pg_temp.u('cA'), pg_temp.u('cuB'), pg_temp.u('eA1'), pg_temp.u('sA'), pg_temp.t(16), pg_temp.t(16, 30)), '23503', null, 'cliente de otra empresa se rechaza');

-- cadena de modificaciones
select lives_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period, rescheduled_from_id) select company_id, customer_id, employee_id, service_id, tstzrange(%L, %L), id from public.bookings where status = 'rescheduled' limit 1$$, pg_temp.t(17), pg_temp.t(17, 30)), 'una reserva nueva apunta a la modificada');
select throws_ok(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period, rescheduled_from_id) select company_id, customer_id, employee_id, service_id, tstzrange(%L, %L), rescheduled_from_id from public.bookings where rescheduled_from_id is not null limit 1$$, pg_temp.t(18), pg_temp.t(18, 30)), '23505', null, 'una reserva solo se modifica una vez');

-- tokens de reserva
select throws_ok(format($$insert into private.booking_tokens (token_hash, booking_id, expires_at) select '\x00'::bytea, id, now() + interval '1 day' from public.bookings limit 1$$), '23514', null, 'el hash del token debe tener 32 bytes');
select lives_ok(format($$insert into private.booking_tokens (token_hash, booking_id, expires_at) select sha256('t1'::bytea), id, now() + interval '1 day' from public.bookings where status = 'confirmed' limit 1$$), 'token válido');

-- clientes sin cuenta: un único registro por email y empresa
select lives_ok(format($$insert into public.customers (company_id, name, email) values (%L, 'Otro', 'A@TEST.LOCAL')$$, pg_temp.u('cA')), 'dos fichas de invitado con el mismo email se admiten: cada reserva lleva sus propios datos (T-01)');

-- borrar la empresa borra sus reservas
select lives_ok(format($$delete from public.companies where id = %L$$, pg_temp.u('cA')), 'borrar la empresa borra sus reservas en cascada');

select * from finish();
rollback;
