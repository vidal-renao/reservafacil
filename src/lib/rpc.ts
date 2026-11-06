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
const bookingByTokenResult = result.extend({
  booking: z
    .object({
      id: z.uuid(),
      status: z.enum(['confirmed', 'cancelled', 'rescheduled']),
      start: z.string(),
      end: z.string(),
      service: z.string(),
      employee: z.string(),
      company: z.object({ name: z.string(), slug: z.string(), phone: z.string().nullable() }),
    })
    .nullish(),
});

const publicProfileResult = result.extend({
  company: z.object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable() }).nullish(),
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
});

export function userRpc(client: SupabaseServerClient) {
  return {
    /** Las reservas del propio usuario (por cuenta o por email verificado), no las de todo su salón. */
    async myBookings() {
      const response = await client.rpc('my_bookings');
      if (response.error) throw new Error('my_bookings falló');
      return z.array(myBookingRow).parse(response.data);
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
