import { afterEach, describe, expect, it, vi } from 'vitest';

// Constitución 9: sendEmail debe rechazar un servidor SMTP que no sea local si EMAIL_REAL_ENABLED no está activado.
// Esto prueba la llamada a la guarda DENTRO de sendEmail (no solo la función pura): quitarla rompe la prueba.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function stubEnv(overrides: Record<string, string>): void {
  const base: Record<string, string> = {
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'a'.repeat(30),
    SUPABASE_SERVICE_ROLE_KEY: 'b'.repeat(30),
    APP_URL: 'http://localhost:3000',
    SMTP_PORT: '54325',
  };
  for (const [key, value] of Object.entries({ ...base, ...overrides })) vi.stubEnv(key, value);
}

const message = { to: 'x@test.local', subject: 's', text: 't', html: '<p>h</p>' };

describe('sendEmail y el servidor SMTP', () => {
  it('rechaza un servidor que no es local cuando el envío real no está habilitado', async () => {
    stubEnv({ SMTP_HOST: 'smtp.ejemplo.com', EMAIL_REAL_ENABLED: 'false' });
    vi.resetModules();
    const { sendEmail } = await import('../../src/lib/email');
    await expect(sendEmail(message)).rejects.toThrow(/no es local/);
  });

  it('rechaza también una IP privada que no es de la propia máquina', async () => {
    stubEnv({ SMTP_HOST: '10.0.0.5', EMAIL_REAL_ENABLED: 'false' });
    vi.resetModules();
    const { sendEmail } = await import('../../src/lib/email');
    await expect(sendEmail(message)).rejects.toThrow(/no es local/);
  });

  it('no revela el contenido del mensaje en el error', async () => {
    stubEnv({ SMTP_HOST: 'smtp.ejemplo.com', EMAIL_REAL_ENABLED: 'false' });
    vi.resetModules();
    const { sendEmail } = await import('../../src/lib/email');
    await expect(sendEmail({ ...message, text: 'secreto-del-mensaje' })).rejects.not.toThrow(/secreto-del-mensaje/);
  });
});
