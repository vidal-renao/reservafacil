'use server';

import { getTranslations } from 'next-intl/server';
import { goer } from '@/lib/go';
import type { Locale } from '@/lib/locales';
import { requireMembership, type Membership } from '@/lib/membership';
import {
  absenceSchema,
  assignEmployeesSchema,
  bookInternalSchema,
  bookingIdSchema,
  idSchema,
  profileSchema,
  reassignSchema,
  scheduleSchema,
  serviceSchema,
} from '@/lib/panel-schemas';
import { presetByKey, normalizeServiceName } from '@/lib/service-presets';
import { rangeLiteral } from '@/lib/ranges';
import { schedulePrefillParams } from '@/lib/schedule-prefill';
import { kickDispatcher } from '@/lib/notifications/kick';
import { userRpc } from '@/lib/rpc';
import { isValidDateString, localDateOf } from '@/lib/zurich';
import { z } from 'zod';

// Acciones del panel del salón. Cada una vuelve a comprobar sesión, empresa y rol en el servidor: nada del formulario (ni el
// identificador de empresa ni el de empleado) se da por bueno, y toda escritura se hace con la sesión del usuario, así que RLS
// decide. Un UPDATE o DELETE bloqueado por RLS no da error sino 0 filas: por eso cada escritura pide las filas afectadas
// (.select) y trata «ninguna» como «no encontrado», nunca como éxito.

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export async function createServiceAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/services');
  if (!m?.isOwner) return go('/dashboard/services', { error: 'notfound' });
  const parsed = serviceSchema.safeParse({
    name: field(form, 'name'),
    durationMin: field(form, 'durationMin'),
    priceChf: field(form, 'priceChf'),
    active: field(form, 'active') || undefined,
  });
  if (!parsed.success) return go('/dashboard/services', { error: 'invalid' });
  const { error } = await m.supabase.from('services').insert({
    company_id: m.companyId,
    name: parsed.data.name,
    duration_min: parsed.data.durationMin,
    price_chf: parsed.data.priceChf,
    active: parsed.data.active,
  });
  return go('/dashboard/services', error ? { error: 'invalid' } : { saved: '1' });
}

// Crea varios servicios a partir del catálogo de presets (sin precio, activos). Mismo permiso que createServiceAction (solo owner,
// insert con la sesión del usuario: RLS decide) y la misma validación por fila; los nombres que ya existen se omiten.
export async function createServicesFromPresetsAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/services');
  if (!m?.isOwner) return go('/dashboard/services', { error: 'notfound' });
  const presets = [...new Set(form.getAll('presetKeys').filter((value): value is string => typeof value === 'string'))]
    .map((key) => presetByKey(key))
    .filter((preset) => preset !== undefined);
  if (presets.length === 0) return go('/dashboard/services', { error: 'invalid' });

  const t = await getTranslations({ locale, namespace: 'panel.services.presets' });
  const { data: existing, error: readError } = await m.supabase.from('services').select('name').eq('company_id', m.companyId);
  if (readError) return go('/dashboard/services', { error: 'invalid' });
  const taken = new Set((existing ?? []).map((row) => normalizeServiceName(String(row.name))));

  const rows: { company_id: string; name: string; duration_min: number; price_chf: null; active: boolean }[] = [];
  for (const preset of presets) {
    const parsed = serviceSchema.safeParse({ name: t(preset.key), durationMin: String(preset.durationMin), priceChf: '', active: 'on' });
    if (!parsed.success) return go('/dashboard/services', { error: 'invalid' });
    const normalized = normalizeServiceName(parsed.data.name);
    if (taken.has(normalized)) continue;
    taken.add(normalized);
    rows.push({ company_id: m.companyId, name: parsed.data.name, duration_min: parsed.data.durationMin, price_chf: null, active: parsed.data.active });
  }
  if (rows.length === 0) return go('/dashboard/services', { saved: '1' });
  const { error } = await m.supabase.from('services').insert(rows);
  return go('/dashboard/services', error ? { error: 'invalid' } : { saved: '1' });
}

export async function updateServiceAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/services');
  if (!m?.isOwner) return go('/dashboard/services', { error: 'notfound' });
  const id = idSchema.safeParse({ id: field(form, 'id') });
  const parsed = serviceSchema.safeParse({
    name: field(form, 'name'),
    durationMin: field(form, 'durationMin'),
    priceChf: field(form, 'priceChf'),
    active: field(form, 'active') || undefined,
  });
  if (!id.success || !parsed.success) return go('/dashboard/services', { error: 'invalid' });
  const { data, error } = await m.supabase
    .from('services')
    .update({
      name: parsed.data.name,
      duration_min: parsed.data.durationMin,
      price_chf: parsed.data.priceChf,
      active: parsed.data.active,
    })
    .eq('id', id.data.id)
    .eq('company_id', m.companyId)
    .select('id');
  if (error) return go('/dashboard/services', { error: 'invalid' });
  // RLS bloquea sin error: 0 filas significa que no existe o no es de esta empresa.
  if (!data || data.length === 0) return go('/dashboard/services', { error: 'notfound' });
  return go('/dashboard/services', { saved: '1' });
}

export async function assignEmployeesAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/services');
  if (!m?.isOwner) return go('/dashboard/services', { error: 'notfound' });
  const parsed = assignEmployeesSchema.safeParse({
    serviceId: field(form, 'serviceId'),
    employeeIds: form.getAll('employeeIds').filter((value): value is string => typeof value === 'string'),
  });
  if (!parsed.success) return go('/dashboard/services', { error: 'invalid' });
  const { serviceId, employeeIds } = parsed.data;

  // El servicio debe ser de esta empresa (RLS filtra, pero se comprueba para distinguir «no existe» de un fallo).
  const { data: service } = await m.supabase.from('services').select('id').eq('id', serviceId).eq('company_id', m.companyId).maybeSingle();
  if (!service) return go('/dashboard/services', { error: 'notfound' });

  // Primero se añaden los que faltan y después se quitan los que sobran: si algo falla a medias, el servicio nunca se queda
  // sin empleados por haber borrado antes de insertar.
  if (employeeIds.length > 0) {
    const { error } = await m.supabase
      .from('employee_services')
      .upsert(
        employeeIds.map((employeeId) => ({ company_id: m.companyId, employee_id: employeeId, service_id: serviceId })),
        { onConflict: 'employee_id,service_id', ignoreDuplicates: true },
      );
    if (error) return go('/dashboard/services', { error: 'invalid' });
  }
  // Solo se quitan asignaciones de empleados activos (los que muestra la pantalla): las de un empleado dado de baja se
  // conservan, para que reactivarlo no le haga perder sus servicios sin que nadie lo haya pedido.
  const { data: activeRows } = await m.supabase.from('employees').select('id').eq('company_id', m.companyId).eq('active', true);
  const checked = new Set(employeeIds);
  const toRemove = z
    .array(z.object({ id: z.uuid() }))
    .catch([])
    .parse(activeRows)
    .map((row) => row.id)
    .filter((id) => !checked.has(id));
  if (toRemove.length > 0) {
    const { error: deleteError } = await m.supabase
      .from('employee_services')
      .delete()
      .eq('service_id', serviceId)
      .eq('company_id', m.companyId)
      .in('employee_id', toRemove);
    if (deleteError) return go('/dashboard/services', { error: 'invalid' });
  }
  return go('/dashboard/services', { saved: '1' });
}

export async function saveProfileAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/profile');
  if (!m?.isOwner) return go('/dashboard/profile', { error: 'notfound' });
  const parsed = profileSchema.safeParse({ name: field(form, 'name'), address: field(form, 'address'), phone: field(form, 'phone'), whatsapp: field(form, 'whatsapp') });
  if (!parsed.success) return go('/dashboard/profile', { error: 'invalid' });
  // Solo estas columnas: el horizonte de reserva (D-4) no se edita desde la aplicación.
  const { data, error } = await m.supabase
    .from('companies')
    .update({ name: parsed.data.name, address: parsed.data.address, phone: parsed.data.phone, whatsapp_phone: parsed.data.whatsapp })
    .eq('id', m.companyId)
    .select('id');
  if (error) return go('/dashboard/profile', { error: 'invalid' });
  if (!data || data.length === 0) return go('/dashboard/profile', { error: 'notfound' });
  return go('/dashboard/profile', { saved: '1' });
}

// --- Horarios y ausencias (REQ-008) --------------------------------------------------------------------------------

const SCHEDULE = '/dashboard/schedule';

/** El owner gestiona a cualquiera de su empresa; un empleado, solo su propia ficha. RLS lo vuelve a exigir. */
async function mayManage(m: Membership, employeeId: string): Promise<boolean> {
  if (!m.isOwner) return m.myEmployeeId === employeeId;
  const { data } = await m.supabase.from('employees').select('id').eq('id', employeeId).eq('company_id', m.companyId).maybeSingle();
  return Boolean(data);
}

const employeeParam = (form: FormData): Record<string, string> => {
  const parsed = z.uuid().safeParse(field(form, 'employeeId'));
  return parsed.success ? { employee: parsed.data } : {};
};

export async function addScheduleAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, SCHEDULE);
  if (!m) return go(SCHEDULE, { error: 'notfound' });
  const back = employeeParam(form);
  const parsed = scheduleSchema.safeParse({
    employeeId: field(form, 'employeeId'),
    weekdays: form.getAll('weekday'),
    start: field(form, 'start'),
    end: field(form, 'end'),
  });
  if (!parsed.success) return go(SCHEDULE, { ...back, error: 'invalid' });
  // El formulario vuelve con los días y horas enviados (ya validados) para no volver a «Montag» y «12:00» tras guardar.
  const kept = { ...back, ...schedulePrefillParams(parsed.data) };
  if (!(await mayManage(m, parsed.data.employeeId))) return go(SCHEDULE, { ...kept, error: 'notfound' });
  // Una sola inserción con todas las filas: es una única sentencia, así que o se guardan todos los días o ninguno.
  const { error } = await m.supabase.from('weekly_schedules').insert(
    parsed.data.weekdays.map((weekday) => ({
      company_id: m.companyId,
      employee_id: parsed.data.employeeId,
      weekday,
      start_min: parsed.data.startMin,
      end_min: parsed.data.endMin,
    })),
  );
  // 23P01: restricción EXCLUDE (tramo solapado). 42501 / 23503: RLS o empleado de otra empresa.
  if (error?.code === '23P01') return go(SCHEDULE, { ...kept, error: 'overlap' });
  if (error?.code === '42501' || error?.code === '23503') return go(SCHEDULE, { ...kept, error: 'notfound' });
  if (error) return go(SCHEDULE, { ...kept, error: 'invalid' });
  return go(SCHEDULE, { ...kept, saved: '1' });
}

export async function deleteScheduleAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, SCHEDULE);
  if (!m) return go(SCHEDULE, { error: 'notfound' });
  const back = employeeParam(form);
  const id = idSchema.safeParse({ id: field(form, 'id') });
  if (!id.success) return go(SCHEDULE, { ...back, error: 'invalid' });
  const { data, error } = await m.supabase.from('weekly_schedules').delete().eq('id', id.data.id).eq('company_id', m.companyId).select('id');
  if (error) return go(SCHEDULE, { ...back, error: 'invalid' });
  // RLS bloquea sin error: 0 filas = no existe o no es tuyo.
  if (!data || data.length === 0) return go(SCHEDULE, { ...back, error: 'notfound' });
  return go(SCHEDULE, { ...back, saved: '1' });
}

export async function addAbsenceAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, SCHEDULE);
  if (!m) return go(SCHEDULE, { error: 'notfound' });
  const back = employeeParam(form);
  const parsed = absenceSchema.safeParse({
    employeeId: field(form, 'employeeId'),
    fromDate: field(form, 'fromDate'),
    fromTime: field(form, 'fromTime'),
    toDate: field(form, 'toDate'),
    toTime: field(form, 'toTime'),
  });
  if (!parsed.success) return go(SCHEDULE, { ...back, error: 'invalid' });
  const { employeeId, from, to } = parsed.data;
  if (!(await mayManage(m, employeeId))) return go(SCHEDULE, { ...back, error: 'notfound' });

  const period = rangeLiteral(from, to);
  const { error } = await m.supabase.from('absences').insert({ company_id: m.companyId, employee_id: employeeId, period });
  if (error?.code === '42501' || error?.code === '23503') return go(SCHEDULE, { ...back, error: 'notfound' });
  if (error) return go(SCHEDULE, { ...back, error: 'invalid' });

  // La ausencia no cancela nada sola: se cuenta cuántas reservas activas caen dentro y se avisa a quien la registra.
  const { count, error: countError } = await m.supabase
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('employee_id', employeeId)
    .eq('status', 'confirmed')
    .overlaps('period', period);
  // Si la comprobación falla, se dice: callar equivaldría a «no hay reservas afectadas».
  if (countError || count === null) return go(SCHEDULE, { ...back, error: 'check' });
  return go(SCHEDULE, count > 0 ? { ...back, affected: String(count) } : { ...back, saved: '1' });
}

export async function deleteAbsenceAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, SCHEDULE);
  if (!m) return go(SCHEDULE, { error: 'notfound' });
  const back = employeeParam(form);
  const id = idSchema.safeParse({ id: field(form, 'id') });
  if (!id.success) return go(SCHEDULE, { ...back, error: 'invalid' });
  const { data, error } = await m.supabase.from('absences').delete().eq('id', id.data.id).eq('company_id', m.companyId).select('id');
  if (error) return go(SCHEDULE, { ...back, error: 'invalid' });
  if (!data || data.length === 0) return go(SCHEDULE, { ...back, error: 'notfound' });
  return go(SCHEDULE, { ...back, saved: '1' });
}

// --- Calendario: cancelar, reasignar y reservar por teléfono (REQ-013, REQ-016, REQ-030) --------------------------------

const CALENDAR = '/dashboard/calendar';

/** Vuelve a la misma vista del calendario. Solo se aceptan valores conocidos: nada del formulario se refleja sin validar. */
function calendarBack(form: FormData): Record<string, string> {
  const back: Record<string, string> = {};
  const view = field(form, 'view');
  if (view === 'day' || view === 'week' || view === 'upcoming') back.view = view;
  const date = field(form, 'date');
  if (isValidDateString(date)) back.date = date;
  const employee = z.uuid().safeParse(field(form, 'employee'));
  if (employee.success) back.employee = employee.data;
  return back;
}

export async function cancelBookingAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, CALENDAR);
  const back = calendarBack(form);
  if (!m) return go(CALENDAR, { ...back, error: 'notfound' });
  const id = bookingIdSchema.safeParse({ bookingId: field(form, 'bookingId') });
  if (!id.success) return go(CALENDAR, { ...back, error: 'invalid' });
  const result = await userRpc(m.supabase).cancelAsStaff(id.data.bookingId);
  if (!result.ok) {
    if (result.code === 'not_modifiable') return go(CALENDAR, { ...back, error: 'notModifiable' });
    return go(CALENDAR, { ...back, error: result.code === 'invalid_input' ? 'invalid' : 'notfound' });
  }
  // El aviso al cliente (REQ-016) se encola con la cancelación y se envía enseguida; la pantalla dice por qué canales.
  kickDispatcher();
  return go(CALENDAR, { ...back, cancelled: id.data.bookingId });
}

export async function reassignBookingAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, CALENDAR);
  const back = calendarBack(form);
  if (!m) return go(CALENDAR, { ...back, error: 'notfound' });
  const parsed = reassignSchema.safeParse({ bookingId: field(form, 'bookingId'), employeeId: field(form, 'newEmployeeId') });
  if (!parsed.success) return go(CALENDAR, { ...back, error: 'invalid' });
  const result = await userRpc(m.supabase).reassignBooking(parsed.data.bookingId, parsed.data.employeeId);
  if (result.ok) {
    kickDispatcher();
    return go(CALENDAR, { ...back, reassigned: '1' });
  }
  if (result.code === 'slot_taken') return go(CALENDAR, { ...back, reassign: 'slotTaken' });
  if (result.code === 'absent') return go(CALENDAR, { ...back, reassign: 'absent' });
  if (result.code === 'not_found' || result.code === 'forbidden') return go(CALENDAR, { ...back, error: 'notfound' });
  if (result.code === 'not_modifiable') return go(CALENDAR, { ...back, error: 'notModifiable' });
  return go(CALENDAR, { ...back, reassign: 'cannot' });
}

export async function bookInternalAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const NEW = '/dashboard/calendar/new';
  const m = await requireMembership(locale, NEW);
  const context: Record<string, string> = {};
  const service = z.uuid().safeParse(field(form, 'serviceId'));
  const employee = z.uuid().safeParse(field(form, 'employeeId'));
  const date = field(form, 'date');
  if (service.success) context.service = service.data;
  if (employee.success) context.employee = employee.data;
  if (isValidDateString(date)) context.date = date;
  if (!m) return go(NEW, { ...context, error: 'notfound' });

  const parsed = bookInternalSchema.safeParse({
    serviceId: field(form, 'serviceId'),
    employeeId: field(form, 'employeeId'),
    start: field(form, 'start'),
    name: field(form, 'name'),
    email: field(form, 'email'),
    phone: field(form, 'phone'),
    smsConsentDeclared: field(form, 'smsConsentDeclared') || undefined,
  });
  if (!parsed.success) return go(NEW, { ...context, error: 'invalid' });

  // La empresa es la de la sesión, nunca la del formulario. Un empleado solo reserva para sí mismo: lo exige la función.
  const result = await userRpc(m.supabase).bookInternal({ companyId: m.companyId, ...parsed.data });
  if (result.ok) {
    kickDispatcher();
    return go(CALENDAR, { view: 'day', date: localDateOf(new Date(parsed.data.start)), booked: '1' });
  }
  if (result.code === 'slot_taken') return go(NEW, { ...context, error: 'slotTaken' });
  if (result.code === 'invalid_input') return go(NEW, { ...context, error: 'invalid' });
  if (result.code === 'forbidden' || result.code === 'not_found') return go(NEW, { ...context, error: 'notfound' });
  return go(NEW, { ...context, error: 'unavailable' });
}
