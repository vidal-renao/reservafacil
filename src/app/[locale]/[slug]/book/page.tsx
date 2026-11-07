import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { bookPublicAction } from '@/app/[locale]/public-actions';
import { SlotPicker } from '@/components/slot-picker';
import { SubmitButton } from '@/components/submit-button';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/auth';
import { canCustomerChange } from '@/lib/booking-rules';
import { first, formatDateTime, pageLocale, type SearchParams } from '@/lib/page';
import { resolvePicker } from '@/lib/picker';
import { serviceRpc } from '@/lib/rpc';
import { addDays, todayLocal } from '@/lib/zurich';
import { monthBounds } from '@/lib/calendar-grid';
import { z } from 'zod';

// Reservar (REQ-011) con el calendario de días libres (REQ-034). Pasos en la dirección (servicio, empleado, mes, día, hueco):
// se genera en cada petición para que un hueco ocupado desaparezca al recargar. La empresa sale del slug, no del formulario.
export const dynamic = 'force-dynamic';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ERRORS = ['slotTaken', 'rateLimited', 'tooManyActive', 'invalid', 'unavailable'] as const;

export default async function BookPage({ params, searchParams }: { params: Promise<{ locale: string; slug: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { slug } = await params;
  const query = await searchParams;
  if (!SLUG.test(slug) || slug.length < 3 || slug.length > 40) notFound();

  const rpc = serviceRpc();
  const profile = await rpc.getPublicProfile(slug);
  if (!profile.ok || !profile.company) notFound();
  const t = await getTranslations({ locale, namespace: 'book' });
  const p = await getTranslations({ locale, namespace: 'public' });
  const services = profile.services ?? [];
  const serviceId = z.uuid().safeParse(first(query.service));
  const service = serviceId.success ? services.find((s) => s.id === serviceId.data) : undefined;
  const errorParam = first(query.error);
  const error = ERRORS.find((e) => e === errorParam);

  const banner = (
    <>
      {error ? (
        <p role="alert" className="notice error">
          {t(`errors.${error}`)}
          {(error === 'rateLimited' || error === 'tooManyActive') && profile.company.phone ? ` ${t('callSalon', { phone: profile.company.phone })}` : ''}
        </p>
      ) : null}
    </>
  );

  if (!service) {
    return (
      <>
        <h1>{t('title')}</h1>
        <p>{profile.company.name}</p>
        {banner}
        <h2>{t('pickService')}</h2>
        <ul className="plain">
          {services.map((s) => (
            <li key={s.id}>
              <Link href={{ pathname: `/${slug}/book`, query: { service: s.id } }}>
                {s.name} · {p('minutes', { count: s.duration_min })}
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const staff = await rpc.getServiceStaff(slug, service.id);
  const today = todayLocal();
  const lastBookable = addDays(today, profile.horizon_days ?? 60);
  const state = resolvePicker(
    { employee: first(query.employee), month: first(query.month), day: first(query.day) },
    { today, lastBookable, allowAny: true, defaultEmployee: null, staffIds: staff.map((s) => s.id) },
  );
  const employeeId = state.employee === 'any' ? null : state.employee;

  const bounds = monthBounds(state.month);
  const from = bounds.first < today ? today : bounds.first;
  const to = bounds.last > lastBookable ? lastBookable : bounds.last;
  const availableDays = from <= to ? new Set(await rpc.availableDays(slug, service.id, employeeId, from, to)) : new Set<string>();
  const slots = state.day ? await rpc.availableSlots(slug, service.id, employeeId, state.day) : [];
  const requestedSlot = first(query.slot);
  const slot = requestedSlot !== undefined && slots.includes(requestedSlot) ? requestedSlot : undefined;
  const user = await getCurrentUser();

  return (
    <>
      <h1>{t('title')}</h1>
      <p>
        {profile.company.name} · {service.name} · {p('minutes', { count: service.duration_min })}
      </p>
      {banner}
      <SlotPicker
        locale={locale}
        basePath={`/${slug}/book`}
        fixed={{ service: service.id }}
        state={state}
        staff={staff}
        allowAny
        today={today}
        lastBookable={lastBookable}
        availableDays={availableDays}
        slots={slots}
        slot={slot}
      >
        {slot ? (
          <form action={bookPublicAction.bind(null, locale, slug)}>
            <h2>{t('yourDetails')}</h2>
            <input type="hidden" name="serviceId" value={service.id} />
            <input type="hidden" name="employee" value={state.employee} />
            <input type="hidden" name="start" value={slot} />
            <p>{t('selected', { when: formatDateTime(slot, locale) })}</p>
            {canCustomerChange(new Date(slot), new Date()) ? null : (
              <p className="notice error" role="note">
                {t('lateWarning')}
                {profile.company.phone ? ` ${t('callSalon', { phone: profile.company.phone })}` : ''}
              </p>
            )}
            <label>
              {t('name')}
              <input name="name" required maxLength={120} autoComplete="name" />
            </label>
            <label>
              {t('email')}
              <input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={user?.email ?? ''} readOnly={Boolean(user?.email)} />
            </label>
            <label>
              {t('phone')}
              <input name="phone" type="tel" maxLength={40} autoComplete="tel" />
            </label>
            <label className="check">
              <input type="checkbox" name="smsConsent" />
              {t('smsConsent')}
            </label>
            <SubmitButton>{t('submit')}</SubmitButton>
          </form>
        ) : null}
      </SlotPicker>
    </>
  );
}
