-- T-03 (revisión T-02): las reservas solo cambian por las funciones. Un trigger impide cambiar los datos de una reserva
-- y solo permite confirmed -> cancelled | rescheduled; y service_role ya no escribe en bookings ni toca la secuencia de auditoría.
begin;
select plan(13);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;

insert into public.companies (id, slug, name) values (pg_temp.u('cA'), 'salon-a', 'Salon A');
insert into public.employees (id, company_id, display_name) values (pg_temp.u('e1'), pg_temp.u('cA'), 'Ana'), (pg_temp.u('e2'), pg_temp.u('cA'), 'Eva');
insert into public.services (id, company_id, name, duration_min) values (pg_temp.u('s1'), pg_temp.u('cA'), 'Corte', 30);
insert into public.customers (id, company_id, name) values (pg_temp.u('c1'), pg_temp.u('cA'), 'Cliente');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (pg_temp.u('b1'), pg_temp.u('cA'), pg_temp.u('c1'), pg_temp.u('e1'), pg_temp.u('s1'), tstzrange('2027-03-01 10:00+00', '2027-03-01 10:30+00')),
  (pg_temp.u('b2'), pg_temp.u('cA'), pg_temp.u('c1'), pg_temp.u('e1'), pg_temp.u('s1'), tstzrange('2027-03-01 11:00+00', '2027-03-01 11:30+00')),
  (pg_temp.u('b3'), pg_temp.u('cA'), pg_temp.u('c1'), pg_temp.u('e1'), pg_temp.u('s1'), tstzrange('2027-03-01 12:00+00', '2027-03-01 12:30+00'));

select throws_ok(format($$update public.bookings set period = tstzrange('2027-03-02 10:00+00', '2027-03-02 10:30+00') where id = %L$$, pg_temp.u('b1')), 'P0001', null, 'no se puede cambiar el periodo de una reserva');
select throws_ok(format($$update public.bookings set employee_id = %L where id = %L$$, pg_temp.u('e2'), pg_temp.u('b1')), 'P0001', null, 'no se puede cambiar el empleado');
select throws_ok(format($$update public.bookings set rescheduled_from_id = %L where id = %L$$, pg_temp.u('b2'), pg_temp.u('b1')), 'P0001', null, 'no se puede cambiar la reserva de origen');
select throws_ok(format($$update public.bookings set status = 'cancelled' where id = %L$$, pg_temp.u('b1')), '23514', null, 'cancelar exige la fecha de cancelación (restricción de la tabla)');
select lives_ok(format($$update public.bookings set status = 'cancelled', cancelled_at = now() where id = %L$$, pg_temp.u('b1')), 'confirmed -> cancelled se permite');
select lives_ok(format($$update public.bookings set status = 'rescheduled' where id = %L$$, pg_temp.u('b2')), 'confirmed -> rescheduled se permite');
select throws_ok(format($$update public.bookings set status = 'confirmed', cancelled_at = null where id = %L$$, pg_temp.u('b1')), 'P0001', null, 'una reserva cancelada no se reabre');
select throws_ok(format($$update public.bookings set status = 'confirmed' where id = %L$$, pg_temp.u('b2')), 'P0001', null, 'una reserva modificada no se reabre');
select lives_ok(format($$update public.bookings set status = status where id = %L$$, pg_temp.u('b3')), 'una actualización que no cambia nada se permite');

-- service_role no escribe directamente (constitución 2 y plan 3)
select is((select count(*)::int from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p where has_table_privilege('service_role', 'public.bookings', p)), 0, 'service_role no tiene INSERT, UPDATE, DELETE ni TRUNCATE sobre bookings');
select is(has_table_privilege('service_role', 'public.bookings', 'SELECT'), true, 'service_role sigue pudiendo leer bookings');
select is((select count(*)::int from unnest(array['USAGE', 'UPDATE']) p where has_sequence_privilege('service_role', 'public.audit_log_id_seq', p)), 0, 'service_role no toca la secuencia de la auditoría');
select is((select count(*)::int from unnest(array['USAGE', 'UPDATE']) p where has_sequence_privilege('authenticated', 'public.audit_log_id_seq', p)), 0, 'authenticated tampoco');

select * from finish();
rollback;
