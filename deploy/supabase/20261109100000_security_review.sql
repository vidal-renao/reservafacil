-- GENERADO por scripts/build-schema-sql.mjs a partir de supabase/migrations/20261109100000_security_review.sql. No editar a mano.
-- T-10: correcciones de la revisión de seguridad independiente.
--  R-01  Una cancelación hecha por el propio cliente no envía SMS. Las cancelaciones están exentas del tope de SMS (avisan de un cambio en
--        una reserva que ya existe), pero esa exención suponía que cancela el salón: reservando con el teléfono de un tercero y cancelando
--        con el enlace se podían enviar SMS sin tope. Quien cancela ya lo ve en pantalla; el email de cancelación se mantiene (REQ-020).
--  R-13  service_role no escribe directamente en las tablas de public (ADR-0004, decisión 3): la imagen de Supabase se lo concede por defecto
--        y solo estaba retirado en bookings y customers. La aplicación solo lo usa para llamar a funciones.

create or replace function reservafacil_private.enqueue_notifications(p_booking uuid, p_kind text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b record;
  v_c record;
  v_by_customer boolean := false;
begin
  select b.id, b.company_id, b.customer_id, b.cancelled_by_ref into v_b from reservafacil.bookings b where b.id = p_booking;
  if not found then
    return;
  end if;
  select c.email, c.phone, c.sms_consent, c.anonymized_at into v_c from reservafacil.customers c where c.id = v_b.customer_id;
  if not found or v_c.anonymized_at is not null then
    return;
  end if;
  if p_kind = 'cancellation' and v_b.cancelled_by_ref is not null then
    v_by_customer := exists (select 1 from reservafacil_private.actor_refs a where a.actor_ref = v_b.cancelled_by_ref and a.customer_id is not null);
  end if;
  if p_kind <> 'reminder' and v_c.email is not null then
    insert into reservafacil.notification_outbox (company_id, booking_id, channel, kind, idempotency_key)
    values (v_b.company_id, v_b.id, 'email', p_kind, p_kind || ':' || v_b.id::text || ':email')
    on conflict (idempotency_key) do nothing;
  end if;
  if v_c.phone is not null and coalesce(v_c.sms_consent, false) and not v_by_customer then
    insert into reservafacil.notification_outbox (company_id, booking_id, channel, kind, idempotency_key)
    values (v_b.company_id, v_b.id, 'sms', p_kind,
            case when p_kind = 'reminder' then 'reminder:' || v_b.id::text else p_kind || ':' || v_b.id::text || ':sms' end)
    on conflict (idempotency_key) do nothing;
  end if;
end;
$$;
revoke all on function reservafacil_private.enqueue_notifications(uuid, text) from public, anon, authenticated, service_role;

revoke insert, update, delete, truncate on
  reservafacil.absences, reservafacil.companies, reservafacil.employee_services, reservafacil.employees, reservafacil.memberships, reservafacil.services,
  reservafacil.staff_invitations, reservafacil.weekly_schedules
from service_role;
