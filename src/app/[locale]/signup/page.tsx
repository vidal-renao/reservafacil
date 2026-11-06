import { getTranslations } from 'next-intl/server';
import { signupAction } from '@/app/[locale]/actions';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { safeNextPath } from '@/lib/safe-redirect';

export default async function SignupPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'signup' });
  const c = await getTranslations({ locale, namespace: 'common' });
  const status = first(query.status);
  const next = safeNextPath(first(query.next), '');

  return (
    <>
      <h1>{t('title')}</h1>
      {status === 'check' ? (
        <p role="status" className="notice ok">
          {t('checkEmail')}
        </p>
      ) : (
        <>
          {status === 'invalid' ? (
            <p role="alert" className="notice error">
              {t('invalid')}
            </p>
          ) : null}
          {status === 'error' ? (
            <p role="alert" className="notice error">
              {c('genericError')}
            </p>
          ) : null}
          <form action={signupAction.bind(null, locale)}>
            <input type="hidden" name="next" value={next} />
            <label>
              {t('name')}
              <input type="text" name="name" autoComplete="name" maxLength={120} />
            </label>
            <label>
              {c('email')}
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <label>
              {c('password')}
              <input type="password" name="password" autoComplete="new-password" minLength={10} required aria-describedby="pw-hint" />
              <span id="pw-hint" className="hint">
                {t('passwordHint')}
              </span>
            </label>
            <button type="submit">{t('submit')}</button>
          </form>
        </>
      )}
    </>
  );
}
