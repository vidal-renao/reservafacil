import { describe, expect, it } from 'vitest';
import { bookingLinkEmail, staffInvitationEmail } from '../../src/lib/email/templates';

const link = 'http://localhost:3100/de/staff-invite/abc_DEF-123';

describe('plantillas de correo', () => {
  it.each([
    ['de', 'Einladung zu Salón Ana'],
    ['en', 'Invitation to Salón Ana'],
    ['es', 'Invitación a Salón Ana'],
  ] as const)('la invitación de personal en %s lleva el asunto, el salón y el enlace', (locale, subject) => {
    const mail = staffInvitationEmail(locale, { to: 'x@test.local', company: 'Salón Ana', link });
    expect(mail.subject).toBe(subject);
    expect(mail.to).toBe('x@test.local');
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
    expect(mail.html).toContain('Salón Ana');
  });

  it.each(['de', 'en', 'es'] as const)('el correo del enlace de reserva en %s lleva el salón y el enlace', (locale) => {
    const mail = bookingLinkEmail(locale, { to: 'x@test.local', company: 'Salón Ana', link: 'http://localhost:3100/de/booking/tok' });
    expect(mail.subject).toContain('Salón Ana');
    expect(mail.text).toContain('http://localhost:3100/de/booking/tok');
  });

  it('escapa el HTML del nombre del salón (no se puede inyectar marcado)', () => {
    const mail = staffInvitationEmail('de', { to: 'x@test.local', company: '<script>alert(1)</script>&"\'', link });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('&amp;');
  });

  it('escapa también el enlace dentro del atributo href', () => {
    const mail = staffInvitationEmail('de', { to: 'x@test.local', company: 'S', link: 'http://localhost/x" onmouseover="alert(1)' });
    expect(mail.html).not.toContain('" onmouseover="');
    expect(mail.html).toContain('&quot;');
  });

  it('el texto plano nunca contiene marcas {…} sin rellenar', () => {
    for (const locale of ['de', 'en', 'es'] as const) {
      const mail = staffInvitationEmail(locale, { to: 'x@test.local', company: 'S', link });
      expect(`${mail.subject}${mail.text}${mail.html}`).not.toMatch(/\{\w+\}/);
    }
  });
});
