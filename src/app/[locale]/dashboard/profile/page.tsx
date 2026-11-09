import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { saveProfileAction } from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { Link } from '@/i18n/navigation';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { requireMembership } from '@/lib/membership';

const companyRow = z.object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable(), whatsapp_phone: z.string().nullable() });

export default async function ProfilePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/profile');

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
        <h1>{t('profile.title')}</h1>
        <p role="alert" className="notice error">
          {t('ownerOnly')}
        </p>
      </>
    );
  }

  const { data } = await m.supabase.from('companies').select('name, address, phone, whatsapp_phone').eq('id', m.companyId).maybeSingle();
  const company = companyRow.safeParse(data);
  const current = company.success ? company.data : { name: m.companyName, address: null, phone: null, whatsapp_phone: null };

  return (
    <>
      <h1>{t('profile.title')}</h1>
      <Flash locale={locale} saved={first(query.saved)} error={first(query.error)} />
      <form action={saveProfileAction.bind(null, locale)}>
        <label>
          {t('profile.name')}
          <input name="name" defaultValue={current.name} required maxLength={120} autoComplete="organization" />
        </label>
        <label>
          {t('profile.address')}
          <input name="address" defaultValue={current.address ?? ''} maxLength={200} autoComplete="off" />
        </label>
        <label>
          {t('profile.phone')}
          <input name="phone" type="tel" defaultValue={current.phone ?? ''} maxLength={40} autoComplete="tel" />
        </label>
        <label>
          {t('profile.whatsapp')}
          <input name="whatsapp" type="tel" defaultValue={current.whatsapp_phone ?? ''} maxLength={40} autoComplete="off" aria-describedby="whatsapp-hint" />
        </label>
        <p id="whatsapp-hint" className="hint">
          {t('profile.whatsappHint')}
        </p>
        <button type="submit">{t('profile.save')}</button>
      </form>
      <p>
        <Link href={`/${m.slug}`}>{t('profile.view')}</Link>
      </p>
    </>
  );
}
