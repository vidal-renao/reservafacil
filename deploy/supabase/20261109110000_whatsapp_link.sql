-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261109110000_whatsapp_link.sql. No editar a mano.
-- T-11 (SPEC-002, nivel A): número de WhatsApp del salón. Con número, el perfil público muestra el botón «Reservar por WhatsApp»
-- (enlace wa.me, sin API ni coste); sin número (nulo) no hay botón. Es un número propio del salón: un fijo no tiene WhatsApp.
alter table reservafacil.companies
  add column whatsapp_phone text,
  add constraint companies_whatsapp_phone_format check (whatsapp_phone is null or whatsapp_phone ~ '^\+[0-9]{6,15}$');

-- Lo edita el owner como el resto del perfil (la política companies_update ya exige ser owner de la empresa).
grant select (whatsapp_phone), update (whatsapp_phone) on reservafacil.companies to authenticated;

-- El perfil público lo devuelve junto al nombre, la dirección y el teléfono (solo service_role, como antes).
create or replace function reservafacil.get_public_profile(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company reservafacil.companies%rowtype;
  v_services jsonb;
begin
  if p_slug is null then
    return reservafacil_private.result(false, 'not_found');
  end if;
  select * into v_company from reservafacil.companies c where c.slug = p_slug;
  if not found then
    return reservafacil_private.result(false, 'not_found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'name', s.name, 'duration_min', s.duration_min, 'price_chf', s.price_chf
         ) order by s.name, s.id), '[]'::jsonb)
  into v_services
  from reservafacil.services s
  where s.company_id = v_company.id and s.active
    and exists (
      select 1
      from reservafacil.employee_services es
      join reservafacil.employees e on e.id = es.employee_id
      where es.service_id = s.id and e.company_id = v_company.id and e.active
        and (
          e.user_id is null
          or exists (select 1 from reservafacil.memberships m where m.company_id = e.company_id and m.user_id = e.user_id and m.active)
        )
    );

  return jsonb_build_object(
    'ok', true, 'code', null,
    'company_id', v_company.id, 'horizon_days', v_company.booking_horizon_days,
    'company', jsonb_build_object('name', v_company.name, 'address', v_company.address, 'phone', v_company.phone, 'whatsapp_phone', v_company.whatsapp_phone),
    'services', v_services
  );
end;
$$;
revoke all on function reservafacil.get_public_profile(text) from public, anon, authenticated, service_role;
grant execute on function reservafacil.get_public_profile(text) to service_role;
