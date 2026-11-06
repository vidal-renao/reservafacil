-- T-03: RLS de reservas, auditoría y clientes con reservas (REQ-024, REQ-025, matriz 4.1).
-- tap_h.n cuenta filas visibles (-1 permiso denegado); tap_h.w devuelve filas afectadas (-1 permiso o RLS, 0 filtrado).
begin;
select plan(16);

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
create function tap_h.w(q text) returns int language plpgsql as $$
declare c int;
begin
  execute q;
  get diagnostics c = row_count;
  return c;
exception when sqlstate '42501' then return -1; when others then return -2;
end $$;
create function tap_h.snap() returns text language sql as $$
  select concat_ws(',', tap_h.n('select 1 from public.bookings'), tap_h.n('select 1 from public.audit_log'), tap_h.n('select 1 from public.customers'))
$$;

insert into auth.users (id, email)
select tap_h.u(n), n || '@test.local' from unnest(array['ownerA', 'empA1', 'empA2', 'cust', 'ownerB']) n;
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('ownerA'), 'owner'), (tap_h.u('cA'), tap_h.u('empA1'), 'employee'),
  (tap_h.u('cA'), tap_h.u('empA2'), 'employee'), (tap_h.u('cB'), tap_h.u('ownerB'), 'owner');
insert into public.employees (id, company_id, user_id, display_name) values
  (tap_h.u('eA1'), tap_h.u('cA'), tap_h.u('empA1'), 'A1'), (tap_h.u('eA2'), tap_h.u('cA'), tap_h.u('empA2'), 'A2'),
  (tap_h.u('eB1'), tap_h.u('cB'), tap_h.u('ownerB'), 'B1');
insert into public.services (id, company_id, name, duration_min) values
  (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte', 30);
insert into public.customers (id, company_id, user_id, name, email) values
  (tap_h.u('cuA1'), tap_h.u('cA'), tap_h.u('cust'), 'Con cuenta', 'c@test.local'),
  (tap_h.u('cuA2'), tap_h.u('cA'), null, 'Invitado', 'g@test.local'),
  (tap_h.u('cuB'), tap_h.u('cB'), null, 'Cliente B', 'b@test.local');
insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period) values
  (tap_h.u('bA1'), tap_h.u('cA'), tap_h.u('cuA1'), tap_h.u('eA1'), tap_h.u('sA'), tstzrange(now() + interval '2 days', now() + interval '2 days 30 minutes')),
  (tap_h.u('bA2'), tap_h.u('cA'), tap_h.u('cuA2'), tap_h.u('eA2'), tap_h.u('sA'), tstzrange(now() + interval '2 days', now() + interval '2 days 30 minutes')),
  (tap_h.u('bB'), tap_h.u('cB'), tap_h.u('cuB'), tap_h.u('eB1'), tap_h.u('sB'), tstzrange(now() + interval '2 days', now() + interval '2 days 30 minutes'));
insert into private.booking_tokens (token_hash, booking_id, expires_at) values (sha256('t'::bytea), tap_h.u('bA1'), now() + interval '3 days');
select private.audit_write(tap_h.u('cA'), null, 'test.a', 'test', null);
select private.audit_write(tap_h.u('cB'), null, 'test.b', 'test', null);
grant execute on all functions in schema tap_h to anon, authenticated;

-- Lecturas: reservas, auditoría, clientes
select tap_h.act('ownerA');
select is(tap_h.snap(), '2,1,2', 'owner A ve las reservas, la auditoría y los clientes de su empresa');
select is(tap_h.n('select 1 from private.booking_tokens'), -1, 'owner A no accede a los tokens');
select tap_h.act('empA1');
select is(tap_h.snap(), '1,0,1', 'employee A1 ve sus reservas y los clientes de sus citas; ninguna auditoría');
select tap_h.act('empA2');
select is(tap_h.snap(), '1,0,1', 'employee A2 ve sus reservas y los clientes de sus citas');
select tap_h.act('cust');
select is(tap_h.snap(), '1,0,1', 'el cliente con cuenta ve solo su reserva y su ficha');
select tap_h.act('ownerB');
select is(tap_h.snap(), '1,1,1', 'owner B ve solo lo suyo');
select tap_h.act('anon');
select is(tap_h.snap(), '-1,-1,-1', 'anónimo no ve nada');

-- Escrituras directas: nadie escribe en reservas ni en auditoría
select tap_h.act('ownerA');
select is(tap_h.w(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(now() + interval '5 days', now() + interval '5 days 30 minutes'))$$, tap_h.u('cA'), tap_h.u('cuA1'), tap_h.u('eA1'), tap_h.u('sA'))), -1, 'owner A no inserta reservas directamente');
select is(tap_h.w(format($$update public.bookings set status = 'cancelled', cancelled_at = now() where id = %L$$, tap_h.u('bA1'))), -1, 'owner A no actualiza reservas directamente');
select is(tap_h.w(format($$delete from public.bookings where id = %L$$, tap_h.u('bA1'))), -1, 'owner A no borra reservas directamente');
select is(tap_h.w($$insert into public.audit_log (company_id, action, entity) values ('00000000-0000-0000-0000-000000000000', 'x', 'y')$$), -1, 'owner A no escribe en la auditoría');
select is(tap_h.w($$update public.audit_log set action = 'x'$$), -1, 'owner A no modifica la auditoría');
select tap_h.act('empA1');
select is(tap_h.w(format($$update public.bookings set status = 'cancelled', cancelled_at = now() where id = %L$$, tap_h.u('bA1'))), -1, 'employee no cancela con UPDATE directo');
select tap_h.act('cust');
select is(tap_h.w(format($$delete from public.bookings where id = %L$$, tap_h.u('bA1'))), -1, 'el cliente no borra su reserva directamente');
select tap_h.act('anon');
select is(tap_h.w(format($$insert into public.bookings (company_id, customer_id, employee_id, service_id, period) values (%L, %L, %L, %L, tstzrange(now() + interval '5 days', now() + interval '5 days 30 minutes'))$$, tap_h.u('cA'), tap_h.u('cuA1'), tap_h.u('eA1'), tap_h.u('sA'))), -1, 'anónimo no inserta reservas');

-- La baja de un empleado le quita las reservas y los clientes (REQ-030)
select tap_h.act('postgres');
update public.memberships set active = false where company_id = tap_h.u('cA') and user_id = tap_h.u('empA1');
select tap_h.act('empA1');
select is(tap_h.snap(), '0,0,0', 'tras la baja, el empleado no ve reservas, auditoría ni clientes');

select * from finish();
rollback;
