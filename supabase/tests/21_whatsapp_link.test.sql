-- T-11 (SPEC-002 nivel A): número de WhatsApp del salón para el botón «Reservar por WhatsApp».
--  · companies.whatsapp_phone: nulo (botón oculto) o un número internacional +<6 a 15 cifras>
--  · lo cambia solo el owner de su empresa (RLS y permiso de columna); el employee y otra empresa no
--  · el perfil público lo devuelve; no hay ningún otro dato nuevo expuesto
begin;
select plan(10);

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

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwnerA'), 'oa@test.local', now()), (tap_h.u('uEmpA'), 'ea@test.local', now()), (tap_h.u('uOwnerB'), 'ob@test.local', now());
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner'), (tap_h.u('cA'), tap_h.u('uEmpA'), 'employee'), (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner');

select has_column('public', 'companies', 'whatsapp_phone', 'companies tiene whatsapp_phone');
select is((select whatsapp_phone from public.companies where id = tap_h.u('cA')), null, 'por defecto no hay número: el botón está oculto');
select throws_ok($$update public.companies set whatsapp_phone = '0791234567' where id = tap_h.u('cA')$$, '23514', null, 'se guarda solo en formato internacional (+41...)');
select throws_ok($$update public.companies set whatsapp_phone = '+41 79 123 45 67' where id = tap_h.u('cA')$$, '23514', null, '...sin espacios');
select throws_ok($$update public.companies set whatsapp_phone = '+41791' where id = tap_h.u('cA')$$, '23514', null, '...con entre 6 y 15 cifras');

select tap_h.act('uOwnerA');
update public.companies set whatsapp_phone = '+41791234567' where id = tap_h.u('cA');
select tap_h.act('uEmpA');
update public.companies set whatsapp_phone = '+41790000000' where id = tap_h.u('cA');
select tap_h.act('uOwnerB');
update public.companies set whatsapp_phone = '+41790000001' where id = tap_h.u('cA');
select tap_h.act('postgres');
select is((select whatsapp_phone from public.companies where id = tap_h.u('cA')), '+41791234567', 'el owner lo guarda; ni el employee ni el owner de otra empresa lo cambian');

select tap_h.act('uOwnerA');
update public.companies set whatsapp_phone = null where id = tap_h.u('cA');
select tap_h.act('postgres');
select is((select whatsapp_phone from public.companies where id = tap_h.u('cA')), null, 'el owner lo quita y el botón desaparece');
update public.companies set whatsapp_phone = '+41791234567' where id = tap_h.u('cA');

select is(public.get_public_profile('salon-a')->'company'->>'whatsapp_phone', '+41791234567', 'el perfil público lo devuelve');
select is(public.get_public_profile('salon-b')->'company'->>'whatsapp_phone', null, '...y es nulo en una empresa sin número');
select is((select array_agg(k order by k) from jsonb_object_keys(public.get_public_profile('salon-a')->'company') k), array['address', 'name', 'phone', 'whatsapp_phone']::text[], 'el perfil público no expone ningún otro dato de la empresa');

select * from finish();
rollback;
