import { getTranslations } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { first, formatDateTime, pageLocale, type SearchParams } from '@/lib/page';
import { userRpc } from '@/lib/rpc';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// period llega como un rango de PostgreSQL: ["2027-03-01 10:00:00+00","2027-03-01 10:30:00+00")
function startOf(period: string): string {
  const match = /^\[?"?([^",)]+)/.exec(period);
  return match?.[1]?.replace(' ', 'T') ?? '';
}

export default async function AccountPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'account' });
  const b = await getTranslations({ locale, namespace: 'booking' });
  const user = await getCurrentUser();
  if (!user) return redirect({ href: { pathname: '/login', query: { next: `/${locale}/account` } }, locale });

  // Solo las reservas del propio usuario (por cuenta o por email verificado), nunca las de los clientes de su salón.
  // Una cuenta sin el email verificado no ve ninguna: la base de datos tampoco se las enseñaría (REQ-004).
  const bookings = isEmailVerified(user) ? await userRpc(await createSupabaseServerClient()).myBookings() : [];

  return (
    <>
      <h1>{t('title')}</h1>
      <p>{t('greeting', { email: user.email ?? '' })}</p>
      {!isEmailVerified(user) ? (
        <p role="alert" className="notice error">
          {t('unverified')}
        </p>
      ) : null}
      {first(query.changed) ? (
        <p role="status" className="notice ok">
          {b('changed')}
        </p>
      ) : null}
      <p>
        <Link href="/account/data" className="button secondary">{t('myData')}</Link>
      </p>
      <h2>{t('bookings')}</h2>
      {bookings.length === 0 ? (
        <p>{t('noBookings')}</p>
      ) : (
        <ul className="plain">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <span>
                {booking.company_name} · {booking.service_name} · {booking.employee_name}
              </span>
              <span>
                {formatDateTime(startOf(booking.period), locale)} · {b(`status.${booking.status}`)}
              </span>
              <Link
                href={`/account/${booking.id}`}
                aria-label={t('detailsFor', { service: booking.service_name, when: formatDateTime(startOf(booking.period), locale) })}
              >
                {t('details')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
