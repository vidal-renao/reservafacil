import { CustomerChangeView } from '@/components/customer-booking';
import { pageLocale, type SearchParams } from '@/lib/page';

// Modificar la fecha desde la cuenta (REQ-033).
export const dynamic = 'force-dynamic';

export default async function AccountChangePage({ params, searchParams }: { params: Promise<{ locale: string; bookingId: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { bookingId } = await params;
  return <CustomerChangeView locale={locale} ctx={{ kind: 'account', bookingId }} query={await searchParams} />;
}
