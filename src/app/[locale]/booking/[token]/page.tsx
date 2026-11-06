import { getTranslations } from 'next-intl/server';
import { formatDateTime, pageLocale } from '@/lib/page';
import { serviceRpc } from '@/lib/rpc';

// Reserva con enlace personal (REQ-005). El token solo da acceso a esa reserva y caduca al terminar la cita. Un enlace
// caducado, manipulado o inexistente da exactamente la misma respuesta. T-07 añade aquí cancelar y modificar.
export default async function BookingByTokenPage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const locale = await pageLocale(params);
  const { token } = await params;
  const t = await getTranslations({ locale, namespace: 'booking' });
  const result = await serviceRpc().getBookingByToken(token);
  const booking = result.ok ? result.booking : null;

  if (!booking) {
    return (
      <>
        <h1>{t('title')}</h1>
        <p role="alert" className="notice error">
          {t('notFound')}
        </p>
      </>
    );
  }

  return (
    <>
      <h1>{t('title')}</h1>
      <dl>
        <dt>{t('salon')}</dt>
        <dd>{booking.company.name}</dd>
        <dt>{t('service')}</dt>
        <dd>{booking.service}</dd>
        <dt>{t('employee')}</dt>
        <dd>{booking.employee}</dd>
        <dt>{t('when')}</dt>
        <dd>{formatDateTime(booking.start, locale)}</dd>
        <dt>{t('statusLabel')}</dt>
        <dd>{t(`status.${booking.status}`)}</dd>
        {booking.company.phone ? (
          <>
            <dt>{t('phone')}</dt>
            <dd>{booking.company.phone}</dd>
          </>
        ) : null}
      </dl>
    </>
  );
}
