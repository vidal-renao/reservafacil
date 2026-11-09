import { describe, expect, it } from 'vitest';
import { smtpOptions } from '../../src/lib/email/transport';

// Producción: el correo sale por SMTP autenticado y cifrado (por ejemplo el SMTP de Resend). En local sigue siendo el buzón sin cifrar.
describe('smtpOptions', () => {
  it('local: sin cifrado ni usuario', () => {
    const options = smtpOptions({ SMTP_HOST: '127.0.0.1', SMTP_PORT: 54325 });
    expect(options).toMatchObject({ host: '127.0.0.1', port: 54325, secure: false, ignoreTLS: true });
    expect(options).not.toHaveProperty('auth');
    expect(options).not.toHaveProperty('requireTLS');
  });

  it('remoto en el puerto 465: TLS implícito y usuario y contraseña', () => {
    const options = smtpOptions({ SMTP_HOST: 'smtp.resend.com', SMTP_PORT: 465, SMTP_USER: 'resend', SMTP_PASSWORD: 're_secreto' });
    expect(options).toMatchObject({ host: 'smtp.resend.com', port: 465, secure: true, auth: { user: 'resend', pass: 're_secreto' } });
    expect(options).not.toHaveProperty('ignoreTLS');
  });

  it('remoto en el puerto 587: STARTTLS obligatorio (nunca se envía en claro)', () => {
    const options = smtpOptions({ SMTP_HOST: 'smtp.resend.com', SMTP_PORT: 587, SMTP_USER: 'resend', SMTP_PASSWORD: 'x' });
    expect(options).toMatchObject({ secure: false, requireTLS: true });
    expect(options).not.toHaveProperty('ignoreTLS');
  });

  it('un servidor remoto sin usuario o sin contraseña no se usa', () => {
    expect(() => smtpOptions({ SMTP_HOST: 'smtp.resend.com', SMTP_PORT: 465 })).toThrow(/SMTP_USER/);
    expect(() => smtpOptions({ SMTP_HOST: 'smtp.resend.com', SMTP_PORT: 465, SMTP_USER: 'resend' })).toThrow(/SMTP_PASSWORD/);
  });

  it('plazos cortos: un servidor lento no deja un aviso enviándose más de los 10 minutos de reclamo', () => {
    const options = smtpOptions({ SMTP_HOST: '127.0.0.1', SMTP_PORT: 54325 });
    expect(options.connectionTimeout).toBeLessThanOrEqual(10_000);
    expect(options.socketTimeout).toBeLessThanOrEqual(20_000);
  });
});
