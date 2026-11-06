-- T-03 etapa 1: reservas, tokens, auditoría de solo inserción, referencias opacas de actor, límites de uso
-- y permisos de lectura. Sin funciones de negocio todavía (llegan en las etapas 2 y 3).
--
-- Decisión: el alineado de las reservas a pasos de 15 minutos NO se fuerza con un CHECK sobre la tabla,
-- porque los tramos de weekly_schedules pueden empezar en cualquier minuto (por ejemplo 09:10). Lo exige
-- la regla de hueco (private.slot_rule_violation, etapa 2).

-- Un único cliente invitado (sin cuenta) por email y empresa. Se reutiliza; no se sobrescribe (REQ-004).
create unique index customers_guest_email_unique
  on public.customers (company_id, email)
  where user_id is null and email is not null and anonymized_at is null;

-- Referencias opacas de actor para la auditoría. Borrar la fila hace irresoluble al actor (REQ-029).
create table private.actor_refs (
  actor_ref uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete cascade,
  customer_id uuid unique references public.customers (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint actor_refs_one_subject check (num_nonnulls(user_id, customer_id) = 1)
);
alter table private.actor_refs enable row level security;
alter table private.actor_refs force row level security;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  customer_id uuid not null,
  employee_id uuid not null,
  service_id uuid not null,
  period tstzrange not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled', 'rescheduled')),
  source text not null default 'public' check (source in ('public', 'internal')),
  rescheduled_from_id uuid unique,
  cancelled_by_ref uuid,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, customer_id) references public.customers (company_id, id),
  foreign key (company_id, employee_id) references public.employees (company_id, id),
  foreign key (company_id, service_id) references public.services (company_id, id),
  foreign key (company_id, rescheduled_from_id) references public.bookings (company_id, id),
  constraint bookings_period check (
    not isempty(period) and not lower_inf(period) and not upper_inf(period) and lower_inc(period) and not upper_inc(period)
  ),
  constraint bookings_cancel_consistency check ((status = 'cancelled') = (cancelled_at is not null)),
  -- REQ-012: dos reservas activas del mismo empleado no pueden solapar, ni con peticiones simultáneas.
  constraint bookings_no_overlap exclude using gist (employee_id with =, period with &&) where (status = 'confirmed')
);
create index bookings_customer_idx on public.bookings (customer_id);
create index bookings_company_status_idx on public.bookings (company_id, status);

-- Un token por reserva; solo se guarda el hash (REQ-005). Tras modificar, el token pasa a la reserva nueva.
create table private.booking_tokens (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table private.booking_tokens enable row level security;
alter table private.booking_tokens force row level security;

-- Auditoría de solo inserción (REQ-027). Sin clave foránea a companies: debe sobrevivir al borrado de la empresa.
create table public.audit_log (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  actor_ref uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  at timestamptz not null default now()
);
create index audit_log_company_at_idx on public.audit_log (company_id, at);

create function private.audit_log_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log es de solo inserción' using errcode = 'P0001';
end;
$$;
revoke all on function private.audit_log_immutable() from public, anon, authenticated;

create trigger audit_log_no_update_delete
before update or delete on public.audit_log
for each row execute function private.audit_log_immutable();
create trigger audit_log_no_truncate
before truncate on public.audit_log
for each statement execute function private.audit_log_immutable();

alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;
revoke all on public.audit_log from public, anon, authenticated, service_role;

-- Límites de uso (REQ-028), ajustables por configuración.
create table private.settings (
  key text primary key,
  int_value integer not null check (int_value > 0)
);
alter table private.settings enable row level security;
alter table private.settings force row level security;
insert into private.settings (key, int_value) values
  ('rate.bookings_per_ip_per_hour', 10),
  ('rate.active_bookings_per_contact_per_company', 3),
  ('rate.sms_per_phone_per_day', 3),
  ('rate.sms_per_company_per_day', 200);

create table private.rate_limit_hits (
  id bigint generated always as identity primary key,
  scope text not null,
  key_hash bytea not null,
  created_at timestamptz not null default now()
);
create index rate_limit_hits_lookup_idx on private.rate_limit_hits (scope, key_hash, created_at);
alter table private.rate_limit_hits enable row level security;
alter table private.rate_limit_hits force row level security;

-- Referencias de actor.
create function private.actor_ref_for_user(p_user uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref uuid;
begin
  if p_user is null then
    return null;
  end if;
  insert into private.actor_refs (user_id) values (p_user) on conflict (user_id) do nothing;
  select actor_ref into v_ref from private.actor_refs where user_id = p_user;
  return v_ref;
end;
$$;

create function private.actor_ref_for_customer(p_customer uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref uuid;
begin
  if p_customer is null then
    return null;
  end if;
  insert into private.actor_refs (customer_id) values (p_customer) on conflict (customer_id) do nothing;
  select actor_ref into v_ref from private.actor_refs where customer_id = p_customer;
  return v_ref;
end;
$$;

create function private.audit_write(p_company uuid, p_actor_ref uuid, p_action text, p_entity text, p_entity_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (company_id, actor_ref, action, entity, entity_id)
  values (p_company, p_actor_ref, p_action, p_entity, p_entity_id)
$$;

revoke all on function private.actor_ref_for_user(uuid), private.actor_ref_for_customer(uuid),
  private.audit_write(uuid, uuid, text, text, uuid) from public, anon, authenticated;

-- Un cambio de rol o de estado de una membresía queda auditado (REQ-027).
create function private.audit_membership_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from old.role or new.active is distinct from old.active then
    perform private.audit_write(
      old.company_id, private.actor_ref_for_user((select auth.uid())), 'membership.updated', 'membership', old.user_id
    );
  end if;
  return new;
end;
$$;
revoke all on function private.audit_membership_change() from public, anon, authenticated;

create trigger memberships_audit_change
after update on public.memberships
for each row execute function private.audit_membership_change();

-- Ayudantes de pertenencia para las políticas.
create function private.is_my_customer(p_customer uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.customers c where c.id = p_customer and c.user_id = (select auth.uid()))
$$;

create function private.employee_serves_customer(p_company uuid, p_customer uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.bookings b
    where b.company_id = p_company and b.customer_id = p_customer
      and b.employee_id = private.my_employee_id(p_company)
  )
$$;

revoke all on function private.is_my_customer(uuid), private.employee_serves_customer(uuid, uuid) from public, anon;
grant execute on function private.is_my_customer(uuid), private.employee_serves_customer(uuid, uuid) to authenticated;

-- Lectura: nadie escribe directamente en reservas ni en la auditoría (matriz 4.1).
alter table public.bookings enable row level security;
alter table public.bookings force row level security;
revoke all on public.bookings from anon, authenticated;
grant select on public.bookings to authenticated;
grant select on public.audit_log to authenticated;

create policy bookings_select on public.bookings for select to authenticated
  using (
    private.is_owner(company_id)
    or employee_id = private.my_employee_id(company_id)
    or private.is_my_customer(customer_id)
  );

create policy audit_log_select on public.audit_log for select to authenticated
  using (private.is_owner(company_id));

-- El employee ve a los clientes con citas suyas (matriz 4.1).
drop policy customers_select on public.customers;
create policy customers_select on public.customers for select to authenticated
  using (
    private.is_owner(company_id)
    or user_id = (select auth.uid())
    or private.employee_serves_customer(company_id, id)
  );
