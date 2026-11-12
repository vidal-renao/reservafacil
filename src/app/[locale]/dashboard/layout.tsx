import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { DashboardNav, type DashboardNavEntry } from '@/components/dashboard-nav';
import { getCurrentUser } from '@/lib/auth';
import { pageLocale } from '@/lib/page';

// Subnavegación del panel del salón. Todas las entradas son enlaces: lo que cada rol puede hacer lo decide cada página y
// cada acción (en el servidor y con RLS), no este menú.
export default async function DashboardLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: 'panel.nav' });
  const user = await getCurrentUser();
  // Una entrada por línea: para añadir una sección (p. ej. «Avisos», con `badge`) basta con una línea más.
  const entries: DashboardNavEntry[] = [
    { href: '/dashboard/calendar', label: t('calendar') },
    { href: '/dashboard/schedule', label: t('schedule') },
    { href: '/dashboard/services', label: t('services') },
    { href: '/dashboard/customers', label: t('customers') },
    { href: '/dashboard/profile', label: t('profile') },
    { href: '/dashboard', label: t('team') },
  ];
  return (
    <div className="panel-shell">
      {user ? <DashboardNav label={t('label')} entries={entries} /> : null}
      <div className="panel-content">{children}</div>
    </div>
  );
}
