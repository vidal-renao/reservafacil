-- ReservaFácil: esquemas propios dentro del proyecto compartido de Supabase.
-- PostgREST cambia al rol anon, authenticated o service_role: necesitan USAGE en el esquema público de la aplicación. El esquema
-- interno solo lo usa authenticated (las políticas de RLS llaman a sus funciones auxiliares); el resto de privilegios son los de
-- cada migración.
create schema if not exists reservafacil;
create schema if not exists reservafacil_private;
comment on schema reservafacil is 'ReservaFácil: reservas online para peluquerías (esquema propio; no tocar desde otras aplicaciones)';
comment on schema reservafacil_private is 'ReservaFácil: funciones y tablas internas (sin acceso desde la API)';
grant usage on schema reservafacil to anon, authenticated, service_role;
-- En public, Supabase concede estos privilegios por defecto; aquí se pide lo mismo que queda en local tras las migraciones (service_role solo
-- lee las tablas; no escribe, ver T-10). Sin esto un esquema propio no los tendría.
alter default privileges for role postgres in schema reservafacil grant select on tables to service_role;
