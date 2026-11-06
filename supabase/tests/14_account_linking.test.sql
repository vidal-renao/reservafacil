-- T-05: cuenta de cliente (REQ-004) y reserva con enlace (REQ-005). Cada reserva de invitado lleva su propia ficha
-- (decisión de T-03), así que la cuenta se vincula al LEER, por email verificado: una cuenta con el email verificado ve las
-- fichas de invitado con ese email y puede cancelar esas reservas; una cuenta sin verificar no ve nada.
begin;
select plan(34);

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
    perform set_config('request.jwt.claims', json_build_object('sub', md5(who)::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;
create function tap_h.n(q text) returns int language plpgsql as $$
declare c int;
begin
  execute 'select count(*) from (' || q || ') s' into c;
  return c;
exception when sqlstate '42501' then return -1; when others then return -2;
end $$;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uC'), 'Cli@Test.local', now()),
  (tap_h.u('uUnver'), 'cli2@test.local', null),
  (tap_h.u('uOther'), 'otro2@test.local', now()),
  (tap_h.u('uSinFilas'), 'sinfilas@test.local', now()),
  (tap_h.u('uOwnerA'), 'owner-a@test.local', now());
insert into public.companies (id, slug, name, phone) values (tap_h.u('cA'), 'salon-a', 'Salon A', '+41 44 000 00 00'), (tap_h.u('cB'), 'salon-b', 'Salon B', null);
insert into public.memberships (company_id, user_id, role) values (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner');
insert into public.employees (id, company_id, display_name) values (tap_h.u('eA'), tap_h.u('cA'), 'Ana'), (tap_h.u('eB'), tap_h.u('cB'), 'Bea');
insert into public.services (id, company_id, name, duration_min) values (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);
insert into public.customers (id, company_id, user_id, name, email, phone) values
  (tap_h.u('cuG'), tap_h.u('cA'), null, 'Invitado 1', 'cli@test.local', '+41791111111'),
  (tap_h.u('cuG2'), tap_h.u('cB'), null, 'Invitado 2', 'CLI@TEST.LOCAL', '+41792222222'),
  (tap_h.u('cuOther'), tap_h.u('cA'), null, 'Otro invitado', 'otro@test.local', null),
  (tap_h.u('cuOwned'), tap_h.u('cA'), tap_h.u('uOther'), 'Con cuenta ajena', 'cli@test.local', null),
  (tap_h.u('cuUn'), tap_h.u('cA'), null, 'Sin verificar', 'cli2@test.local', null);
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('bG'), tap_h.u('cA'), tap_h.u('cuG'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '3 days', now() + interval '3 days 30 minutes')),
  (tap_h.u('bG2'), tap_h.u('cB'), tap_h.u('cuG2'), tap_h.u('eB'), tap_h.u('sB'), tstzrange(now() + interval '3 days', now() + interval '3 days 30 minutes')),
  (tap_h.u('bOther'), tap_h.u('cA'), tap_h.u('cuOther'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '4 days', now() + interval '4 days 30 minutes')),
  (tap_h.u('bOwned'), tap_h.u('cA'), tap_h.u('cuOwned'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '5 days', now() + interval '5 days 30 minutes')),
  (tap_h.u('bUn'), tap_h.u('cA'), tap_h.u('cuUn'), tap_h.u('eA'), tap_h.u('sA'), tstzrange(now() + interval '6 days', now() + interval '6 days 30 minutes'));
create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Lectura por email verificado ----------------------------------------------------------------------------------------
select tap_h.act('uC');
select is(tap_h.n('select 1 from public.bookings'), 2, 'una cuenta con email verificado ve las reservas de invitado con ese email en cualquier empresa (sin distinguir mayúsculas)');
select is(tap_h.n('select 1 from public.customers'), 2, 'y sus fichas de invitado');
select is(tap_h.n('select 1 from public.bookings where id = ''' || tap_h.u('bOwned')::text || ''''), 0, 'pero no las de una ficha que ya pertenece a otra cuenta, aunque tenga el mismo email');
select tap_h.act('uUnver');
select is(tap_h.n('select 1 from public.bookings') + tap_h.n('select 1 from public.customers'), 0, 'una cuenta con el email SIN verificar no ve nada (REQ-004)');
select tap_h.act('uOther');
select is(tap_h.n('select 1 from public.bookings'), 1, 'una cuenta con fichas propias ve solo las suyas');
select tap_h.act('uSinFilas');
select is(tap_h.n('select 1 from public.bookings') + tap_h.n('select 1 from public.customers'), 0, 'una cuenta sin coincidencias no ve nada');
select tap_h.act('postgres');

-- A-07: «mis reservas» son las del propio usuario, no las de todo el salón
select tap_h.act('uOwnerA');
select is(tap_h.n('select 1 from public.bookings'), 4, 'el owner de A ve las 4 reservas de su salón con la política general');
select is(tap_h.n('select 1 from public.my_bookings()'), 0, 'pero «mis reservas» (my_bookings) no incluye las de los clientes del salón');
select tap_h.act('uC');
select is(tap_h.n('select 1 from public.my_bookings()'), 2, 'una cuenta ve en my_bookings sus reservas vinculadas por email verificado');
select tap_h.act('uUnver');
select is(tap_h.n('select 1 from public.my_bookings()'), 0, 'y una cuenta sin verificar no ve ninguna');
select tap_h.act('postgres');
select is(has_function_privilege('anon', 'public.my_bookings()', 'EXECUTE') or has_function_privilege('service_role', 'public.my_bookings()', 'EXECUTE'), false, 'my_bookings no la ejecutan anon ni service_role');

-- Cancelar con la cuenta (usuario + id de reserva)
insert into r values ('c1', public.cancel_as_customer(null, tap_h.u('uC'), tap_h.u('bG')));
insert into r values ('c2', public.cancel_as_customer(null, tap_h.u('uC'), tap_h.u('bOther')));
insert into r values ('c3', public.cancel_as_customer(null, tap_h.u('uUnver'), tap_h.u('bUn')));
insert into r values ('c4', public.cancel_as_customer(null, tap_h.u('uOther'), tap_h.u('bG2')));
insert into r values ('c5', public.cancel_as_customer(null, tap_h.u('uC'), tap_h.u('bOwned')));
select is((select v->>'ok' from r where k = 'c1'), 'true', 'la cuenta con email verificado cancela su reserva de invitado');
select is((select status from public.bookings where id = tap_h.u('bG')), 'cancelled', 'y queda cancelada');
select is((select v->>'code' from r where k = 'c2'), 'not_found', 'no cancela la reserva de otro email');
select is((select v->>'code' from r where k = 'c3'), 'not_found', 'una cuenta sin verificar no cancela ni con su propio email');
select is((select v->>'code' from r where k = 'c4'), 'not_found', 'una cuenta no cancela la reserva de otro');
select is((select v->>'code' from r where k = 'c5'), 'not_found', 'ni la de una ficha que pertenece a otra cuenta');
select is((select status from public.bookings where id = tap_h.u('bUn')), 'confirmed', 'la reserva de la cuenta sin verificar sigue confirmada');

-- Reserva con enlace (REQ-005) --------------------------------------------------------------------------------------
insert into private.booking_tokens (token_hash, booking_id, expires_at) values
  (sha256(convert_to('tok-ok', 'UTF8')), tap_h.u('bG2'), now() + interval '3 days 30 minutes'),
  (sha256(convert_to('tok-exp', 'UTF8')), tap_h.u('bOther'), now() - interval '1 second');
insert into r values ('t1', public.get_booking_by_token('tok-ok'));
select is((select v->>'ok' from r where k = 't1'), 'true', 'el enlace muestra la reserva');
select is((select v#>>'{booking,service}' from r where k = 't1') || '|' || (select v#>>'{booking,employee}' from r where k = 't1') || '|' || (select v#>>'{booking,company,name}' from r where k = 't1') || '|' || (select v#>>'{booking,status}' from r where k = 't1'), 'Corte B|Bea|Salon B|confirmed', 'con servicio, empleado, empresa y estado');
select is((select v#>>'{booking,company,slug}' from r where k = 't1'), 'salon-b', 'y el slug de la empresa para volver a su perfil');
select is((select v::text !~* '(cli@|invitado|\+4179|email|phone.*4179)' from r where k = 't1'), true, 'sin datos personales del cliente');
select is(public.get_booking_by_token('tok-exp')->>'code', 'not_found', 'un enlace caducado devuelve not_found');
select is(public.get_booking_by_token('tok-manipulado')->>'code', 'not_found', 'un enlace manipulado devuelve not_found');
select is(public.get_booking_by_token(null)->>'code', 'not_found', 'sin token devuelve not_found');
select is(public.get_booking_by_token('')->>'code', 'not_found', 'con token vacío devuelve not_found');
select is((select (public.get_booking_by_token('tok-ok'))::text = (public.get_booking_by_token('tok-manipulado'))::text), false, 'el éxito se distingue del fallo solo por el contenido, nunca por un error');
update public.bookings set status = 'cancelled', cancelled_at = now() where id = tap_h.u('bG2');
select is(public.get_booking_by_token('tok-ok')#>>'{booking,status}', 'cancelled', 'una reserva cancelada sigue mostrándose con su estado hasta que acabe la cita');

-- Permisos
select is((select count(*)::int from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p where has_table_privilege('service_role', 'public.customers', p)), 0, 'service_role no escribe directamente en customers');
select is(has_table_privilege('service_role', 'public.customers', 'SELECT'), true, 'pero sí puede leerlas');
select is(has_function_privilege('service_role', 'public.get_booking_by_token(text)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.get_booking_by_token(text)', 'EXECUTE') and not has_function_privilege('anon', 'public.get_booking_by_token(text)', 'EXECUTE'), true, 'get_booking_by_token es solo de service_role');
select is((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.get_booking_by_token(text)'::regprocedure), true, 'y es SECURITY DEFINER con search_path vacío');
select is(has_function_privilege('authenticated', 'private.verified_email()', 'EXECUTE'), true, 'las políticas pueden llamar al ayudante de email verificado');
select is(has_function_privilege('anon', 'private.verified_email()', 'EXECUTE') or has_function_privilege('anon', 'private.verified_email_of(uuid)', 'EXECUTE') or has_function_privilege('authenticated', 'private.verified_email_of(uuid)', 'EXECUTE'), false, 'pero nadie más que las políticas ve el email de otro usuario');

select * from finish();
rollback;
