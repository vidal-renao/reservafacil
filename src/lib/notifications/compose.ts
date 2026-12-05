import { z } from 'zod';
import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import es from '../../../messages/es.json';
import type { EmailMessage } from '../email';
import { BRAND_LINE, escapeHtml, renderEmailLayout } from '../email/layout';
import { formatDateTime } from '../format';
import { asLocale, LOCALES, type Locale } from '../locales';

// Redacta los avisos (email y SMS) en el idioma del cliente a partir de lo que devuelve claim_notifications. Todo texto que
// viene de la base de datos (nombre del salón, servicio, empleado) se escapa en el HTML.

const MESSAGES = { de, en, es } as const;

export const payloadSchema = z.object({
  to: z.string().min(1),
  locale: z.enum(LOCALES),
  service: z.string(),
  employee: z.string(),
  start: z.string(),
  end: z.string(),
  link_token: z.string().nullable(),
  company: z.object({ name: z.string(), phone: z.string().nullable() }),
});
export type NotificationPayload = z.infer<typeof payloadSchema>;
export type NotificationKind = 'confirmation' | 'rescheduled' | 'cancellation' | 'reminder';

// Los valores vienen de la base de datos (nombre del salón, servicio…): se compactan los espacios y saltos de línea, que no
// tienen sentido en un asunto ni en un SMS (y en una cabecera de correo serían un riesgo).
const single = (value: string): string => value.replace(/\s+/g, ' ').trim();
const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (_match, key: string) => single(values[key] ?? ''));

/** Longitud máxima de un SMS: varios segmentos cuestan con un proveedor real. */
export const SMS_MAX_LENGTH = 320;

/** Fecha y hora legibles en Europe/Zurich (24 h): «06.11.2026 13:00». */
export function formatWhen(iso: string, locale: Locale): string {
  return formatDateTime(iso, locale);
}

export function bookingLink(appUrl: string, locale: Locale, token: string): string {
  return `${appUrl.replace(/\/+$/, '')}/${asLocale(locale)}/booking/${encodeURIComponent(token)}`;
}

export function composeEmail(kind: Exclude<NotificationKind, 'reminder'>, payload: NotificationPayload, appUrl: string): EmailMessage {
  const m = MESSAGES[payload.locale].notify.email;
  const texts = m[kind];
  const values = { company: payload.company.name, service: payload.service, employee: payload.employee, when: formatWhen(payload.start, payload.locale) };
  const details: [string, string][] = [
    [m.detailsService, payload.service],
    [m.detailsEmployee, payload.employee],
    [m.detailsWhen, values.when],
  ];
  if (payload.company.phone) details.push([m.detailsPhone, payload.company.phone]);
  const link = payload.link_token ? bookingLink(appUrl, payload.locale, payload.link_token) : null;

  const intro = fill(texts.intro, values);
  const subject = fill(texts.subject, values);
  const text = [intro, '', ...details.map(([label, value]) => `${label}: ${value}`), ...(link ? ['', `${m.ctaManage}: ${link}`] : []), '', BRAND_LINE].join('\n');
  // renderEmailLayout escapa todo lo que recibe (nombre del salón, servicio, empleado, teléfono, enlace).
  const html = renderEmailLayout({
    lang: payload.locale,
    title: subject,
    preheader: intro,
    heading: single(payload.company.name),
    lead: intro,
    details,
    cta: link ? { label: m.ctaManage, href: link, fallbackLabel: m.linkFallback } : null,
    footer: payload.company.phone ? [`${m.detailsPhone}: ${payload.company.phone}`] : [],
  });
  return { to: payload.to, subject, text, html };
}

export function composeSms(kind: NotificationKind, payload: NotificationPayload): string {
  const m = MESSAGES[payload.locale].notify.sms;
  const values = { company: payload.company.name, service: payload.service, employee: payload.employee, when: formatWhen(payload.start, payload.locale) };
  const body = fill(m[kind], values);
  const text = payload.company.phone ? `${body} ${fill(m.phone, { phone: payload.company.phone })}` : body;
  return text.length > SMS_MAX_LENGTH ? `${text.slice(0, SMS_MAX_LENGTH - 1)}…` : text;
}
