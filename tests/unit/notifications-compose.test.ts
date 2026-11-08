import { describe, expect, it } from 'vitest';
import { SMS_MAX_LENGTH, bookingLink, composeEmail, composeSms, formatWhen, payloadSchema, type NotificationPayload } from '../../src/lib/notifications/compose';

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

describe('hora legible (Europe/Zurich, 24 h)', () => {
  it('invierno y verano', () => {
    expect(formatWhen('2026-12-07T12:00:00Z', 'de')).toBe('07.12.2026 13:00');
    expect(formatWhen('2026-07-07T12:00:00Z', 'de')).toBe('07.07.2026 14:00');
    expect(formatWhen('2026-12-07T12:00:00Z', 'es')).toBe('07.12.2026 13:00');
    expect(formatWhen('no es una fecha', 'de')).toBe('');
  });
});

describe('email de aviso (REQ-020)', () => {
  it.each([
    ['de', 'confirmation', 'Reservierung bestätigt: Salon Rosa'],
    ['en', 'confirmation', 'Booking confirmed: Salon Rosa'],
    ['es', 'confirmation', 'Reserva confirmada: Salon Rosa'],
    ['de', 'rescheduled', 'Reservierung geändert: Salon Rosa'],
    ['en', 'rescheduled', 'Booking changed: Salon Rosa'],
    ['es', 'rescheduled', 'Reserva modificada: Salon Rosa'],
    ['de', 'cancellation', 'Reservierung storniert: Salon Rosa'],
    ['en', 'cancellation', 'Booking cancelled: Salon Rosa'],
    ['es', 'cancellation', 'Reserva cancelada: Salon Rosa'],
  ] as const)('%s / %s: asunto en el idioma del cliente', (locale, kind, subject) => {
    expect(composeEmail(kind, { ...base, locale }, 'http://localhost:3100').subject).toBe(subject);
  });

  it('lleva los datos de la reserva y un enlace construido desde APP_URL, nunca desde otra fuente', () => {
    const mail = composeEmail('confirmation', base, 'http://localhost:3100/');
    expect(mail.text).toContain('Herrenschnitt');
    expect(mail.text).toContain('Ana');
    expect(mail.text).toContain('+41 44 111 22 33');
    expect(mail.text).toContain('http://localhost:3100/de/booking/abc-DEF_123');
    expect(mail.html).toContain('href="http://localhost:3100/de/booking/abc-DEF_123"');
  });

  it('la cancelación no lleva enlace (no hay nada que cambiar)', () => {
    const mail = composeEmail('cancellation', { ...base, link_token: null }, 'http://localhost:3100');
    expect(mail.text).not.toContain('/booking/');
    expect(mail.html).not.toContain('href=');
  });

  it('escapa en el HTML lo que viene de la base de datos', () => {
    const mail = composeEmail('confirmation', { ...base, service: '<img src=x onerror=alert(1)>', employee: 'A&B', company: { name: '"><script>', phone: null } }, 'http://localhost:3100');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(mail.html).toContain('A&amp;B');
  });

  it('el token del enlace se codifica en la dirección', () => {
    expect(bookingLink('http://localhost:3100', 'es', 'a/b?c')).toBe('http://localhost:3100/es/booking/a%2Fb%3Fc');
  });
});

describe('SMS de aviso (REQ-017, REQ-018)', () => {
  it.each([
    ['de', 'confirmation', 'ist bestätigt'],
    ['en', 'confirmation', 'is confirmed'],
    ['es', 'confirmation', 'está confirmada'],
    ['de', 'reminder', 'Erinnerung Salon Rosa'],
    ['en', 'reminder', 'Reminder Salon Rosa'],
    ['es', 'reminder', 'Recordatorio Salon Rosa'],
    ['de', 'cancellation', 'wurde storniert'],
    ['de', 'rescheduled', 'wurde geändert'],
  ] as const)('%s / %s', (locale, kind, text) => {
    expect(composeSms(kind, { ...base, locale })).toContain(text);
  });

  it('añade el teléfono del salón solo si lo tiene y no lleva enlaces', () => {
    expect(composeSms('confirmation', base)).toContain('Tel.: +41 44 111 22 33');
    expect(composeSms('confirmation', { ...base, company: { name: 'Salon Rosa', phone: null } })).not.toContain('Tel.');
    expect(composeSms('confirmation', base)).not.toContain('http');
  });
});

describe('lo que viene de la base de datos no rompe asuntos ni SMS', () => {
  it('los saltos de línea y espacios repetidos se compactan en el asunto, el texto y el SMS', () => {
    const dirty = { ...base, company: { name: 'Salon\r\nBcc: x@y.z', phone: null }, service: 'Corte\n\n  largo' };
    const mail = composeEmail('confirmation', dirty, 'http://localhost:3100');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.subject).toBe('Reservierung bestätigt: Salon Bcc: x@y.z');
    expect(composeSms('confirmation', dirty)).not.toMatch(/[\r\n]/);
  });

  it('un SMS no pasa del máximo (varios segmentos cuestan con un proveedor real)', () => {
    const long = composeSms('confirmation', { ...base, company: { name: 'S'.repeat(200), phone: '+41 44 111 22 33' }, service: 'X'.repeat(200) });
    expect(long.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(long.endsWith('…')).toBe(true);
    expect(composeSms('confirmation', base).length).toBeLessThan(SMS_MAX_LENGTH);
  });
});

describe('contenido que devuelve la base de datos', () => {
  it('se valida: un idioma desconocido o campos que faltan se rechazan', () => {
    expect(payloadSchema.safeParse(base).success).toBe(true);
    expect(payloadSchema.safeParse({ ...base, locale: 'fr' }).success).toBe(false);
    expect(payloadSchema.safeParse({ ...base, company: undefined }).success).toBe(false);
    expect(payloadSchema.safeParse({ ...base, to: '' }).success).toBe(false);
  });
});
