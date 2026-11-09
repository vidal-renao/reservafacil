import { getTranslations } from 'next-intl/server';
import { loginAction } from '@/app/[locale]/actions';
import { Link } from '@/i18n/navigation';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { safeNextPath } from '@/lib/safe-redirect';

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'login' });
  const c = await getTranslations({ locale, namespace: 'common' });
  const next = safeNextPath(first(query.next), '');

  return (
    <>
      <h1>{t('title')}</h1>
      {first(query.error) ? (
        <p role="alert" className="notice error">
          {t('error')}
        </p>
      ) : null}
      {first(query.confirmed) ? (
        <p role="status" className="notice ok">
          {t('confirmed')}
        </p>
      ) : null}
      {first(query.confirmedMaybe) ? (
        <p role="status" className="notice ok">
          {t('confirmedMaybe')}
        </p>
      ) : null}
      {first(query.linkError) ? (
        <p role="alert" className="notice error">
          {t('linkError')}
        </p>
      ) : null}
      <form action={loginAction.bind(null, locale)}>
        <input type="hidden" name="next" value={next} />
        <label>
          {c('email')}
          <input type="email" name="email" autoComplete="email" required />
        </label>
        <label>
          {c('password')}
          <input type="password" name="password" autoComplete="current-password" required />
        </label>
        <button type="submit">{t('submit')}</button>
      </form>
      <p>
        <Link href="/forgot-password">{t('forgot')}</Link>
      </p>
      <p>
        {t('noAccount')} <Link href={next ? { pathname: '/signup', query: { next } } : '/signup'}>{c('signup')}</Link>
      </p>
    </>
  );
}
