import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/auth';
import { pageLocale } from '@/lib/page';

// Subnavegación del panel del salón. Todas las entradas son enlaces: lo que cada rol puede hacer lo decide cada página y
// cada acción (en el servidor y con RLS), no este menú.
export default async function DashboardLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: 'panel.nav' });
  const user = await getCurrentUser();
  return (
    <>
      {user ? (
        <nav aria-label={t('label')} className="subnav">
          <Link href="/dashboard/calendar">{t('calendar')}</Link>
          <Link href="/dashboard/schedule">{t('schedule')}</Link>
          <Link href="/dashboard/services">{t('services')}</Link>
          <Link href="/dashboard/customers">{t('customers')}</Link>
          <Link href="/dashboard/profile">{t('profile')}</Link>
          <Link href="/dashboard">{t('team')}</Link>
        </nav>
      ) : null}
      {children}
    </>
  );
}
