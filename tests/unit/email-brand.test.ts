import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import de from '../../messages/de.json';
import en from '../../messages/en.json';
import es from '../../messages/es.json';
import { bookingLinkEmail, staffInvitationEmail } from '../../src/lib/email/templates';
import { composeEmail, type NotificationPayload } from '../../src/lib/notifications/compose';

// Diseño de los correos y marca VIDAL ECOSYSTEM: envoltorio común, botón con enlace de respaldo, preheader y línea de marca.

const BRAND = 'ReservaFácil · © VIDAL ECOSYSTEM';
const LINK = 'http://localhost:3100/de/booking/abc-DEF_123';

const base: NotificationPayload = {
  to: 'clara@test.local',
  locale: 'de',
  service: 'Herrenschnitt',
  employee: 'Ana',
  start: '2026-12-07T12:00:00+00:00',
  end: '2026-12-07T12:30:00+00:00',
  link_token: 'abc-DEF_123',
  company: { name: 'Salon Rosa', phone: '+41 44 111 22 33' },
};

const hrefCount = (html: string, link: string): number => html.split(`href="${link}"`).length - 1;

describe('correos de reserva: diseño y marca', () => {
  it.each(['confirmation', 'rescheduled', 'cancellation'] as const)('%s lleva la línea de marca en HTML y al final del texto', (kind) => {
    const mail = composeEmail(kind, base, 'http://localhost:3100');
    expect(mail.html).toContain(BRAND);
    expect(mail.text.trimEnd().endsWith(BRAND)).toBe(true);
    expect(mail.html).toContain('Digital Transformation by VIDAL ECOSYSTEM');
  });

  it('es un documento HTML con idioma, maquetado en tablas y ancho máximo de 560 px', () => {
    const mail = composeEmail('confirmation', { ...base, locale: 'en' }, 'http://localhost:3100');
    expect(mail.html).toMatch(/^<!DOCTYPE html>/);
    expect(mail.html).toContain('<html lang="en"');
    expect(mail.html).toContain('role="presentation"');
    expect(mail.html).toContain('max-width:560px');
    expect(mail.html).toContain('name="color-scheme"');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toMatch(/<link\b/);
  });

  it('el botón lleva al enlace de la reserva y el enlace también aparece en texto debajo', () => {
    const mail = composeEmail('confirmation', base, 'http://localhost:3100');
    expect(mail.html).toMatch(new RegExp(`<a href="${LINK}"[^>]*>[^<]*${de.notify.email.ctaManage}</a>`));
    expect(mail.html).toMatch(new RegExp(`<td align="center" bgcolor="#0f5c5c"[^>]*>\\s*<a href="${LINK}"`));
    expect(mail.html).toContain(`>${LINK}</a>`);
    expect(mail.html).toContain(de.notify.email.linkFallback);
    expect(hrefCount(mail.html, LINK)).toBe(2);
  });

  it('lleva un preheader oculto con la frase principal', () => {
    const mail = composeEmail('rescheduled', { ...base, locale: 'es' }, 'http://localhost:3100');
    expect(mail.html).toMatch(/<div style="display:none;[^"]*"[^>]*>Tu reserva en Salon Rosa se ha modificado\./);
  });

  it('el nombre del salón con <b>&" sale escapado en todas partes', () => {
    const mail = composeEmail('confirmation', { ...base, company: { name: 'Salon <b>&"', phone: '<b>1' } }, 'http://localhost:3100');
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).toContain('Salon &lt;b&gt;&amp;&quot;');
    expect(mail.html).toContain('&lt;b&gt;1');
  });

  it('sin token no hay botón, ni enlace de respaldo, ni ningún href', () => {
    const mail = composeEmail('cancellation', { ...base, link_token: null }, 'http://localhost:3100');
    expect(mail.html).not.toContain('href=');
    expect(mail.html).not.toContain(de.notify.email.ctaManage);
    expect(mail.html).not.toContain(de.notify.email.linkFallback);
    expect(mail.html).not.toContain('/booking/');
    expect(mail.html).toContain(BRAND);
  });

  it('el teléfono del salón aparece en la tarjeta y en el pie, sin enlace tel:', () => {
    const mail = composeEmail('confirmation', base, 'http://localhost:3100');
    expect(mail.html.split('+41 44 111 22 33').length - 1).toBe(2);
    expect(mail.html).not.toContain('tel:');
  });
});

describe('otros correos de la app: mismo envoltorio', () => {
  const link = 'http://localhost:3100/de/staff-invite/abc_DEF-123';
  it.each(['de', 'en', 'es'] as const)('invitación de personal en %s: marca, botón y enlace de respaldo', (locale) => {
    const mail = staffInvitationEmail(locale, { to: 'x@test.local', company: 'Salón Ana', link });
    expect(mail.html).toContain(BRAND);
    expect(mail.text.trimEnd().endsWith(BRAND)).toBe(true);
    expect(mail.html).toContain(`<html lang="${locale}"`);
    expect(mail.html).toMatch(new RegExp(`bgcolor="#0f5c5c"[^>]*>\\s*<a href="${link}"[^>]*>${{ de, en, es }[locale].email.cta}</a>`));
    expect(hrefCount(mail.html, link)).toBe(2);
    expect(mail.html).toContain({ de, en, es }[locale].email.linkFallback);
  });

  it('el correo del enlace de reserva usa el mismo envoltorio', () => {
    const mail = bookingLinkEmail('es', { to: 'x@test.local', company: 'Salón Ana', link: LINK });
    expect(mail.html).toContain(BRAND);
    expect(mail.html).toContain('max-width:560px');
    expect(hrefCount(mail.html, LINK)).toBe(2);
  });

  it('escapa el nombre del salón con <b>&"', () => {
    const mail = staffInvitationEmail('de', { to: 'x@test.local', company: 'Salon <b>&"', link });
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).toContain('Salon &lt;b&gt;&amp;&quot;');
  });
});

describe('pie de la aplicación web', () => {
  it.each([
    ['de', de],
    ['en', en],
    ['es', es],
  ] as const)('%s tiene el texto del pie con el año y la marca sin traducir', (_locale, messages) => {
    const copyright = (messages.common as Record<string, string>).copyright ?? '';
    expect(copyright).toContain('{year}');
    expect(copyright).toContain('VIDAL ECOSYSTEM');
    expect(copyright).toContain('©');
  });

  it('el layout principal tiene un <footer> fuera de <main> con ese texto', () => {
    const layout = readFileSync(join(process.cwd(), 'src/app/[locale]/layout.tsx'), 'utf8');
    expect(layout).toMatch(/<footer[^>]*>/);
    expect(layout).toContain("t('copyright'");
    expect(layout.indexOf('<footer')).toBeGreaterThan(layout.indexOf('</main>'));
    expect(layout).toContain('<BrandMark />');
    const mark = readFileSync(join(process.cwd(), 'src/components/brand-mark.tsx'), 'utf8');
    expect(mark).toContain('aria-hidden="true"');
    expect(mark).toContain('viewBox="0 0 112 88"');
  });
});
