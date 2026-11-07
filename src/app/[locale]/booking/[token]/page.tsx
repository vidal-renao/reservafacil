import { CustomerBookingView } from '@/components/customer-booking';
import { pageLocale, type SearchParams } from '@/lib/page';

// Reserva con enlace personal (REQ-005): ver, modificar (REQ-033) y cancelar (REQ-014). El token solo da acceso a esa reserva
// y caduca al terminar la cita; un enlace caducado, manipulado o inexistente da exactamente la misma respuesta.
export const dynamic = 'force-dynamic';

export default async function BookingByTokenPage({ params, searchParams }: { params: Promise<{ locale: string; token: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { token } = await params;
  return <CustomerBookingView locale={locale} ctx={{ kind: 'token', token }} query={await searchParams} />;
}
