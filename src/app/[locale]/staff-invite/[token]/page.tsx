import { getTranslations } from 'next-intl/server';
import { acceptStaffAction } from '@/app/[locale]/actions';
import { Link } from '@/i18n/navigation';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { first, pageLocale, type SearchParams } from '@/lib/page';

export default async function StaffInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: SearchParams;
}) {
  const locale = await pageLocale(params);
  const { token } = await params;
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'staffInvite' });
  const c = await getTranslations({ locale, namespace: 'common' });
  const user = await getCurrentUser();
  const here = `/${locale}/staff-invite/${token}`;

  return (
    <>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
      {first(query.error) === 'invalid' ? (
        <p role="alert" className="notice error">
          {t('invalid')}
        </p>
      ) : null}
      {!user ? (
        <>
          <p role="status" className="notice">
            {t('needAccount')}
          </p>
          <p>
            <Link href={{ pathname: '/signup', query: { next: here } }}>{c('signup')}</Link> ·{' '}
            <Link href={{ pathname: '/login', query: { next: here } }}>{c('login')}</Link>
          </p>
        </>
      ) : !isEmailVerified(user) ? (
        <p role="status" className="notice">
          {t('needVerify')}
        </p>
      ) : (
        <form action={acceptStaffAction.bind(null, locale, token)}>
          <label>
            {t('displayName')}
            <input type="text" name="displayName" maxLength={80} autoComplete="name" />
          </label>
          <button type="submit">{t('submit')}</button>
        </form>
      )}
    </>
  );
}
