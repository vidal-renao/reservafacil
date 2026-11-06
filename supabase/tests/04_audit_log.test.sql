-- T-03 etapa 1: registro de auditoría de solo inserción (REQ-027) y referencias opacas de actor (REQ-029).
begin;
select plan(18);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;

insert into auth.users (id, email) values (pg_temp.u('uOwner'), 'owner@test.local'), (pg_temp.u('uEmp'), 'emp@test.local');
insert into public.companies (id, slug, name) values (pg_temp.u('cA'), 'salon-a', 'Salon A');
insert into public.memberships (company_id, user_id, role) values
  (pg_temp.u('cA'), pg_temp.u('uOwner'), 'owner'),
  (pg_temp.u('cA'), pg_temp.u('uEmp'), 'employee');

-- escritura solo mediante la función interna
select lives_ok(format($$select private.audit_write(%L, private.actor_ref_for_user(%L), 'test.action', 'test', %L)$$, pg_temp.u('cA'), pg_temp.u('uOwner'), pg_temp.u('x1')), 'private.audit_write inserta una fila');
select is((select count(*)::int from public.audit_log where action = 'test.action'), 1, 'la fila de auditoría existe');
select is((select count(*)::int from public.audit_log a join private.actor_refs r on r.actor_ref = a.actor_ref where a.action = 'test.action' and r.user_id = pg_temp.u('uOwner')), 1, 'el actor es una referencia opaca resoluble');

-- solo inserción, también para postgres
select throws_ok($$update public.audit_log set action = 'otra'$$, 'P0001', null, 'UPDATE bloqueado (postgres)');
select throws_ok($$delete from public.audit_log$$, 'P0001', null, 'DELETE bloqueado (postgres)');
select throws_ok($$truncate public.audit_log$$, 'P0001', null, 'TRUNCATE bloqueado (postgres)');

-- y por privilegios para el resto de roles
set local role service_role;
select throws_ok($$update public.audit_log set action = 'otra'$$, '42501', null, 'UPDATE denegado a service_role');
select throws_ok($$delete from public.audit_log$$, '42501', null, 'DELETE denegado a service_role');
select throws_ok($$insert into public.audit_log (company_id, action, entity) values ('00000000-0000-0000-0000-000000000000', 'x', 'y')$$, '42501', null, 'INSERT directo denegado a service_role');
reset role;
set local role authenticated;
select throws_ok($$insert into public.audit_log (company_id, action, entity) values ('00000000-0000-0000-0000-000000000000', 'x', 'y')$$, '42501', null, 'INSERT directo denegado a authenticated');
select throws_ok($$delete from public.audit_log$$, '42501', null, 'DELETE denegado a authenticated');
reset role;

-- un cambio de rol queda auditado
update public.memberships set role = 'owner' where company_id = pg_temp.u('cA') and user_id = pg_temp.u('uEmp');
select is((select count(*)::int from public.audit_log where action = 'membership.updated' and entity_id = private.actor_ref_for_user(pg_temp.u('uEmp'))), 1, 'REQ-027: el cambio de rol queda registrado con una referencia opaca');
select is((select count(*)::int from public.audit_log where entity_id in (pg_temp.u('uEmp'), pg_temp.u('uOwner'))), 0, 'el identificador real del usuario no se guarda en la auditoría (T-04)');
select is((select count(*)::int from public.audit_log where action = 'membership.updated' and company_id = pg_temp.u('cA')), 1, 'solo se registra el cambio hecho');

-- sin datos personales y sobrevive a la empresa
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'audit_log' and column_name in ('email', 'name', 'phone', 'user_id', 'ip')), 0, 'la auditoría no tiene columnas con datos personales');

-- REQ-029: borrar el usuario deshace la referencia pero conserva la fila de auditoría
select lives_ok(format($$select private.audit_write(%L, private.actor_ref_for_user(%L), 'test.emp', 'test', null)$$, pg_temp.u('cA'), pg_temp.u('uEmp')), 'auditoría con la referencia del empleado');
delete from public.memberships where company_id = pg_temp.u('cA') and user_id = pg_temp.u('uEmp');
delete from auth.users where id = pg_temp.u('uEmp');
select is((select count(*)::int from private.actor_refs where user_id = pg_temp.u('uEmp')), 0, 'la referencia del usuario borrado desaparece');
select is((select count(*)::int from public.audit_log a where a.action = 'test.emp' and a.actor_ref is not null and not exists (select 1 from private.actor_refs r where r.actor_ref = a.actor_ref)), 1, 'la fila de auditoría sobrevive con una referencia que ya no se puede resolver');

select * from finish();
rollback;
