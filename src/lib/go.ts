import { redirect } from '@/i18n/navigation';
import { asLocale, type Locale } from './locales';

/** Redirección que no vuelve (tipo never): así TypeScript estrecha los tipos sin aserciones. */
export type Go = (path: string, query?: Record<string, string>) => never;

export const goer =
  (locale: Locale): Go =>
  (path, query) =>
    redirect({ href: query ? { pathname: path, query } : path, locale: asLocale(locale) });
