'use client';

import { Link, usePathname } from '@/i18n/navigation';

export type DashboardNavEntry = { href: string; label: string; badge?: number };

// `/dashboard` (Equipo) solo coincide exactamente; el resto, por prefijo (`/dashboard/calendar/new` marca Calendario).
function isActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardNav({ label, entries }: { label: string; entries: DashboardNavEntry[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="panel-nav">
      {entries.map((entry) => (
        <Link key={entry.href} href={entry.href} aria-current={isActive(pathname, entry.href) ? 'page' : undefined}>
          {entry.label}
          {entry.badge ? <span className="panel-nav-badge">{entry.badge}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
