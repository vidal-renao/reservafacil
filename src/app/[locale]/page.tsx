import { getTranslations } from 'next-intl/server';
import { pageLocale } from '@/lib/page';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: 'home' });
  return (
    <>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
    </>
  );
}
