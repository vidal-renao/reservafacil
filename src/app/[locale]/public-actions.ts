'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { clientIp } from '@/lib/client-ip';
import { goer } from '@/lib/go';
import type { Locale } from '@/lib/locales';
import { bookPublicSchema, changeBookingSchema } from '@/lib/public-schemas';
import { kickDispatcher } from '@/lib/notifications/kick';
import { serviceRpc } from '@/lib/rpc';
import { isValidDateString, localDateOf } from '@/lib/zurich';

// Acciones del cliente (reservar, cancelar, modificar). Funcionan con funciones de servidor acotadas (solo service_role) y
// nunca escriben en tablas. La empresa sale del slug en el servidor y el usuario de la sesión: nada de eso viene del formulario.

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

/** Cómo se identifica la reserva del cliente: por el enlace personal o por su cuenta. */
export type CustomerCtx = { kind: 'token'; token: string } | { kind: 'account'; bookingId: string };

const basePath = (ctx: CustomerCtx): string => (ctx.kind === 'token' ? `/booking/${ctx.token}` : `/account/${ctx.bookingId}`);

async function identity(locale: Locale, ctx: CustomerCtx, go: ReturnType<typeof goer>): Promise<{ token: string | null; userId: string | null; bookingId: string | null }> {
  if (ctx.kind === 'token') return { token: ctx.token, userId: null, bookingId: null };
  const user = await getCurrentUser();
  if (!user) return go('/login', { next: `/${locale}/account/${ctx.bookingId}` });
  const bookingId = z.uuid().safeParse(ctx.bookingId);
  return { token: null, userId: user.id, bookingId: bookingId.success ? bookingId.data : null };
}

// --- Reservar (REQ-011) --------------------------------------------------------------------------------------------------

export async function bookPublicAction(locale: Locale, slug: string, form: FormData): Promise<void> {
  const go = goer(locale);
  const book = `/${slug}/book`;
  const context: Record<string, string> = {};
  const service = z.uuid().safeParse(field(form, 'serviceId'));
  if (service.success) context.service = service.data;
  const employee = z.union([z.literal('any'), z.uuid()]).safeParse(field(form, 'employee'));
  if (employee.success) context.employee = employee.data;

  const parsed = bookPublicSchema.safeParse({
    serviceId: field(form, 'serviceId'),
    employee: field(form, 'employee'),
    start: field(form, 'start'),
    name: field(form, 'name'),
    email: field(form, 'email'),
    phone: field(form, 'phone'),
    smsConsent: field(form, 'smsConsent') || undefined,
  });
  if (!parsed.success) return go(book, { ...context, error: 'invalid' });
  const input = parsed.data;
  const day = localDateOf(new Date(input.start));
  const again = { ...context, month: day.slice(0, 7), day };

  const rpc = serviceRpc();
  // La empresa se obtiene del slug (el de la dirección, no el del formulario).
  const profile = await rpc.getPublicProfile(slug);
  if (!profile.ok || !profile.company_id) return go(book, { ...again, error: 'unavailable' });

  const user = await getCurrentUser();
  const result = await rpc.bookPublic({
    companyId: profile.company_id,
    serviceId: input.serviceId,
    employeeId: input.employee,
    start: input.start,
    name: input.name,
    // Con sesión, el email de la reserva es el de la cuenta (la ficha conserva el de la primera reserva): un solo email por cuenta.
    email: user?.email ? user.email.trim().toLowerCase() : input.email,
    phone: input.phone,
    locale,
    smsConsent: input.smsConsent,
    userId: user?.id ?? null,
    ip: clientIp(await headers()),
  });

  if (result.ok && result.token) {
    kickDispatcher();
    return go(`/booking/${result.token}`, { new: '1' });
  }
  if (result.code === 'slot_taken') return go(book, { ...again, error: 'slotTaken' });
  if (result.code === 'rate_limited') return go(book, { ...again, error: 'rateLimited' });
  if (result.code === 'too_many_active') return go(book, { ...again, error: 'tooManyActive' });
  if (result.code === 'invalid_input') return go(book, { ...again, error: 'invalid' });
  return go(book, { ...again, error: 'unavailable' });
}

// --- Cancelar (REQ-014, REQ-015) -----------------------------------------------------------------------------------------

export async function cancelCustomerAction(locale: Locale, ctx: CustomerCtx): Promise<void> {
  const go = goer(locale);
  const base = basePath(ctx);
  const who = await identity(locale, ctx, go);
  const result = await serviceRpc().cancelAsCustomer(who.token, who.userId, who.bookingId);
  // El límite de 12 h lo aplica el servidor: aunque la página siguiera mostrando el botón, aquí se rechaza.
  if (result.ok) {
    kickDispatcher();
    return go(base, { cancelled: '1' });
  }
  if (result.code === 'too_late') return go(base, { error: 'tooLate' });
  if (result.code === 'not_modifiable') return go(base, { error: 'notModifiable' });
  return go(base, { error: 'notFound' });
}

// --- Retirar el consentimiento de SMS (REQ-021) ----------------------------------------------------------------------------

export async function withdrawSmsConsentAction(locale: Locale, ctx: CustomerCtx): Promise<void> {
  const go = goer(locale);
  const base = basePath(ctx);
  const who = await identity(locale, ctx, go);
  const result = await serviceRpc().withdrawSmsConsent(who.token, who.userId, who.bookingId);
  if (!result.ok) return go(base, { error: 'notFound' });
  return go(base, { smsWithdrawn: '1' });
}

// --- Modificar la fecha (REQ-033) ----------------------------------------------------------------------------------------

export async function changeCustomerAction(locale: Locale, ctx: CustomerCtx, form: FormData): Promise<void> {
  const go = goer(locale);
  const base = basePath(ctx);
  const change = `${base}/change`;
  const back: Record<string, string> = {};
  const employee = z.uuid().safeParse(field(form, 'employeeId'));
  if (employee.success) back.employee = employee.data;
  const month = field(form, 'month');
  const day = field(form, 'day');
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) back.month = month;
  if (isValidDateString(day)) back.day = day;

  const parsed = changeBookingSchema.safeParse({ start: field(form, 'start'), employeeId: field(form, 'employeeId') });
  if (!parsed.success) return go(change, { ...back, error: 'invalid' });

  const who = await identity(locale, ctx, go);
  const result = await serviceRpc().rescheduleAsCustomer(parsed.data.start, who.token, who.userId, who.bookingId, parsed.data.employeeId);
  if (result.ok) {
    if (result.changed === false) return go(base, { unchanged: '1' });
    kickDispatcher();
    // Tras modificar, el enlace pasa a la reserva nueva; con cuenta, el identificador cambia y se vuelve a la lista.
    return ctx.kind === 'token' ? go(base, { changed: '1' }) : go('/account', { changed: '1' });
  }
  if (result.code === 'too_late') return go(base, { error: 'tooLate' });
  if (result.code === 'not_modifiable' || result.code === 'not_found') return go(base, { error: result.code === 'not_found' ? 'notFound' : 'notModifiable' });
  if (result.code === 'slot_taken') return go(change, { ...back, error: 'slotTaken' });
  if (result.code === 'invalid_input') return go(change, { ...back, error: 'invalid' });
  return go(change, { ...back, error: 'unavailable' });
}
