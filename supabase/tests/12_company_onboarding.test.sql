-- T-05: alta de peluquería por invitación (REQ-001, D-1). La invitación la genera Vidal con un comando de servidor
-- (private.company_invitations); public.accept_company_invitation la consume. Solo service_role puede llamarla.
begin;
select plan(33);

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function pg_temp.tok(n text) returns bytea language sql immutable as $$ select sha256(convert_to(n, 'UTF8')) $$;
create function pg_temp.accept(p_token text, p_user text, p_slug text, p_name text default 'Salón Nuevo') returns jsonb language sql as $$
  select public.accept_company_invitation(p_token, pg_temp.u(p_user), p_slug, p_name)
$$;

insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.u('uOk'), 'owner@test.local', now()),
  (pg_temp.u('uOk2'), 'owner2@test.local', now()),
  (pg_temp.u('uNo'), 'sinverificar@test.local', null);
insert into private.company_invitations (token_hash, expires_at) values
  (pg_temp.tok('tok-ok'), now() + interval '7 days'),
  (pg_temp.tok('tok-expirada'), now() - interval '1 second'),
  (pg_temp.tok('tok-usada'), now() + interval '7 days'),
  (pg_temp.tok('tok-slug'), now() + interval '7 days'),
  (pg_temp.tok('tok-slug2'), now() + interval '7 days'),
  (pg_temp.tok('tok-noverif'), now() + interval '7 days'),
  (pg_temp.tok('tok-input'), now() + interval '7 days');
update private.company_invitations set used_at = now() where token_hash = pg_temp.tok('tok-usada');

-- Alta correcta
create temp table r (k text primary key, v jsonb);
insert into r values ('ok', pg_temp.accept('tok-ok', 'uOk', 'salon-nuevo'));
select is((select v->>'ok' from r where k = 'ok'), 'true', 'una invitación válida crea la empresa');
select is((select count(*)::int from public.companies where slug = 'salon-nuevo' and name = 'Salón Nuevo' and id = (select (v->>'company_id')::uuid from r where k = 'ok')), 1, 'la empresa se crea con su slug y nombre');
select is((select count(*)::int from public.memberships where company_id = (select (v->>'company_id')::uuid from r where k = 'ok') and user_id = pg_temp.u('uOk') and role = 'owner' and active), 1, 'quien acepta queda como owner activo');
select is((select count(*)::int from private.company_invitations where token_hash = pg_temp.tok('tok-ok') and used_at is not null and used_company_id = (select (v->>'company_id')::uuid from r where k = 'ok')), 1, 'la invitación queda usada y enlazada a su empresa');
select is((select count(*)::int from public.audit_log where action = 'company.created' and entity_id = (select (v->>'company_id')::uuid from r where k = 'ok') and actor_ref is not null), 1, 'REQ-027: el alta queda auditada');

-- Invitaciones que se rechazan sin crear datos
select is(pg_temp.accept('tok-ok', 'uOk2', 'otro-salon')->>'code', 'invalid_invitation', 'una invitación usada se rechaza');
select is((select count(*)::int from public.companies where slug = 'otro-salon'), 0, 'y no crea ninguna empresa');
select is(pg_temp.accept('tok-usada', 'uOk2', 'otro-salon')->>'code', 'invalid_invitation', 'una invitación marcada como usada se rechaza');
select is(pg_temp.accept('tok-expirada', 'uOk2', 'otro-salon')->>'code', 'invalid_invitation', 'una invitación caducada se rechaza');
select is(pg_temp.accept('tok-que-no-existe', 'uOk2', 'otro-salon')->>'code', 'invalid_invitation', 'una invitación manipulada se rechaza');
select is(public.accept_company_invitation(null, pg_temp.u('uOk2'), 'otro-salon', 'X')->>'code', 'invalid_invitation', 'sin token se rechaza');
select is(public.accept_company_invitation('', pg_temp.u('uOk2'), 'otro-salon', 'X')->>'code', 'invalid_invitation', 'con token vacío se rechaza');
select is((select count(*)::int from public.companies where slug = 'otro-salon'), 0, 'ninguna de las anteriores crea datos');

-- El usuario debe tener el email verificado, y no se consume la invitación si falla
select is(pg_temp.accept('tok-noverif', 'uNo', 'sin-verificar')->>'code', 'email_not_verified', 'un usuario sin email verificado no puede aceptar');
select is((select count(*)::int from private.company_invitations where token_hash = pg_temp.tok('tok-noverif') and used_at is null), 1, 'y la invitación sigue sin usar');
select is(pg_temp.accept('tok-noverif', 'usuario-que-no-existe', 'sin-verificar')->>'code', 'invalid_input', 'un usuario inexistente se rechaza sin error interno');

-- Slug y nombre: no consumen la invitación
select is(pg_temp.accept('tok-slug', 'uOk2', 'Mayusculas')->>'code', 'invalid_slug', 'un slug con mayúsculas se rechaza');
select is(pg_temp.accept('tok-slug', 'uOk2', 'ab')->>'code', 'invalid_slug', 'un slug demasiado corto se rechaza');
select is(pg_temp.accept('tok-slug', 'uOk2', 'con espacios')->>'code', 'invalid_slug', 'un slug con espacios se rechaza');
select is(pg_temp.accept('tok-slug', 'uOk2', 'dashboard')->>'code', 'invalid_slug', 'A-08: un slug reservado (dashboard) se rechaza');
select is(pg_temp.accept('tok-slug', 'uOk2', 'login')->>'code', 'invalid_slug', 'A-08: un slug reservado (login) se rechaza');
select is(pg_temp.accept('tok-slug', 'uOk2', 'reservafacil')->>'code', 'invalid_slug', 'A-08: el nombre de la plataforma está reservado');
select is(pg_temp.accept('tok-slug', 'uOk2', 'salon-nuevo')->>'code', 'slug_taken', 'un slug duplicado pide otro');
select is((select count(*)::int from private.company_invitations where token_hash = pg_temp.tok('tok-slug') and used_at is null), 1, 'y la invitación sigue sin usar tras esos fallos');
select is(pg_temp.accept('tok-slug', 'uOk2', 'otro-salon')->>'ok', 'true', 'con otro slug la misma invitación sirve');
select is(pg_temp.accept('tok-input', 'uOk2', 'tercer-salon', '   ')->>'code', 'invalid_input', 'un nombre vacío se rechaza');
select is(pg_temp.accept('tok-input', 'uOk2', 'tercer-salon', repeat('x', 121))->>'code', 'invalid_input', 'un nombre de más de 120 caracteres se rechaza');
select is((select count(*)::int from private.company_invitations where token_hash = pg_temp.tok('tok-input') and used_at is null), 1, 'y la invitación sigue sin usar');

-- Una invitación crea una sola empresa
select is((select count(*)::int from public.companies where id in (select used_company_id from private.company_invitations where used_company_id is not null)), 2, 'dos invitaciones usadas, dos empresas');

-- Permisos de ejecución: solo service_role
select is(has_function_privilege('service_role', 'public.accept_company_invitation(text,uuid,text,text)', 'EXECUTE'), true, 'service_role acepta invitaciones');
select is(has_function_privilege('authenticated', 'public.accept_company_invitation(text,uuid,text,text)', 'EXECUTE'), false, 'authenticated no puede aceptar invitaciones');
select is(has_function_privilege('anon', 'public.accept_company_invitation(text,uuid,text,text)', 'EXECUTE'), false, 'anon no puede aceptar invitaciones');
select is(pg_get_function_identity_arguments('public.accept_company_invitation(text,uuid,text,text)'::regprocedure) is not null and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.accept_company_invitation(text,uuid,text,text)'::regprocedure), true, 'es SECURITY DEFINER con search_path vacío');

select * from finish();
rollback;
