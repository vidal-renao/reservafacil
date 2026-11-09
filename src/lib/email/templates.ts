import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import es from '../../../messages/es.json';
import { asLocale, type Locale } from '../locales';
import type { EmailMessage } from './index';

const MESSAGES = { de, en, es } as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '');
}

function build(to: string, subject: string, body: string, cta: string, link: string): EmailMessage {
  return {
    to,
    subject,
    text: `${body}\n\n${cta}: ${link}\n`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(cta)}</a></p>`,
  };
}

export function staffInvitationEmail(locale: Locale, params: { to: string; company: string; link: string }): EmailMessage {
  const m = MESSAGES[asLocale(locale)].email;
  return build(
    params.to,
    fill(m.staffInvite.subject, { company: params.company }),
    fill(m.staffInvite.body, { company: params.company }),
    m.cta,
    params.link,
  );
}

export function bookingLinkEmail(locale: Locale, params: { to: string; company: string; link: string }): EmailMessage {
  const m = MESSAGES[asLocale(locale)].email;
  return build(
    params.to,
    fill(m.bookingLink.subject, { company: params.company }),
    fill(m.bookingLink.body, { company: params.company }),
    m.cta,
    params.link,
  );
}
