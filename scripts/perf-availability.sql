-- Medida de rendimiento de la disponibilidad (riesgo R-6). Se ejecuta contra la base LOCAL y se deshace con ROLLBACK:
--   docker exec -i supabase_db_reservafacil psql -U postgres -At < scripts/perf-availability.sql
-- Escenario: 5 empleados, dos tramos al día los 7 días (09:00-12:30 y 14:00-19:00), servicio de 30 minutos y reservas
-- confirmadas que ocupan unos 40 % de los huecos durante 60 días.
\timing on
begin;
insert into public.companies (id, slug, name) values ('00000000-0000-4000-8000-0000000000a1', 'perf-salon', 'Perf');
insert into public.services (id, company_id, name, duration_min) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 'Corte', 30);
insert into public.employees (id, company_id, display_name, sort_order)
select md5('perf-e' || n)::uuid, '00000000-0000-4000-8000-0000000000a1', 'E' || n, n from generate_series(1, 5) n;
insert into public.employee_services (company_id, employee_id, service_id)
select '00000000-0000-4000-8000-0000000000a1', md5('perf-e' || n)::uuid, '00000000-0000-4000-8000-0000000000b1' from generate_series(1, 5) n;
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select '00000000-0000-4000-8000-0000000000a1', md5('perf-e' || n)::uuid, d, a, b
from generate_series(1, 5) n, generate_series(1, 7) d, (values (540, 750), (840, 1140)) t (a, b);
insert into public.customers (id, company_id, name) values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1', 'Cliente');
-- reservas: cada media hora de cada empleado y día con probabilidad 0,4 (sin solapes porque se generan en pasos de 30 min)
insert into public.bookings (company_id, customer_id, employee_id, service_id, period)
select '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000c1', md5('perf-e' || n)::uuid,
       '00000000-0000-4000-8000-0000000000b1', tstzrange(t, t + interval '30 minutes')
from generate_series(1, 5) n,
     generate_series(1, 60) d,
     generate_series(0, 7) h,
     lateral (select ((((now() at time zone 'Europe/Zurich')::date + d)::timestamp + interval '9 hours' + h * interval '30 minutes') at time zone 'Europe/Zurich') t) x
where random() < 0.4;
select count(*) || ' reservas de prueba' from public.bookings where company_id = '00000000-0000-4000-8000-0000000000a1';
analyze public.bookings;

select 'available_days, 62 dias, cualquier empleado: ' || count(*) || ' dias' from public.available_days('perf-salon', '00000000-0000-4000-8000-0000000000b1', null, (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 61);
select 'available_days, 62 dias, un empleado: ' || count(*) || ' dias' from public.available_days('perf-salon', '00000000-0000-4000-8000-0000000000b1', md5('perf-e1')::uuid, (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 61);
select 'available_slots, un dia, cualquier empleado: ' || count(*) || ' huecos' from public.available_slots('perf-salon', '00000000-0000-4000-8000-0000000000b1', null, (now() at time zone 'Europe/Zurich')::date + 10);
rollback;
