import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/lib/locales';

/** Aviso de resultado de una acción del panel, a partir de los parámetros de la dirección (?saved=1, ?error=…). */
export async function Flash({ locale, saved, error }: { locale: Locale; saved?: string | undefined; error?: string | undefined }) {
  const t = await getTranslations({ locale, namespace: 'panel' });
  return (
    <>
      {saved ? (
        <p role="status" className="notice ok">
          {t('saved')}
        </p>
      ) : null}
      {error === 'invalid' ? (
        <p role="alert" className="notice error">
          {t('invalid')}
        </p>
      ) : null}
      {error === 'notfound' ? (
        <p role="alert" className="notice error">
          {t('notFound')}
        </p>
      ) : null}
    </>
  );
}
