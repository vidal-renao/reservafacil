import { CustomerBookingView } from '@/components/customer-booking';
import { pageLocale, type SearchParams } from '@/lib/page';

// Detalle de una reserva desde «mis reservas» (REQ-004): ver, modificar y cancelar con la cuenta.
export const dynamic = 'force-dynamic';

export default async function AccountBookingPage({ params, searchParams }: { params: Promise<{ locale: string; bookingId: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { bookingId } = await params;
  return <CustomerBookingView locale={locale} ctx={{ kind: 'account', bookingId }} query={await searchParams} />;
}
