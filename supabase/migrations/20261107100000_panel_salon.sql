-- T-06 etapa A: reasignar una reserva a otro empleado (REQ-030) y perfil público de la empresa (REQ-032, REQ-007).

-- reassign_booking: solo el owner. Encadena la reserva como la modificación del cliente, porque los datos de una reserva son
-- inmutables por trigger: la antigua pasa a 'rescheduled', nace una nueva con el mismo cliente, servicio y hora, y el enlace
-- del cliente pasa a la nueva. El destino cumple las mismas reglas que una reserva nueva (private.slot_rule_violation).
create function public.reassign_booking(p_booking uuid, p_employee uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings%rowtype;
  v_violation text;
  v_new uuid;
  v_actor uuid;
begin
  if v_uid is null then
    return private.result(false, 'forbidden');
  end if;
  if p_booking is null or p_employee is null then
    return private.result(false, 'invalid_input');
  end if;

  select * into v_b from public.bookings b where b.id = p_booking;
  -- Quien no es miembro de la empresa de la reserva no debe saber ni que existe.
  if not found or not coalesce(private.is_member(v_b.company_id), false) then
    return private.result(false, 'not_found');
  end if;
  if not coalesce(private.is_owner(v_b.company_id), false) then
    return private.result(false, 'forbidden');
  end if;

  -- Bloqueo de la reserva (dos reasignaciones simultáneas se serializan) y comprobación con la fila ya bloqueada.
  select * into v_b from public.bookings b where b.id = p_booking for update;
  if v_b.status <> 'confirmed' or lower(v_b.period) <= now() then
    return private.result(false, 'not_modifiable', v_b.id);
  end if;
  if v_b.employee_id = p_employee then
    return private.result(true, null, v_b.id, v_b.employee_id, null, false);
  end if;

  v_violation := private.slot_rule_violation(v_b.company_id, v_b.service_id, p_employee, lower(v_b.period), now());
  if v_violation is not null then
    return private.result(false, v_violation, v_b.id);
  end if;

  -- Misma serialización por empleado que las reservas nuevas, para no provocar bloqueos mutuos con la restricción EXCLUDE.
  perform pg_advisory_xact_lock(hashtextextended('employee:' || p_employee::text, 0));
  begin
    update public.bookings set status = 'rescheduled' where id = v_b.id;
    insert into public.bookings (company_id, customer_id, employee_id, service_id, period, source, rescheduled_from_id)
    values (v_b.company_id, v_b.customer_id, p_employee, v_b.service_id, v_b.period, v_b.source, v_b.id)
    returning id into v_new;
  exception when exclusion_violation or deadlock_detected then
    -- El sub-bloque se deshace entero: la reserva antigua queda exactamente como estaba.
    return private.result(false, 'slot_taken', v_b.id);
  end;

  update private.booking_tokens set booking_id = v_new where booking_id = v_b.id;

  v_actor := private.actor_ref_for_user(v_uid);
  perform private.audit_write(v_b.company_id, v_actor, 'booking.reassigned', 'booking', v_new);
  return private.result(true, null, v_new, p_employee, null, true);
end;
$$;

revoke all on function public.reassign_booking(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.reassign_booking(uuid, uuid) to authenticated;

-- Perfil público: nombre, dirección, teléfono y los servicios activos que alguien puede realizar. Solo service_role: la
-- aplicación no entrega al navegador la clave anónima, así que las páginas públicas lo piden desde el servidor.
create function public.get_public_profile(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company public.companies%rowtype;
  v_services jsonb;
begin
  if p_slug is null then
    return private.result(false, 'not_found');
  end if;
  select * into v_company from public.companies c where c.slug = p_slug;
  if not found then
    return private.result(false, 'not_found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'name', s.name, 'duration_min', s.duration_min, 'price_chf', s.price_chf
         ) order by s.name, s.id), '[]'::jsonb)
  into v_services
  from public.services s
  where s.company_id = v_company.id and s.active
    and exists (
      select 1
      from public.employee_services es
      join public.employees e on e.id = es.employee_id
      where es.service_id = s.id and e.company_id = v_company.id and e.active
        and (
          e.user_id is null
          or exists (select 1 from public.memberships m where m.company_id = e.company_id and m.user_id = e.user_id and m.active)
        )
    );

  return jsonb_build_object(
    'ok', true, 'code', null,
    'company', jsonb_build_object('name', v_company.name, 'address', v_company.address, 'phone', v_company.phone),
    'services', v_services
  );
end;
$$;

revoke all on function public.get_public_profile(text) from public, anon, authenticated, service_role;
grant execute on function public.get_public_profile(text) to service_role;
