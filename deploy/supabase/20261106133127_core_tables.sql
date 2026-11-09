-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106133127_core_tables.sql. No editar a mano.
-- T-02: tablas base (REQ-001, 002, 006, 007, 008, 030). Toda tabla de empresa lleva company_id y
-- UNIQUE (company_id, id) para que las claves foráneas compuestas impidan mezclar empresas.

create table reservafacil.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  address text,
  phone text,
  timezone text not null default 'Europe/Zurich',
  booking_horizon_days integer not null default 60,
  created_at timestamptz not null default now(),
  constraint companies_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40),
  constraint companies_name_length check (char_length(name) between 1 and 120),
  constraint companies_timezone_v1 check (timezone = 'Europe/Zurich'),
  constraint companies_booking_horizon check (booking_horizon_days between 7 and 180)
);

create table reservafacil.memberships (
  company_id uuid not null references reservafacil.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'employee')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create table reservafacil.employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references reservafacil.companies (id) on delete cascade,
  user_id uuid,
  display_name text not null check (char_length(display_name) between 1 and 80),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, user_id),
  -- El usuario vinculado debe ser miembro de la misma empresa.
  foreign key (company_id, user_id) references reservafacil.memberships (company_id, user_id) on delete set null (user_id)
);

create table reservafacil.services (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references reservafacil.companies (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  duration_min integer not null,
  price_chf numeric(8, 2),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  constraint services_duration check (duration_min > 0 and duration_min <= 480 and duration_min % 15 = 0),
  constraint services_price check (price_chf is null or price_chf >= 0)
);

create table reservafacil.employee_services (
  company_id uuid not null,
  employee_id uuid not null,
  service_id uuid not null,
  primary key (employee_id, service_id),
  foreign key (company_id, employee_id) references reservafacil.employees (company_id, id) on delete cascade,
  foreign key (company_id, service_id) references reservafacil.services (company_id, id) on delete cascade
);

-- Horario semanal en minutos desde medianoche, hora local de Europe/Zurich. weekday: 1 = lunes ... 7 = domingo.
create table reservafacil.weekly_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  start_min integer not null,
  end_min integer not null,
  foreign key (company_id, employee_id) references reservafacil.employees (company_id, id) on delete cascade,
  constraint weekly_schedules_range check (start_min >= 0 and end_min <= 1440 and start_min < end_min),
  constraint weekly_schedules_no_overlap exclude using gist (
    employee_id with =, weekday with =, int4range(start_min, end_min) with &&
  )
);

create table reservafacil.absences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  period tstzrange not null,
  created_at timestamptz not null default now(),
  foreign key (company_id, employee_id) references reservafacil.employees (company_id, id) on delete cascade,
  constraint absences_period check (not isempty(period) and not lower_inf(period) and not upper_inf(period))
);

create table reservafacil.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references reservafacil.companies (id) on delete cascade,
  email extensions.citext not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint staff_invitations_expiry check (expires_at > created_at)
);

create table reservafacil.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references reservafacil.companies (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  email extensions.citext,
  phone text,
  locale text not null default 'de' check (locale in ('de', 'en', 'es')),
  sms_consent boolean not null default false,
  sms_consent_at timestamptz,
  sms_consent_source text check (sms_consent_source in ('customer', 'staff_declared')),
  sms_consent_actor uuid,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, user_id),
  constraint customers_sms_consent check (not sms_consent or (sms_consent_at is not null and sms_consent_source is not null))
);

-- Invitaciones de alta de empresa (REQ-001): solo accesibles desde el servidor.
create table reservafacil_private.company_invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_company_id uuid references reservafacil.companies (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Una empresa no puede quedarse sin un owner activo (REQ-030).
create function reservafacil_private.protect_last_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and old.active then
    if tg_op = 'DELETE' or new.role <> 'owner' or not new.active then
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

create trigger memberships_protect_last_owner
before update or delete on reservafacil.memberships
for each row execute function reservafacil_private.protect_last_owner();

-- RLS activada y forzada en todas las tablas (constitución 1).
alter table reservafacil.companies enable row level security;
alter table reservafacil.companies force row level security;
alter table reservafacil.memberships enable row level security;
alter table reservafacil.memberships force row level security;
alter table reservafacil.employees enable row level security;
alter table reservafacil.employees force row level security;
alter table reservafacil.services enable row level security;
alter table reservafacil.services force row level security;
alter table reservafacil.employee_services enable row level security;
alter table reservafacil.employee_services force row level security;
alter table reservafacil.weekly_schedules enable row level security;
alter table reservafacil.weekly_schedules force row level security;
alter table reservafacil.absences enable row level security;
alter table reservafacil.absences force row level security;
alter table reservafacil.staff_invitations enable row level security;
alter table reservafacil.staff_invitations force row level security;
alter table reservafacil.customers enable row level security;
alter table reservafacil.customers force row level security;
alter table reservafacil_private.company_invitations enable row level security;
alter table reservafacil_private.company_invitations force row level security;
