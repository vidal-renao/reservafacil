import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import es from '../../../messages/es.json';
import { asLocale, type Locale } from '../locales';
import type { EmailMessage } from './index';
import { BRAND_LINE, renderEmailLayout } from './layout';

const MESSAGES = { de, en, es } as const;

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '');
}

// Mismo envoltorio que los avisos de reserva: cabecera con el salón, frase principal, botón con enlace de respaldo y marca.
// renderEmailLayout escapa el nombre del salón, el cuerpo y el enlace.
function build(locale: Locale, to: string, subject: string, company: string, body: string, cta: string, link: string): EmailMessage {
  const m = MESSAGES[locale].email;
  return {
    to,
    subject,
    text: `${body}\n\n${cta}: ${link}\n\n${BRAND_LINE}\n`,
    html: renderEmailLayout({
      lang: locale,
      title: subject,
      preheader: body,
      heading: company,
      lead: body,
      cta: { label: cta, href: link, fallbackLabel: m.linkFallback },
    }),
  };
}

export function staffInvitationEmail(locale: Locale, params: { to: string; company: string; link: string }): EmailMessage {
  const lang = asLocale(locale);
  const m = MESSAGES[lang].email;
  return build(
    lang,
    params.to,
    fill(m.staffInvite.subject, { company: params.company }),
    params.company,
    fill(m.staffInvite.body, { company: params.company }),
    m.cta,
    params.link,
  );
}

export function bookingLinkEmail(locale: Locale, params: { to: string; company: string; link: string }): EmailMessage {
  const lang = asLocale(locale);
  const m = MESSAGES[lang].email;
  return build(
    lang,
    params.to,
    fill(m.bookingLink.subject, { company: params.company }),
    params.company,
    fill(m.bookingLink.body, { company: params.company }),
    m.cta,
    params.link,
  );
}
