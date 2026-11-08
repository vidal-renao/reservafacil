import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireMembership } from '@/lib/membership';
import { first, formatDateTime, pageLocale, type SearchParams } from '@/lib/page';
import { userRpc } from '@/lib/rpc';

// Personas de la empresa (solo el owner): las fichas del mismo email, teléfono o cuenta se agrupan. Desde aquí se exportan y se
// anonimizan los datos de una persona (REQ-029).
export const dynamic = 'force-dynamic';

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'privacy.customers' });
  const p = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/customers');

  if (!m) {
    return (
      <p role="status" className="notice error">
        {d('noCompany')}
      </p>
    );
  }
  if (!m.isOwner) {
    return (
      <>
        <h1>{t('title')}</h1>
        <p role="alert" className="notice error">
          {p('ownerOnly')}
        </p>
      </>
    );
  }

  const q = (first(query.q) ?? '').slice(0, 100);
  const result = await userRpc(m.supabase).listCustomerPeople(m.companyId, q === '' ? null : q);
  const people = result.ok ? (result.people ?? []) : [];
  const error = first(query.error);

  return (
    <>
      <h1>{t('title')}</h1>
      {first(query.anonymized) ? (
        <p role="status" className="notice ok">
          {t('anonymized')}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="notice error">
          {p('notFound')}
        </p>
      ) : null}
      <form method="get" action={`/${locale}/dashboard/customers`}>
        <label>
          {t('search')}
          <input name="q" defaultValue={q} maxLength={100} autoComplete="off" />
        </label>
        <span className="hint">{t('searchHint')}</span>
        <button type="submit" className="secondary">
          {t('searchSubmit')}
        </button>
      </form>

      {people.length === 0 ? <p>{t('none')}</p> : null}
      <ul className="plain stack" aria-label={t('list')}>
        {people.map((person) => (
          <li key={person.id}>
            <p>
              <strong>{person.name}</strong>
              {person.email ? ` · ${person.email}` : ''}
              {person.phone ? ` · ${person.phone}` : ''}
            </p>
            <p className="hint">
              {t('bookings', { count: person.bookings })}
              {person.last_booking ? ` · ${formatDateTime(person.last_booking, locale)}` : ''}
            </p>
            <p>
              <Link href={`/dashboard/customers/${person.id}`} aria-label={t('detailsFor', { name: person.name })}>
                {t('details')}
              </Link>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
