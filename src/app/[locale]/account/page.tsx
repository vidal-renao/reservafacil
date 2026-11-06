import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { formatDateTime, pageLocale } from '@/lib/page';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const bookingRow = z.object({
  id: z.uuid(),
  status: z.enum(['confirmed', 'cancelled', 'rescheduled']),
  period: z.string(),
  services: z.object({ name: z.string() }).nullable(),
  employees: z.object({ display_name: z.string() }).nullable(),
  companies: z.object({ name: z.string() }).nullable(),
});

// period llega como un rango de PostgreSQL: ["2027-03-01 10:00:00+00","2027-03-01 10:30:00+00")
function startOf(period: string): string {
  const match = /^\[?"?([^",)]+)/.exec(period);
  return match?.[1]?.replace(' ', 'T') ?? '';
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: 'account' });
  const b = await getTranslations({ locale, namespace: 'booking' });
  const user = await getCurrentUser();
  if (!user) return redirect({ href: { pathname: '/login', query: { next: `/${locale}/account` } }, locale });

  let bookings: z.infer<typeof bookingRow>[] = [];
  // Una cuenta sin el email verificado no ve reservas: la base de datos tampoco se las enseñaría (REQ-004).
  if (isEmailVerified(user)) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from('bookings')
      .select('id, status, period, services(name), employees(display_name), companies(name)')
      .order('created_at', { ascending: false })
      .limit(50);
    bookings = z.array(bookingRow).catch([]).parse(data);
  }

  return (
    <>
      <h1>{t('title')}</h1>
      <p>{t('greeting', { email: user.email ?? '' })}</p>
      {!isEmailVerified(user) ? (
        <p role="alert" className="notice error">
          {t('unverified')}
        </p>
      ) : null}
      <h2>{t('bookings')}</h2>
      {bookings.length === 0 ? (
        <p>{t('noBookings')}</p>
      ) : (
        <ul className="plain">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <span>
                {booking.companies?.name} · {booking.services?.name} · {booking.employees?.display_name}
              </span>
              <span>
                {formatDateTime(startOf(booking.period), locale)} · {b(`status.${booking.status}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
