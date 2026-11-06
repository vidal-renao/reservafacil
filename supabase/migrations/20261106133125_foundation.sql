-- T-02: base. Esquema private, extensiones y privilegios por defecto restrictivos.
-- Nada se concede a anon ni a authenticated salvo con un GRANT explícito en cada migración.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create extension if not exists btree_gist with schema extensions;
create extension if not exists citext with schema extensions;

-- Las tablas y funciones nuevas que cree postgres no heredan permisos para anon ni authenticated.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema private revoke all on tables from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres in schema private revoke execute on functions from anon, authenticated;
