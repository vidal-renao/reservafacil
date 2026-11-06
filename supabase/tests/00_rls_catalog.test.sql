-- Protege a todas las tareas siguientes: ninguna tabla de public puede existir sin RLS activada y forzada.
begin;
select plan(2);

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0,
  'toda tabla de public tiene RLS activada'
);

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relforcerowsecurity),
  0,
  'toda tabla de public tiene RLS forzada'
);

select * from finish();
rollback;
