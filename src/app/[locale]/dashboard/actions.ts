'use server';

import { goer } from '@/lib/go';
import type { Locale } from '@/lib/locales';
import { requireMembership } from '@/lib/membership';
import { assignEmployeesSchema, idSchema, profileSchema, serviceSchema } from '@/lib/panel-schemas';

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
  const remove = m.supabase.from('employee_services').delete().eq('service_id', serviceId).eq('company_id', m.companyId);
  const { error: deleteError } = await (employeeIds.length > 0 ? remove.not('employee_id', 'in', `(${employeeIds.join(',')})`) : remove);
  if (deleteError) return go('/dashboard/services', { error: 'invalid' });
  return go('/dashboard/services', { saved: '1' });
}

export async function saveProfileAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/profile');
  if (!m?.isOwner) return go('/dashboard/profile', { error: 'notfound' });
  const parsed = profileSchema.safeParse({ name: field(form, 'name'), address: field(form, 'address'), phone: field(form, 'phone') });
  if (!parsed.success) return go('/dashboard/profile', { error: 'invalid' });
  // Solo estas tres columnas: el horizonte de reserva (D-4) no se edita desde la aplicación.
  const { data, error } = await m.supabase
    .from('companies')
    .update({ name: parsed.data.name, address: parsed.data.address, phone: parsed.data.phone })
    .eq('id', m.companyId)
    .select('id');
  if (error) return go('/dashboard/profile', { error: 'invalid' });
  if (!data || data.length === 0) return go('/dashboard/profile', { error: 'notfound' });
  return go('/dashboard/profile', { saved: '1' });
}
