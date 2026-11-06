import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sendEmail } from '../../src/lib/email';
import { bookingLinkEmail } from '../../src/lib/email/templates';

// Entrega real por SMTP al buzón de Supabase local (Mailpit). No sale ningún correo de verdad (constitución 9).

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

async function find(to: string): Promise<{ Subject: string; ID: string } | undefined> {
  for (let i = 0; i < 40; i += 1) {
    const response = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const body = (await response.json()) as { messages: { Subject: string; ID: string }[] };
    if (body.messages[0]) return body.messages[0];
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return undefined;
}

describe('envío de correo por SMTP local', () => {
  it('REQ-005: el correo con el enlace de la reserva llega al buzón local', async () => {
    const to = `t05-mail-${randomUUID().slice(0, 8)}@test.local`;
    const link = 'http://localhost:3100/de/booking/token-de-prueba';
    await sendEmail(bookingLinkEmail('de', { to, company: 'Salón de Prueba', link }));

    const found = await find(to);
    expect(found?.Subject).toBe('Ihre Reservierung bei Salón de Prueba');
    const detail = (await (await fetch(`${MAILPIT}/api/v1/message/${found?.ID ?? ''}`)).json()) as { HTML: string; Text: string };
    expect(detail.HTML).toContain(link);
    expect(detail.Text).toContain(link);
    await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`, { method: 'DELETE' });
  });

  it('el servidor SMTP configurado es local', () => {
    expect(['127.0.0.1', 'localhost']).toContain(process.env.SMTP_HOST);
    expect(process.env.EMAIL_REAL_ENABLED).toBe('false');
  });
});
