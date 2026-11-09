import { getTranslations } from 'next-intl/server';
import { resetPasswordAction } from '@/app/[locale]/actions';
import { getCurrentUser } from '@/lib/auth';
import { first, pageLocale, type SearchParams } from '@/lib/page';

export default async function ResetPasswordPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'reset' });
  const status = first(query.status);
  const user = await getCurrentUser();

  return (
    <>
      <h1>{t('title')}</h1>
      {status === 'done' ? (
        <p role="status" className="notice ok">
          {t('done')}
        </p>
      ) : !user || status === 'needLink' ? (
        <p role="alert" className="notice error">
          {t('needLink')}
        </p>
      ) : (
        <>
          {status === 'invalid' ? (
            <p role="alert" className="notice error">
              {t('invalid')}
            </p>
          ) : null}
          <p>{t('forAccount', { email: user.email ?? '' })}</p>
          <form action={resetPasswordAction.bind(null, locale)}>
            <label>
              {t('newPassword')}
              <input type="password" name="password" autoComplete="new-password" minLength={10} required />
            </label>
            <button type="submit">{t('submit')}</button>
          </form>
        </>
      )}
    </>
  );
}
