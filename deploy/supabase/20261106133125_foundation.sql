-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106133125_foundation.sql. No editar a mano.
-- T-02: base. Esquema private, extensiones y privilegios por defecto restrictivos.
-- Nada se concede a anon ni a authenticated salvo con un GRANT explícito en cada migración.

create schema if not exists reservafacil;
create schema if not exists reservafacil_private;
revoke all on schema reservafacil_private from public, anon, authenticated;

create extension if not exists btree_gist with schema extensions;
create extension if not exists citext with schema extensions;

-- Las tablas y funciones nuevas que cree postgres no heredan permisos para anon ni authenticated.
alter default privileges for role postgres in schema reservafacil revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema reservafacil revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema reservafacil_private revoke all on tables from anon, authenticated;
-- (quitado en producción: afectaría a los demás esquemas del proyecto; cada función ya se revoca a public de forma explícita)
alter default privileges for role postgres in schema reservafacil revoke execute on functions from anon, authenticated;
alter default privileges for role postgres in schema reservafacil_private revoke execute on functions from anon, authenticated;
