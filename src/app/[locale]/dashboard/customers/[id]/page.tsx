import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { anonymizeCustomerAction } from '@/app/[locale]/privacy-actions';
import { SubmitButton } from '@/components/submit-button';
import { Link } from '@/i18n/navigation';
import { requireMembership } from '@/lib/membership';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { userRpc } from '@/lib/rpc';

export const dynamic = 'force-dynamic';

const customerRow = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  sms_consent: z.boolean(),
  anonymized_at: z.string().nullable(),
});

// Datos de una persona del salón (solo el owner): exportar y anonimizar con confirmación (REQ-029). Ver los datos aquí NO
// cuenta como exportarlos; la exportación (y su registro en la auditoría) es la descarga.
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const { id } = await params;
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'privacy' });
  const p = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, `/dashboard/customers/${id}`);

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
        <h1>{t('detail.title')}</h1>
        <p role="alert" className="notice error">
          {p('ownerOnly')}
        </p>
      </>
    );
  }

  const uuid = z.uuid().safeParse(id);
  const { data } = uuid.success
    ? await m.supabase.from('customers').select('id, name, email, phone, sms_consent, anonymized_at').eq('id', uuid.data).eq('company_id', m.companyId).maybeSingle()
    : { data: null };
  const customer = customerRow.safeParse(data);
  if (!customer.success) {
    return (
      <>
        <h1>{t('detail.title')}</h1>
        <p role="alert" className="notice error">
          {t('errors.notFound')}
        </p>
        <Link href="/dashboard/customers">{t('detail.back')}</Link>
      </>
    );
  }

  const people = await userRpc(m.supabase).listCustomerPeople(m.companyId, null);
  const person = (people.people ?? []).find((entry) => entry.id === customer.data.id);
  const error = first(query.error);
  const confirming = first(query.confirm) === 'anonymize' && customer.data.anonymized_at === null;

  return (
    <>
      <h1>{t('detail.title')}</h1>
      {error === 'future' || error === 'pending' ? (
        <p role="alert" className="notice error">
          {t(`errors.${error}`)}
        </p>
      ) : null}
      <dl>
        <dt>{t('detail.name')}</dt>
        <dd>{customer.data.anonymized_at ? p('calendar.deletedCustomer') : customer.data.name}</dd>
        <dt>{t('detail.email')}</dt>
        <dd>{customer.data.email ?? '–'}</dd>
        <dt>{t('detail.phone')}</dt>
        <dd>{customer.data.phone ?? '–'}</dd>
        <dt>{t('detail.consent')}</dt>
        <dd>{customer.data.sms_consent ? t('detail.yes') : t('detail.no')}</dd>
        {person ? (
          <>
            <dt>{t('detail.bookings')}</dt>
            <dd>{person.bookings}</dd>
          </>
        ) : null}
      </dl>

      {customer.data.anonymized_at !== null ? <p className="notice">{t('detail.alreadyAnonymized')}</p> : null}

      {confirming ? (
        <form action={anonymizeCustomerAction.bind(null, locale, customer.data.id)}>
          <p role="alert" className="notice error">
            {t('detail.confirm')}
          </p>
          <SubmitButton>{t('detail.confirmYes')}</SubmitButton>
          <Link href={`/dashboard/customers/${customer.data.id}`}>{t('detail.confirmNo')}</Link>
        </form>
      ) : customer.data.anonymized_at === null ? (
        <p className="actions">
          {/* Enlace normal (no <Link>): descarga un archivo y no debe precargarse. */}
          <a className="button" href={`/${locale}/dashboard/customers/${customer.data.id}/export`}>
            {t('detail.export')}
          </a>
          <Link className="button secondary" href={{ pathname: `/dashboard/customers/${customer.data.id}`, query: { confirm: 'anonymize' } }}>
            {t('detail.anonymize')}
          </Link>
        </p>
      ) : null}
      <p>
        <Link href="/dashboard/customers">{t('detail.back')}</Link>
      </p>
    </>
  );
}
