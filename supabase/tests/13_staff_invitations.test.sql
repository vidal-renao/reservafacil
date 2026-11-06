-- T-05: invitar empleados (REQ-002) y darlos de baja (REQ-030). Crear una invitación es cosa del owner; aceptarla exige el
-- email verificado de quien está conectado y que coincida con el de la invitación (un enlace reenviado no da acceso).
begin;
select plan(48);

create schema tap_h;
grant usage on schema tap_h to anon, authenticated;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.tok(n text) returns bytea language sql immutable as $$ select sha256(convert_to(n, 'UTF8')) $$;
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
create function tap_h.accept(p_token text, p_user text, p_name text default null) returns jsonb language sql as $$
  select public.accept_staff_invitation(p_token, tap_h.u(p_user), p_name)
$$;
grant execute on all functions in schema tap_h to anon, authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  (tap_h.u('uOwnerA'), 'owner-a@test.local', now()),
  (tap_h.u('uEmpA'), 'emp-a@test.local', now()),
  (tap_h.u('uNoRow'), 'norow@test.local', now()),
  (tap_h.u('uOwnerB'), 'owner-b@test.local', now()),
  (tap_h.u('uNew'), 'Nuevo@Test.local', now()),
  (tap_h.u('uNewUnver'), 'nuevo2@test.local', null),
  (tap_h.u('uOther'), 'otro@test.local', now()),
  (tap_h.u('uGone'), 'gone@test.local', now()),
  (tap_h.u('uNoMail'), null, now());
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role, active) values
  (tap_h.u('cA'), tap_h.u('uOwnerA'), 'owner', true), (tap_h.u('cA'), tap_h.u('uEmpA'), 'employee', true),
  (tap_h.u('cA'), tap_h.u('uNoRow'), 'employee', true), (tap_h.u('cB'), tap_h.u('uOwnerB'), 'owner', true),
  (tap_h.u('cA'), tap_h.u('uGone'), 'employee', false);
insert into public.employees (id, company_id, user_id, display_name, active) values
  (tap_h.u('eOwnerA'), tap_h.u('cA'), tap_h.u('uOwnerA'), 'Owner A', true),
  (tap_h.u('eEmpA'), tap_h.u('cA'), tap_h.u('uEmpA'), 'Emp A', true),
  (tap_h.u('eGone'), tap_h.u('cA'), tap_h.u('uGone'), 'Antiguo', false),
  (tap_h.u('eNoUser'), tap_h.u('cA'), null, 'Sin cuenta', true);
create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Crear invitaciones --------------------------------------------------------------------------------------------
select tap_h.act('uOwnerA');
insert into r values ('c1', public.create_staff_invitation(tap_h.u('cA'), 'Nuevo@Test.local'));
insert into r values ('c2', public.create_staff_invitation(tap_h.u('cA'), 'no-es-un-email'));
select tap_h.act('uEmpA');
insert into r values ('c3', public.create_staff_invitation(tap_h.u('cA'), 'otro@test.local'));
select tap_h.act('uNoRow');
insert into r values ('c4', public.create_staff_invitation(tap_h.u('cA'), 'otro@test.local'));
select tap_h.act('uOwnerB');
insert into r values ('c5', public.create_staff_invitation(tap_h.u('cA'), 'otro@test.local'));
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'c1'), 'true', 'el owner crea una invitación');
select is((select length(v->>'token') from r where k = 'c1'), 43, 'el token tiene 256 bits (43 caracteres en base64url)');
select is(
  (select count(*)::int from public.staff_invitations i
    where i.company_id = tap_h.u('cA') and i.email = 'nuevo@test.local' and i.accepted_at is null
      and i.token_hash = sha256(convert_to((select v->>'token' from r where k = 'c1'), 'UTF8'))
      and i.expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'),
  1, 'solo se guarda el hash, el email en minúsculas y caduca a los 7 días');
select is((select v->>'code' from r where k = 'c2'), 'invalid_input', 'un email inválido se rechaza');
select is((select v->>'code' from r where k = 'c3'), 'forbidden', 'un employee no invita');
select is((select v->>'code' from r where k = 'c4'), 'forbidden', 'un miembro sin ficha de empleado no invita (NULL en la autorización)');
select is((select v->>'code' from r where k = 'c5'), 'forbidden', 'el owner de otra empresa no invita');
select is((select count(*)::int from public.audit_log where action = 'staff_invitation.created' and company_id = tap_h.u('cA')), 1, 'solo la invitación válida queda auditada');
select is((select count(*)::int from public.staff_invitations where company_id = tap_h.u('cA')), 1, 'y es la única que existe');

-- A-11: máximo de invitaciones pendientes por empresa (anti spam)
insert into public.staff_invitations (company_id, email, token_hash, expires_at)
select tap_h.u('cA'), 'bulk' || g || '@test.local', tap_h.tok('bulk' || g), now() + interval '7 days' from generate_series(1, 19) g;
select tap_h.act('uOwnerA');
insert into r values ('c6', public.create_staff_invitation(tap_h.u('cA'), 'una-mas@test.local'));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'c6'), 'too_many_pending', 'A-11: con 20 invitaciones pendientes no se crean más');
delete from public.staff_invitations where email like 'bulk%@test.local';

-- Aceptar invitaciones ------------------------------------------------------------------------------------------
insert into public.staff_invitations (id, company_id, email, token_hash, expires_at) values
  (tap_h.u('iOtro'), tap_h.u('cA'), 'solo-para-otro@test.local', tap_h.tok('tok-otro'), now() + interval '7 days'),
  (tap_h.u('iUnver'), tap_h.u('cA'), 'nuevo2@test.local', tap_h.tok('tok-unver'), now() + interval '7 days'),
  (tap_h.u('iGone'), tap_h.u('cA'), 'gone@test.local', tap_h.tok('tok-gone'), now() + interval '7 days'),
  (tap_h.u('iOwner'), tap_h.u('cA'), 'owner-a@test.local', tap_h.tok('tok-owner'), now() + interval '7 days'),
  (tap_h.u('iExp'), tap_h.u('cA'), 'otro@test.local', tap_h.tok('tok-exp'), now() + interval '1 second');
update public.staff_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 second' where id = tap_h.u('iExp');
create temp table tk as select v->>'token' as t from r where k = 'c1';
grant all on tk to public;

insert into r values ('a1', public.accept_staff_invitation((select t from tk), tap_h.u('uNew'), 'Nuevo Empleado'));
select is((select v->>'ok' from r where k = 'a1'), 'true', 'el invitado acepta con su cuenta verificada (el email coincide sin distinguir mayúsculas)');
select is((select count(*)::int from public.memberships where company_id = tap_h.u('cA') and user_id = tap_h.u('uNew') and role = 'employee' and active), 1, 'queda como employee activo');
select is((select count(*)::int from public.employees where company_id = tap_h.u('cA') and user_id = tap_h.u('uNew') and display_name = 'Nuevo Empleado' and active), 1, 'se crea su ficha de empleado vinculada');
select is((select count(*)::int from public.staff_invitations where company_id = tap_h.u('cA') and accepted_at is not null and email = 'nuevo@test.local'), 1, 'la invitación queda aceptada');
select is(public.accept_staff_invitation((select t from tk), tap_h.u('uNew'), 'Otra vez')->>'code', 'invalid_invitation', 'una invitación aceptada no se reutiliza');
select is(tap_h.accept('tok-otro', 'uOther')->>'code', 'invalid_invitation', 'un enlace reenviado a otra cuenta no da acceso (el email no coincide)');
select is((select count(*)::int from public.memberships where company_id = tap_h.u('cA') and user_id = tap_h.u('uOther')), 0, 'y no crea ninguna membresía');
select is((select count(*)::int from public.staff_invitations where id = tap_h.u('iOtro') and accepted_at is null), 1, 'ni consume la invitación');
select is(tap_h.accept('tok-unver', 'uNewUnver')->>'code', 'email_not_verified', 'una cuenta sin email verificado no puede aceptar');
insert into public.staff_invitations (id, company_id, email, token_hash, expires_at) values (tap_h.u('iNull'), tap_h.u('cA'), 'victim@example.com', tap_h.tok('tok-null'), now() + interval '7 days');
select is(tap_h.accept('tok-null', 'uNoMail')->>'code', 'invalid_invitation', 'A-05: una cuenta sin email no acepta la invitación de otro (NULL)');
select is((select count(*)::int from public.memberships where user_id = tap_h.u('uNoMail')), 0, 'y no se crea ninguna membresía');
select is(tap_h.accept('tok-exp', 'uOther')->>'code', 'invalid_invitation', 'una invitación caducada se rechaza');
select is(tap_h.accept('tok-no-existe', 'uOther')->>'code', 'invalid_invitation', 'una invitación manipulada se rechaza');
select is(public.accept_staff_invitation(null, tap_h.u('uOther'), null)->>'code', 'invalid_invitation', 'sin token se rechaza');
select is(tap_h.accept('tok-gone', 'uGone')->>'ok', 'true', 'reinvitar a un empleado dado de baja lo reactiva');
select is((select count(*)::int from public.memberships m join public.employees e on e.company_id = m.company_id and e.user_id = m.user_id where m.user_id = tap_h.u('uGone') and m.active and e.active), 1, 'se reactivan la membresía y la ficha (las dos banderas)');
select is((select count(*)::int from public.employees where user_id = tap_h.u('uGone')), 1, 'sin crear una ficha duplicada');
select is(tap_h.accept('tok-owner', 'uOwnerA')->>'ok', 'true', 'invitar a un owner existente funciona');
select is((select role from public.memberships where company_id = tap_h.u('cA') and user_id = tap_h.u('uOwnerA')), 'owner', 'y no lo degrada a employee');
select is((select count(*)::int from public.audit_log where action = 'staff_invitation.accepted' and company_id = tap_h.u('cA')), 3, 'las tres aceptaciones válidas quedan auditadas');

-- Baja de un empleado (REQ-030) -----------------------------------------------------------------------------------
insert into public.customers (id, company_id, name) values (tap_h.u('cu'), tap_h.u('cA'), 'Cliente');
insert into public.services (id, company_id, name, duration_min) values (tap_h.u('s1'), tap_h.u('cA'), 'Corte', 30);
insert into public.bookings (company_id, customer_id, employee_id, service_id, period, status, cancelled_at) values
  (tap_h.u('cA'), tap_h.u('cu'), tap_h.u('eEmpA'), tap_h.u('s1'), tstzrange(now() + interval '2 days', now() + interval '2 days 30 minutes'), 'confirmed', null),
  (tap_h.u('cA'), tap_h.u('cu'), tap_h.u('eEmpA'), tap_h.u('s1'), tstzrange(now() + interval '3 days', now() + interval '3 days 30 minutes'), 'confirmed', null),
  (tap_h.u('cA'), tap_h.u('cu'), tap_h.u('eEmpA'), tap_h.u('s1'), tstzrange(now() + interval '4 days', now() + interval '4 days 30 minutes'), 'cancelled', now()),
  (tap_h.u('cA'), tap_h.u('cu'), tap_h.u('eEmpA'), tap_h.u('s1'), tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '30 minutes'), 'confirmed', null);

select tap_h.act('uEmpA');
insert into r values ('d1', public.deactivate_employee(tap_h.u('eEmpA')));
select tap_h.act('uNoRow');
insert into r values ('d2', public.deactivate_employee(tap_h.u('eEmpA')));
select tap_h.act('uOwnerB');
insert into r values ('d3', public.deactivate_employee(tap_h.u('eEmpA')));
select tap_h.act('uOwnerA');
insert into r values ('d4', public.deactivate_employee(tap_h.u('eOwnerA')));
insert into r values ('d5', public.deactivate_employee(gen_random_uuid()));
insert into r values ('d6', public.deactivate_employee(tap_h.u('eEmpA')));
insert into r values ('d7', public.deactivate_employee(tap_h.u('eNoUser')));
select tap_h.act('postgres');
select is((select v->>'code' from r where k = 'd1'), 'forbidden', 'un employee no da de baja a nadie');
select is((select v->>'code' from r where k = 'd2'), 'forbidden', 'un miembro sin ficha de empleado no da de baja a nadie');
select is((select v->>'code' from r where k = 'd3'), 'forbidden', 'el owner de otra empresa no da de baja');
select is((select v->>'code' from r where k = 'd4'), 'last_owner', 'no se da de baja al último owner');
select is((select count(*)::int from public.memberships m join public.employees e on e.company_id = m.company_id and e.user_id = m.user_id where m.user_id = tap_h.u('uOwnerA') and m.active and e.active), 1, 'y el owner queda intacto');
select is((select v->>'code' from r where k = 'd5'), 'not_found', 'un empleado inexistente devuelve not_found');
select is((select v->>'ok' from r where k = 'd6'), 'true', 'el owner da de baja a un empleado');
select is((select (v->>'future_bookings')::int from r where k = 'd6'), 2, 'devuelve las 2 reservas futuras confirmadas para reasignarlas o cancelarlas');
select is((select count(*)::int from public.memberships m join public.employees e on e.company_id = m.company_id and e.user_id = m.user_id where m.user_id = tap_h.u('uEmpA') and not m.active and not e.active), 1, 'se desactivan a la vez la membresía y la ficha (S-02)');
select is((select count(*)::int from public.bookings where employee_id = tap_h.u('eEmpA') and status = 'confirmed' and lower(period) > now()), 2, 'las reservas futuras siguen confirmadas');
select tap_h.act('uEmpA');
select is(tap_h.n('select 1 from public.companies') + tap_h.n('select 1 from public.employees') + tap_h.n('select 1 from public.bookings'), 0, 'REQ-030: en la siguiente consulta el empleado ya no ve nada');
select tap_h.act('uOwnerA');
select is(tap_h.n('select 1 from public.bookings where employee_id = ''' || tap_h.u('eEmpA')::text || ''' and status = ''confirmed'''), 3, 'y el owner sigue viendo sus reservas para reasignarlas');
select tap_h.act('postgres');
select is((select v->>'ok' from r where k = 'd7'), 'true', 'dar de baja a un empleado sin cuenta solo desactiva su ficha');
select is((select (v->>'future_bookings')::int from r where k = 'd7'), 0, 'sin reservas futuras');
select is((select count(*)::int from public.audit_log where action = 'employee.deactivated' and company_id = tap_h.u('cA')), 2, 'las bajas quedan auditadas');

-- Permisos de ejecución
select is(
  (select count(*)::int from unnest(array['public.create_staff_invitation(uuid,text)', 'public.deactivate_employee(uuid)']) f where has_function_privilege('authenticated', f, 'EXECUTE') and not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('service_role', f, 'EXECUTE')),
  2, 'crear invitaciones y dar de baja son solo de authenticated');
select is(has_function_privilege('service_role', 'public.accept_staff_invitation(text,uuid,text)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.accept_staff_invitation(text,uuid,text)', 'EXECUTE') and not has_function_privilege('anon', 'public.accept_staff_invitation(text,uuid,text)', 'EXECUTE'), true, 'aceptar invitaciones es solo de service_role');
select is((select count(*)::int from pg_proc where oid in ('public.create_staff_invitation(uuid,text)'::regprocedure, 'public.accept_staff_invitation(text,uuid,text)'::regprocedure, 'public.deactivate_employee(uuid)'::regprocedure) and prosecdef and proconfig @> array['search_path=""']), 3, 'las tres son SECURITY DEFINER con search_path vacío');

select * from finish();
rollback;
