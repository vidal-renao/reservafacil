import 'server-only';
import { z } from 'zod';
import { createSupabaseAdminClient } from './supabase/admin';
import type { SupabaseServerClient } from './supabase/server';

// Envoltorio tipado de las funciones de la base de datos. Fija QUÉ cliente llama a QUÉ función:
//  · userRpc(client)  → funciones del personal, concedidas a authenticated (reciben la sesión del usuario)
//  · serviceRpc()     → funciones del servidor, concedidas solo a service_role
// Llamar a una función con el cliente equivocado devolvería «permission denied», y en el PostgreSQL local de Supabase
// eso tumba el servidor, así que el módulo no expone ninguna otra combinación. Cada respuesta se valida con Zod.

const result = z.object({ ok: z.boolean(), code: z.string().nullish() });

const acceptCompanyResult = result.extend({ company_id: z.uuid().nullish() });
const acceptStaffResult = result.extend({ company_id: z.uuid().nullish() });
const createInvitationResult = result.extend({ token: z.string().nullish(), expires_at: z.string().nullish() });
const deactivateResult = result.extend({ future_bookings: z.number().int().nullish() });
const rightsResult = result.extend({ anonymized: z.number().int().nullish() });
const exportResult = z.looseObject({ ok: z.boolean(), code: z.string().nullish() });
const peopleResult = result.extend({
  people: z
    .array(z.object({ id: z.uuid(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable(), bookings: z.number().int(), last_booking: z.string().nullable() }))
    .nullish(),
});
const customerCompanies = z.array(z.object({ company_id: z.uuid(), company_name: z.string(), slug: z.string(), bookings: z.number().int() }));

const claimedRow = z.object({ id: z.uuid(), channel: z.enum(['email', 'sms']), kind: z.enum(['confirmation', 'reminder', 'cancellation', 'rescheduled']), payload: z.unknown() });

const bookingByTokenResult = result.extend({
  sms: z.object({ consent: z.boolean(), has_phone: z.boolean() }).nullish(),
  booking: z
    .object({
      id: z.uuid(),
      status: z.enum(['confirmed', 'cancelled', 'rescheduled']),
      start: z.string(),
      end: z.string(),
      service: z.string(),
      employee: z.string(),
      // Solo para el servidor (cambiar la reserva): la pantalla no los muestra.
      company_id: z.uuid(),
      service_id: z.uuid(),
      employee_id: z.uuid(),
      company: z.object({ name: z.string(), slug: z.string(), phone: z.string().nullable() }),
    })
    .nullish(),
});

const bookingResult = result.extend({
  booking_id: z.uuid().nullish(),
  employee_id: z.uuid().nullish(),
  token: z.string().nullish(),
  changed: z.boolean().nullish(),
});
const slotRow = z.object({ slot_start: z.string() });

const dayRow = z.object({ day: z.string() });
const staffResult = result.extend({ staff: z.array(z.object({ id: z.uuid(), name: z.string() })).nullish() });

const publicProfileResult = result.extend({
  company_id: z.uuid().nullish(),
  horizon_days: z.number().int().nullish(),
  company: z.object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable(), whatsapp_phone: z.string().nullable() }).nullish(),
  services: z
    .array(z.object({ id: z.uuid(), name: z.string(), duration_min: z.number().int(), price_chf: z.union([z.number(), z.string()]).nullable() }))
    .nullish(),
});

const myBookingRow = z.object({
  id: z.uuid(),
  status: z.enum(['confirmed', 'cancelled', 'rescheduled']),
  period: z.string(),
  service_name: z.string(),
  employee_name: z.string(),
  company_name: z.string(),
  company_slug: z.string(),
  company_phone: z.string().nullable(),
  company_id: z.uuid(),
  service_id: z.uuid(),
  employee_id: z.uuid(),
});

export function userRpc(client: SupabaseServerClient) {
  return {
    /** Las reservas del propio usuario (por cuenta o por email verificado), no las de todo su salón. */
    async myBookings() {
      const response = await client.rpc('my_bookings');
      if (response.error) throw new Error('my_bookings falló');
      return z.array(myBookingRow).parse(response.data);
    },
    /** Derechos sobre los datos (REQ-029). El owner actúa sobre una persona de SU empresa; el cliente, sobre sus propias fichas. */
    async listCustomerPeople(companyId: string, query: string | null) {
      const response = await client.rpc('list_customer_people', { p_company: companyId, p_query: query });
      if (response.error) throw new Error('list_customer_people falló');
      return peopleResult.parse(response.data);
    },
    async exportCustomerData(companyId: string, customerId: string) {
      const response = await client.rpc('export_customer_data', { p_company: companyId, p_customer: customerId });
      if (response.error) throw new Error('export_customer_data falló');
      return exportResult.parse(response.data);
    },
    async anonymizeCustomer(companyId: string, customerId: string) {
      const response = await client.rpc('anonymize_customer', { p_company: companyId, p_customer: customerId });
      if (response.error) throw new Error('anonymize_customer falló');
      return rightsResult.parse(response.data);
    },
    async myCustomerCompanies() {
      const response = await client.rpc('my_customer_companies');
      if (response.error) throw new Error('my_customer_companies falló');
      return customerCompanies.parse(response.data);
    },
    async exportMyData(companyId: string) {
      const response = await client.rpc('export_my_data', { p_company: companyId });
      if (response.error) throw new Error('export_my_data falló');
      return exportResult.parse(response.data);
    },
    async anonymizeMyData(companyId: string) {
      const response = await client.rpc('anonymize_my_data', { p_company: companyId });
      if (response.error) throw new Error('anonymize_my_data falló');
      return rightsResult.parse(response.data);
    },
    /** Cancelación por el salón (owner o empleado asignado), sin límite de tiempo. */
    async cancelAsStaff(bookingId: string) {
      const response = await client.rpc('cancel_as_staff', { p_booking: bookingId });
      if (response.error) throw new Error('cancel_as_staff falló');
      return bookingResult.parse(response.data);
    },
    /** Reasignación a otro empleado (solo owner): encadena la reserva y conserva el enlace del cliente. */
    async reassignBooking(bookingId: string, employeeId: string) {
      const response = await client.rpc('reassign_booking', { p_booking: bookingId, p_employee: employeeId });
      if (response.error) throw new Error('reassign_booking falló');
      return bookingResult.parse(response.data);
    },
    /** Reserva por teléfono o en persona; el servidor aplica las mismas reglas que a una reserva pública. */
    async bookInternal(input: {
      companyId: string;
      serviceId: string;
      employeeId: string;
      start: string;
      name: string;
      email: string | null;
      phone: string | null;
      smsConsentDeclared: boolean;
    }) {
      const response = await client.rpc('book_internal', {
        p_company: input.companyId,
        p_service: input.serviceId,
        p_employee: input.employeeId,
        p_start: input.start,
        p_name: input.name,
        p_email: input.email,
        p_phone: input.phone,
        p_sms_consent_declared: input.smsConsentDeclared,
      });
      if (response.error) throw new Error('book_internal falló');
      return bookingResult.parse(response.data);
    },
    /** Huecos libres de un día (día local AAAA-MM-DD) para un servicio y un empleado de la empresa. */
    async availableSlots(slug: string, serviceId: string, employeeId: string, day: string) {
      const response = await client.rpc('available_slots', { p_slug: slug, p_service: serviceId, p_employee: employeeId, p_day: day });
      if (response.error) throw new Error('available_slots falló');
      return z.array(slotRow).parse(response.data);
    },
    async createStaffInvitation(companyId: string, email: string) {
      const response = await client.rpc('create_staff_invitation', { p_company: companyId, p_email: email });
      if (response.error) throw new Error('create_staff_invitation falló');
      return createInvitationResult.parse(response.data);
    },
    async deactivateEmployee(employeeId: string) {
      const response = await client.rpc('deactivate_employee', { p_employee: employeeId });
      if (response.error) throw new Error('deactivate_employee falló');
      return deactivateResult.parse(response.data);
    },
  };
}

export function serviceRpc() {
  const admin = createSupabaseAdminClient();
  return {
    async acceptCompanyInvitation(token: string, userId: string, slug: string, name: string) {
      const response = await admin.rpc('accept_company_invitation', {
        p_token: token,
        p_user: userId,
        p_slug: slug,
        p_name: name,
      });
      if (response.error) throw new Error('accept_company_invitation falló');
      return acceptCompanyResult.parse(response.data);
    },
    async acceptStaffInvitation(token: string, userId: string, displayName: string) {
      const response = await admin.rpc('accept_staff_invitation', {
        p_token: token,
        p_user: userId,
        p_display_name: displayName,
      });
      if (response.error) throw new Error('accept_staff_invitation falló');
      return acceptStaffResult.parse(response.data);
    },
    /** Reserva pública (invitado o con cuenta). La empresa viene del slug en el servidor, nunca del formulario. */
    async bookPublic(input: {
      companyId: string;
      serviceId: string;
      employeeId: string | null;
      start: string;
      name: string;
      email: string;
      phone: string | null;
      locale: string;
      smsConsent: boolean;
      userId: string | null;
      ip: string;
    }) {
      const response = await admin.rpc('book_public', {
        p_company: input.companyId,
        p_service: input.serviceId,
        p_employee: input.employeeId,
        p_start: input.start,
        p_name: input.name,
        p_email: input.email,
        p_phone: input.phone,
        p_locale: input.locale,
        p_sms_consent: input.smsConsent,
        p_user: input.userId,
        p_ip: input.ip,
      });
      if (response.error) throw new Error('book_public falló');
      return bookingResult.parse(response.data);
    },
    async cancelAsCustomer(token: string | null, userId: string | null, bookingId: string | null) {
      const response = await admin.rpc('cancel_as_customer', { p_token: token, p_user: userId, p_booking: bookingId });
      if (response.error) throw new Error('cancel_as_customer falló');
      return bookingResult.parse(response.data);
    },
    async rescheduleAsCustomer(start: string, token: string | null, userId: string | null, bookingId: string | null, employeeId: string) {
      const response = await admin.rpc('reschedule_as_customer', {
        p_new_start: start,
        p_token: token,
        p_user: userId,
        p_booking: bookingId,
        p_new_employee: employeeId,
      });
      if (response.error) throw new Error('reschedule_as_customer falló');
      return bookingResult.parse(response.data);
    },
    /** Días con al menos un hueco libre (REQ-034), como fechas locales AAAA-MM-DD. */
    async availableDays(slug: string, serviceId: string, employeeId: string | null, from: string, to: string) {
      const response = await admin.rpc('available_days', { p_slug: slug, p_service: serviceId, p_employee: employeeId, p_from: from, p_to: to });
      if (response.error) throw new Error('available_days falló');
      return z.array(dayRow).parse(response.data).map((row) => row.day);
    },
    async availableSlots(slug: string, serviceId: string, employeeId: string | null, day: string) {
      const response = await admin.rpc('available_slots', { p_slug: slug, p_service: serviceId, p_employee: employeeId, p_day: day });
      if (response.error) throw new Error('available_slots falló');
      return [...new Set(z.array(slotRow).parse(response.data).map((row) => new Date(row.slot_start).toISOString()))];
    },
    /** Lo mismo para modificar una reserva: la propia reserva no cuenta como ocupada (REQ-033). */
    async availableDaysForChange(token: string | null, userId: string | null, bookingId: string | null, employeeId: string, from: string, to: string) {
      const response = await admin.rpc('available_days_for_change', {
        p_token: token, p_user: userId, p_booking: bookingId, p_employee: employeeId, p_from: from, p_to: to,
      });
      if (response.error) throw new Error('available_days_for_change falló');
      return z.array(dayRow).parse(response.data).map((row) => row.day);
    },
    async availableSlotsForChange(token: string | null, userId: string | null, bookingId: string | null, employeeId: string, day: string) {
      const response = await admin.rpc('available_slots_for_change', {
        p_token: token, p_user: userId, p_booking: bookingId, p_employee: employeeId, p_day: day,
      });
      if (response.error) throw new Error('available_slots_for_change falló');
      return [...new Set(z.array(slotRow).parse(response.data).map((row) => new Date(row.slot_start).toISOString()))];
    },
    async getServiceStaff(slug: string, serviceId: string) {
      const response = await admin.rpc('get_service_staff', { p_slug: slug, p_service: serviceId });
      if (response.error) throw new Error('get_service_staff falló');
      return staffResult.parse(response.data).staff ?? [];
    },
    /** «Mi reserva» por enlace (token) o por cuenta (usuario + identificador). */
    async getCustomerBooking(token: string | null, userId: string | null, bookingId: string | null) {
      const response = await admin.rpc('get_customer_booking', { p_token: token, p_user: userId, p_booking: bookingId });
      if (response.error) throw new Error('get_customer_booking falló');
      return bookingByTokenResult.parse(response.data);
    },
    /** Despachador de avisos: reclama los pendientes (se vuelven a comprobar al reclamar), marca el resultado y guarda SMS simulados. */
    async claimNotifications(limit: number) {
      const response = await admin.rpc('claim_notifications', { p_limit: limit });
      if (response.error) throw new Error('claim_notifications falló');
      return z.array(claimedRow).parse(response.data);
    },
    async completeNotification(id: string, ok: boolean, error: string | null, retry: boolean) {
      const response = await admin.rpc('complete_notification', { p_id: id, p_ok: ok, p_error: error, p_retry: retry });
      if (response.error) throw new Error('complete_notification falló');
      return z.boolean().parse(response.data);
    },
    async recordSimulatedSms(outboxId: string, to: string, body: string) {
      const response = await admin.rpc('record_simulated_sms', { p_outbox: outboxId, p_to: to, p_body: body });
      if (response.error) throw new Error('record_simulated_sms falló');
      return z.boolean().parse(response.data);
    },
    async withdrawSmsConsent(token: string | null, userId: string | null, bookingId: string | null) {
      const response = await admin.rpc('withdraw_sms_consent', { p_token: token, p_user: userId, p_booking: bookingId });
      if (response.error) throw new Error('withdraw_sms_consent falló');
      return bookingResult.parse(response.data);
    },
    async getPublicProfile(slug: string) {
      const response = await admin.rpc('get_public_profile', { p_slug: slug });
      if (response.error) throw new Error('get_public_profile falló');
      return publicProfileResult.parse(response.data);
    },
    async getBookingByToken(token: string) {
      const response = await admin.rpc('get_booking_by_token', { p_token: token });
      if (response.error) throw new Error('get_booking_by_token falló');
      return bookingByTokenResult.parse(response.data);
    },
  };
}
