import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { bookInternalAction } from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { requireMembership } from '@/lib/membership';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { userRpc } from '@/lib/rpc';
import { isValidDateString, todayLocal } from '@/lib/zurich';

const serviceRow = z.object({ id: z.uuid(), name: z.string(), duration_min: z.number().int() });
const employeeRow = z.object({ id: z.uuid(), display_name: z.string() });

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Zurich' });

// Reserva por teléfono o en persona (REQ-013). La persona elige un hueco de los que ofrece el servidor: la pantalla nunca
// construye una hora por su cuenta, y al confirmar el servidor revalida todo (huecos, servicio, empleado, permisos).
export default async function NewBookingPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/calendar/new');

  if (!m) {
    return (
      <p role="status" className="notice error">
        {d('noCompany')}
      </p>
    );
  }

  const [servicesResult, employeesResult] = await Promise.all([
    m.supabase.from('services').select('id, name, duration_min').eq('company_id', m.companyId).eq('active', true).order('name'),
    m.supabase.from('employees').select('id, display_name').eq('company_id', m.companyId).eq('active', true).order('sort_order').order('display_name'),
  ]);
  const services = z.array(serviceRow).catch([]).parse(servicesResult.data);
  const all = z.array(employeeRow).catch([]).parse(employeesResult.data);
  // Un empleado solo reserva para sí mismo (la función del servidor lo exige además).
  const employees = m.isOwner ? all : all.filter((e) => e.id === m.myEmployeeId);

  const service = services.find((s) => s.id === first(query.service));
  const employee = m.isOwner ? employees.find((e) => e.id === first(query.employee)) : employees[0];
  const requestedDate = first(query.date);
  const date = requestedDate && isValidDateString(requestedDate) ? requestedDate : todayLocal();
  const ready = Boolean(service && employee && requestedDate && isValidDateString(requestedDate));

  const slots =
    service && employee && ready
      ? [...new Set((await userRpc(m.supabase).availableSlots(m.slug, service.id, employee.id, date)).map((slot) => new Date(slot.slot_start).toISOString()))]
      : [];

  const error = first(query.error);

  return (
    <>
      <h1>{t('newBooking.title')}</h1>
      <Flash locale={locale} saved={undefined} error={error === 'invalid' || error === 'notfound' ? error : undefined} />
      {error === 'slotTaken' ? (
        <p role="alert" className="notice error">
          {t('newBooking.slotTaken')}
        </p>
      ) : null}
      {error === 'unavailable' ? (
        <p role="alert" className="notice error">
          {t('newBooking.unavailable')}
        </p>
      ) : null}

      {services.length === 0 ? (
        <p>{t('newBooking.noServices')}</p>
      ) : (
        <form method="get" action={`/${locale}/dashboard/calendar/new`}>
          <label>
            {t('newBooking.service')}
            <select name="service" defaultValue={service?.id ?? ''} required>
              <option value="" disabled>
                –
              </option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {m.isOwner ? (
            <label>
              {t('newBooking.employee')}
              <select name="employee" defaultValue={employee?.id ?? ''} required>
                <option value="" disabled>
                  –
                </option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.display_name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="employee" value={employee?.id ?? ''} />
          )}
          <label>
            {t('newBooking.date')}
            <input type="date" name="date" defaultValue={date} required />
          </label>
          <button type="submit" className="secondary">
            {t('newBooking.showSlots')}
          </button>
        </form>
      )}

      {!ready ? <p className="hint">{t('newBooking.choose')}</p> : null}

      {ready && service && employee ? (
        slots.length === 0 ? (
          <p>{t('newBooking.noSlots')}</p>
        ) : (
          <form action={bookInternalAction.bind(null, locale)}>
            <input type="hidden" name="serviceId" value={service.id} />
            <input type="hidden" name="employeeId" value={employee.id} />
            <input type="hidden" name="date" value={date} />
            <fieldset>
              <legend>{t('newBooking.slots')}</legend>
              {slots.map((slot, index) => (
                <label key={slot} className="check">
                  <input type="radio" name="start" value={slot} required={index === 0} />
                  {timeFormat.format(new Date(slot))}
                </label>
              ))}
            </fieldset>
            <label>
              {t('newBooking.name')}
              <input name="name" required maxLength={120} autoComplete="off" />
            </label>
            <label>
              {t('newBooking.email')}
              <input name="email" type="email" maxLength={254} autoComplete="off" />
            </label>
            <label>
              {t('newBooking.phone')}
              <input name="phone" type="tel" maxLength={40} autoComplete="off" />
            </label>
            <label className="check">
              <input type="checkbox" name="smsConsentDeclared" />
              {t('newBooking.consent')}
            </label>
            <span className="hint">{t('newBooking.consentHint')}</span>
            <button type="submit">{t('newBooking.submit')}</button>
          </form>
        )
      ) : null}
    </>
  );
}
