-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106134444_harden_last_owner_trigger.sql. No editar a mano.
-- T-02 (revisión S-01 y S-06): el trigger del último owner serializa por empresa y rechaza mover membresías.
-- Sin el bloqueo, dos owners que se degradan a la vez en transacciones distintas dejaban la empresa sin owner.

create or replace function reservafacil_private.protect_last_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.company_id is distinct from old.company_id or new.user_id is distinct from old.user_id) then
    raise exception 'una membresía no puede cambiar de empresa ni de usuario' using errcode = 'P0001';
  end if;

  if old.role = 'owner' and old.active then
    if tg_op = 'DELETE' or new.role <> 'owner' or not new.active then
      -- Serializa los cambios de owners de la misma empresa hasta el final de la transacción.
      perform pg_advisory_xact_lock(hashtextextended(old.company_id::text, 0));
      -- Si se está borrando la empresa entera (cascada), se permite.
      if exists (select 1 from reservafacil.companies c where c.id = old.company_id)
         and not exists (
           select 1 from reservafacil.memberships m
           where m.company_id = old.company_id and m.user_id <> old.user_id and m.role = 'owner' and m.active
         ) then
        raise exception 'una empresa no puede quedarse sin owner activo' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function reservafacil_private.protect_last_owner() from public, anon, authenticated;
