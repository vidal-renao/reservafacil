-- T-10: correcciones de la revisión de seguridad independiente.
--  · R-01: una cancelación hecha por el propio cliente no envía SMS (bucle reservar-cancelar contra el teléfono de un tercero, exento del tope);
--    la del salón sí.
--  · R-13: service_role no escribe directamente en ninguna tabla de public (ADR-0004, decisión 3).
--  · Catálogo: lista cerrada de funciones ejecutables por anon y authenticated; toda SECURITY DEFINER con search_path vacío.
begin;
select plan(9);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.act(who text) returns void language plpgsql as $$
begin
  execute 'reset role';
  if who <> 'postgres' then
    perform set_config('request.jwt.claims', json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values (tap_h.u('uOwner'), 'owner@test.local', now());
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A');
insert into public.memberships (company_id, user_id, role) values (tap_h.u('cA'), tap_h.u('uOwner'), 'owner');
insert into public.employees (id, company_id, display_name) values (tap_h.u('eA'), tap_h.u('cA'), 'Ana');
insert into public.services (id, company_id, name, duration_min) values (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30);
-- Tres fichas con el teléfono de la víctima y consentimiento, como las crearía quien reserva a su nombre.
insert into public.customers (id, company_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source)
select tap_h.u('g' || n), tap_h.u('cA'), 'Gast ' || n, 'g' || n || '@test.local', '+41791112222', true, now(), 'customer' from generate_series(1, 3) n;
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, source)
select tap_h.u('b' || n), tap_h.u('cA'), tap_h.u('g' || n), tap_h.u('eA'), tap_h.u('sA'),
       tstzrange(now() + interval '10 days' + make_interval(hours => n), now() + interval '10 days' + make_interval(hours => n) + interval '30 minutes'), 'public'
from generate_series(1, 3) n;
insert into private.booking_tokens (token_hash, booking_id, expires_at)
select sha256(convert_to('tok' || n, 'UTF8')), tap_h.u('b' || n), now() + interval '11 days' from generate_series(1, 2) n;

-- R-01 ---------------------------------------------------------------------------------------------------------------------------
select is(public.cancel_as_customer('tok1', null, null)->>'ok', 'true', 'el cliente cancela con su enlace');
select is(public.cancel_as_customer('tok2', null, null)->>'ok', 'true', '...una segunda reserva con el mismo teléfono');
select is((select count(*)::int from public.notification_outbox where booking_id in (tap_h.u('b1'), tap_h.u('b2')) and kind = 'cancellation' and channel = 'sms'), 0, 'R-01: si cancela el propio cliente no se encola ningún SMS de cancelación');
select is((select count(*)::int from public.notification_outbox where booking_id in (tap_h.u('b1'), tap_h.u('b2')) and kind = 'cancellation' and channel = 'email'), 2, '...el email de cancelación se mantiene (REQ-020)');
select tap_h.act('uOwner');
create temp table r as select public.cancel_as_staff(tap_h.u('b3')) as v;
select tap_h.act('postgres');
select is((select v->>'ok' from r), 'true', 'el salón cancela');
select is((select count(*)::int from public.notification_outbox where booking_id = tap_h.u('b3') and kind = 'cancellation' and channel = 'sms'), 1, 'R-01: si cancela el salón el cliente sí recibe el SMS');

-- R-13 y catálogo ---------------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(distinct table_name, ',' order by table_name), '') from information_schema.role_table_grants
   where grantee = 'service_role' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  '', 'R-13: service_role no tiene INSERT, UPDATE, DELETE ni TRUNCATE en ninguna tabla de public');

create temp view own_functions as
select p.oid, p.proname, p.prosecdef, p.proconfig, n.nspname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');

select is(
  (select string_agg(proname, ',' order by proname) from own_functions where nspname = 'public' and has_function_privilege('anon', oid, 'EXECUTE')),
  'available_days,available_slots', 'anon solo ejecuta las dos funciones de huecos (lista cerrada)');
select is(
  (select count(*)::int from own_functions where prosecdef and not coalesce(proconfig @> array['search_path=""'], false)),
  0, 'toda función SECURITY DEFINER de public y private fija search_path vacío');

select * from finish();
rollback;
