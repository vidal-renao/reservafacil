import { getTranslations } from 'next-intl/server';
import { acceptCompanyAction } from '@/app/[locale]/actions';
import { Link } from '@/i18n/navigation';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { first, pageLocale, type SearchParams } from '@/lib/page';

const ERROR_KEYS = ['invalidInvitation', 'invalidSlug', 'slugTaken', 'invalidInput', 'needAccount', 'needVerify'] as const;
type ErrorKey = (typeof ERROR_KEYS)[number];
const isErrorKey = (value: string | undefined): value is ErrorKey => ERROR_KEYS.some((key) => key === value);

export default async function OnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: SearchParams;
}) {
  const locale = await pageLocale(params);
  const { token } = await params;
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'onboarding' });
  const c = await getTranslations({ locale, namespace: 'common' });
  const user = await getCurrentUser();
  const error = first(query.error);
  const here = `/${locale}/onboarding/${token}`;

  return (
    <>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
      {isErrorKey(error) && error !== 'needAccount' && error !== 'needVerify' ? (
        <p role="alert" className="notice error">
          {t(error)}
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
        <form action={acceptCompanyAction.bind(null, locale, token)}>
          <label>
            {t('companyName')}
            <input type="text" name="name" maxLength={120} required />
          </label>
          <label>
            {t('slug')}
            <input type="text" name="slug" minLength={3} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" required aria-describedby="slug-hint" />
            <span id="slug-hint" className="hint">
              {t('slugHint')}
            </span>
          </label>
          <button type="submit">{t('submit')}</button>
        </form>
      )}
    </>
  );
}
