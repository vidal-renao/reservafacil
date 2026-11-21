import { getTranslations } from 'next-intl/server';
import { logoutAction } from '@/app/[locale]/actions';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/auth';
import type { Locale } from '@/lib/locales';
import { LocaleSwitcher } from './locale-switcher';

export async function SiteHeader({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'common' });
  const user = await getCurrentUser();
  return (
    <header className="site-header">
      <Link href="/" className="brand">{t('appName')}</Link>
      <nav aria-label={t('appName')}>
        {user ? (
          <>
            <Link href="/dashboard">{t('dashboard')}</Link>
            <Link href="/account">{t('account')}</Link>
            <form action={logoutAction.bind(null, locale)}>
              <button type="submit" className="secondary">
                {t('logout')}
              </button>
            </form>
          </>
        ) : (
          <>
            <Link href="/login">{t('login')}</Link>
            <Link href="/signup">{t('signup')}</Link>
          </>
        )}
      </nav>
      <LocaleSwitcher label={t('language')} />
    </header>
  );
}
