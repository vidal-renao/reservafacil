#!/usr/bin/env bash
# Prueba manual de concurrencia del trigger del ultimo owner (S-01). Escribe y borra datos en el Supabase LOCAL.
# Uso: bash scripts/race-last-owner.sh
set -u
PSQL() { docker exec -i supabase_db_reservafacil psql -U postgres -At "$@"; }
PSQL -c "insert into auth.users (id,email) values (md5('race1')::uuid,'race1@test.local'),(md5('race2')::uuid,'race2@test.local');
 insert into public.companies (id,slug,name) values (md5('raceco')::uuid,'race-co','Race');
 insert into public.memberships (company_id,user_id,role) values (md5('raceco')::uuid,md5('race1')::uuid,'owner'),(md5('raceco')::uuid,md5('race2')::uuid,'owner');" >/dev/null
( PSQL -c "begin; update public.memberships set role='employee' where user_id=md5('race1')::uuid; select pg_sleep(3); commit;" 2>&1 | sed 's/^/sesion1: /' ) &
sleep 1
( PSQL -c "begin; update public.memberships set role='employee' where user_id=md5('race2')::uuid; commit;" 2>&1 | sed 's/^/sesion2: /' ) &
wait
echo "owners activos al final: $(PSQL -c "select count(*) from public.memberships where company_id=md5('raceco')::uuid and role='owner' and active")"
PSQL -c "delete from public.companies where id=md5('raceco')::uuid; delete from auth.users where id in (md5('race1')::uuid, md5('race2')::uuid);" >/dev/null
