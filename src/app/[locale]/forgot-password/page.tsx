import { getTranslations } from 'next-intl/server';
import { forgotPasswordAction } from '@/app/[locale]/actions';
import { first, pageLocale, type SearchParams } from '@/lib/page';

export default async function ForgotPasswordPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'forgot' });
  const c = await getTranslations({ locale, namespace: 'common' });

  return (
    <>
      <h1>{t('title')}</h1>
      {first(query.status) === 'requested' ? (
        <p role="status" className="notice ok">
          {t('requested')}
        </p>
      ) : (
        <form action={forgotPasswordAction.bind(null, locale)}>
          <label>
            {c('email')}
            <input type="email" name="email" autoComplete="email" required />
          </label>
          <button type="submit">{t('submit')}</button>
        </form>
      )}
    </>
  );
}
