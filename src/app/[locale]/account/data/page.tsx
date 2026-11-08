import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { anonymizeMyDataAction } from '@/app/[locale]/privacy-actions';
import { SubmitButton } from '@/components/submit-button';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { userRpc } from '@/lib/rpc';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// «Mis datos» (REQ-029): el cliente con cuenta exporta o borra (anonimiza) lo que cada salón guarda de él con su email
// verificado. Una cuenta sin el email verificado no ve nada, igual que en «mis reservas».
export default async function MyDataPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'privacy' });
  const user = await getCurrentUser();
  if (!user) return redirect({ href: { pathname: '/login', query: { next: `/${locale}/account/data` } }, locale });

  const verified = isEmailVerified(user);
  const companies = verified ? await userRpc(await createSupabaseServerClient()).myCustomerCompanies() : [];
  const confirmId = z.uuid().safeParse(first(query.confirm));
  const confirming = confirmId.success ? companies.find((company) => company.company_id === confirmId.data) : undefined;
  const error = first(query.error);

  return (
    <>
      <h1>{t('mine.title')}</h1>
      <p>{t('mine.intro')}</p>
      {first(query.done) ? (
        <p role="status" className="notice ok">
          {t('mine.done')}
        </p>
      ) : null}
      {error === 'future' || error === 'pending' || error === 'notFound' ? (
        <p role="alert" className="notice error">
          {t(`errors.${error}`)}
        </p>
      ) : null}
      {!verified ? (
        <p role="alert" className="notice error">
          {t('mine.unverified')}
        </p>
      ) : null}

      {confirming ? (
        <form action={anonymizeMyDataAction.bind(null, locale, confirming.company_id)}>
          <p role="alert" className="notice error">
            {t('mine.confirm', { company: confirming.company_name })}
          </p>
          <SubmitButton>{t('mine.confirmYes')}</SubmitButton>
          <Link href="/account/data">{t('mine.confirmNo')}</Link>
        </form>
      ) : null}

      {verified && companies.length === 0 ? <p>{t('mine.none')}</p> : null}
      <ul className="plain stack">
        {companies.map((company) => (
          <li key={company.company_id}>
            <p>
              <strong>{company.company_name}</strong> · {t('customers.bookings', { count: company.bookings })}
            </p>
            <p className="actions">
              {/* Enlace normal (no <Link>): descarga un archivo y no debe precargarse. */}
              <a className="button" href={`/${locale}/account/data/${company.company_id}/export`} aria-label={t('mine.exportFor', { company: company.company_name })}>
                {t('mine.export')}
              </a>
              <Link
                className="button secondary"
                href={{ pathname: '/account/data', query: { confirm: company.company_id } }}
                aria-label={t('mine.deleteFor', { company: company.company_name })}
              >
                {t('mine.delete')}
              </Link>
            </p>
          </li>
        ))}
      </ul>
      <p>
        <Link href="/account">{t('detail.back')}</Link>
      </p>
    </>
  );
}
