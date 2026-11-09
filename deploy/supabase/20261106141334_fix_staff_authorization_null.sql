-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261106141334_fix_staff_authorization_null.sql. No editar a mano.
-- T-03: corrección de seguridad. En book_internal y cancel_as_staff la autorización devolvía NULL, no false, cuando
-- reservafacil_private.my_employee_id() era NULL (usuario sin ficha de empleado en esa empresa): `x or (id = NULL)` es NULL,
-- `not NULL` es NULL y `if NULL` no entra. Un miembro sin ficha de empleado podía registrar reservas para otros y el
-- owner de otra empresa podía cancelar reservas ajenas. Ahora la decisión es siempre un booleano explícito.
-- Las políticas RLS no tenían el problema: un NULL en USING o WITH CHECK deniega.

create or replace function reservafacil.book_internal(
  p_company uuid,
  p_service uuid,
  p_employee uuid,
  p_start timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_sms_consent_declared boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[ ()-]', '', 'g'), '');
  v_consent boolean := coalesce(p_sms_consent_declared, false) and v_phone is not null;
  v_allowed boolean;
  v_actor uuid;
  v_customer uuid;
  v_result jsonb;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  if p_company is null or p_service is null or p_employee is null or p_start is null
     or char_length(v_name) not between 1 and 120
     or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
     or (v_phone is not null and v_phone !~ '^\+?[0-9]{6,15}$') then
    return reservafacil_private.result(false, 'invalid_input');
  end if;
  -- El owner reserva para cualquier empleado de su empresa; un employee, solo para sí mismo.
  v_allowed := coalesce(reservafacil_private.is_owner(p_company), false)
    or (coalesce(reservafacil_private.is_member(p_company), false)
        and coalesce(p_employee = reservafacil_private.my_employee_id(p_company), false));
  if not v_allowed then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  v_actor := reservafacil_private.actor_ref_for_user(v_uid);

  begin
    if v_email is not null then
      insert into reservafacil.customers (company_id, name, email, phone, sms_consent, sms_consent_at, sms_consent_source, sms_consent_actor)
      values (p_company, v_name, v_email, v_phone, v_consent,
              case when v_consent then now() end, case when v_consent then 'staff_declared' end, case when v_consent then v_actor end)
      on conflict (company_id, email) where user_id is null and email is not null and anonymized_at is null do nothing
      returning id into v_customer;
      if v_customer is null then
        select c.id into v_customer from reservafacil.customers c
        where c.company_id = p_company and lower(c.email::text) = v_email and c.user_id is null and c.anonymized_at is null;
      end if;
    else
      insert into reservafacil.customers (company_id, name, phone, sms_consent, sms_consent_at, sms_consent_source, sms_consent_actor)
      values (p_company, v_name, v_phone, v_consent,
              case when v_consent then now() end, case when v_consent then 'staff_declared' end, case when v_consent then v_actor end)
      returning id into v_customer;
    end if;

    v_result := reservafacil_private.try_book(p_company, p_service, p_employee, p_start, v_customer, 'internal', v_actor, v_email is not null);
    if not (v_result->>'ok')::boolean then
      raise exception 'deshacer cliente' using errcode = 'P0T01';
    end if;
  exception when sqlstate 'P0T01' then
    null;
  end;
  return v_result;
end;
$$;

create or replace function reservafacil.cancel_as_staff(p_booking uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b reservafacil.bookings%rowtype;
  v_allowed boolean;
  v_actor uuid;
begin
  if v_uid is null then
    return reservafacil_private.result(false, 'forbidden');
  end if;
  select * into v_b from reservafacil.bookings b where b.id = p_booking;
  if not found then
    return reservafacil_private.result(false, 'not_found');
  end if;
  v_allowed := coalesce(reservafacil_private.is_owner(v_b.company_id), false)
    or coalesce(v_b.employee_id = reservafacil_private.my_employee_id(v_b.company_id), false);
  if not v_allowed then
    return reservafacil_private.result(false, 'not_found');
  end if;

  select * into v_b from reservafacil.bookings b where b.id = p_booking for update;
  if v_b.status = 'cancelled' then
    return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;
  if v_b.status <> 'confirmed' then
    return reservafacil_private.result(false, 'not_modifiable', v_b.id);
  end if;

  v_actor := reservafacil_private.actor_ref_for_user(v_uid);
  update reservafacil.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by_ref = v_actor where id = v_b.id;
  perform reservafacil_private.audit_write(v_b.company_id, v_actor, 'booking.cancelled', 'booking', v_b.id);
  return reservafacil_private.result(true, null, v_b.id, v_b.employee_id, null, true);
end;
$$;
