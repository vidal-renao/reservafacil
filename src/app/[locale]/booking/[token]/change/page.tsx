import { CustomerChangeView } from '@/components/customer-booking';
import { pageLocale, type SearchParams } from '@/lib/page';

// Modificar la fecha con el enlace personal (REQ-033).
export const dynamic = 'force-dynamic';

export default async function ChangeByTokenPage({ params, searchParams }: { params: Promise<{ locale: string; token: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { token } = await params;
  return <CustomerChangeView locale={locale} ctx={{ kind: 'token', token }} query={await searchParams} />;
}
