'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

// Un fallo inesperado nunca debe quedar en una página en blanco: mensaje traducido y una forma de continuar (NFR-004).
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations('common');
  return (
    <>
      <h1>{t('appName')}</h1>
      <p role="alert" className="notice error">
        {t('unexpectedError')}
      </p>
      <p className="actions">
        <button type="button" onClick={reset}>
          {t('tryAgain')}
        </button>
        <Link href="/">{t('backHome')}</Link>
      </p>
    </>
  );
}
