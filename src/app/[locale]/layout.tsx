import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { APP_VERSION } from '@/lib/app-version';
import { BrandMark } from '@/components/brand-mark';
import { ServiceWorker } from '@/components/service-worker';
import { SiteHeader } from '@/components/site-header';
import { LOCALES } from '@/lib/locales';
import { pageLocale } from '@/lib/page';
import '../globals.css';

export const metadata: Metadata = {
  title: 'ReservaFácil',
  description: 'Reservas online para peluquerías.',
  icons: { apple: '/icons/icon-192.png' },
};

export const viewport: Viewport = { themeColor: '#0f5c5c' };

export function generateStaticParams(): { locale: string }[] {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: 'common' });

  return (
    <html lang={locale}>
      <body>
        <ServiceWorker />
        <NextIntlClientProvider>
          <a className="skip-link" href="#main">
            {t('skipToContent')}
          </a>
          <SiteHeader locale={locale} />
          <main id="main">{children}</main>
          <footer className="site-footer">
            <p>
              <BrandMark />
              <span>{t('copyright', { year: String(new Date().getFullYear()), version: APP_VERSION })}</span>
            </p>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
