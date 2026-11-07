import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidPhoneError, SmsBlockedError, sendSms, type SmsMessage } from '../../src/lib/sms';

// REQ-019: con el proveedor simulado no se llama a ninguna red ni se genera coste. Se vigilan fetch y las conexiones de
// socket mientras se envía; cualquier intento de red hace fallar la prueba.

const message: SmsMessage = { outboxId: '3f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d', to: '+41791110002', body: 'Texto de prueba' };

afterEach(() => {
  vi.restoreAllMocks();
});

function blockNetwork() {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('Intento de red con fetch');
  });
  const connectSpy = vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(() => {
    throw new Error('Intento de red con un socket');
  });
  return { fetchSpy, connectSpy };
}

describe('SMS simulado (REQ-019)', () => {
  it('guarda el mensaje y no abre ninguna conexión de red', async () => {
    const { fetchSpy, connectSpy } = blockNetwork();
    const record = vi.fn().mockResolvedValue(true);
    await sendSms({ provider: 'simulated', realEnabled: false }, message, { record });
    expect(record).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledWith(message);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it('con SMS_REAL_ENABLED=true el proveedor simulado sigue sin tocar la red', async () => {
    const { fetchSpy, connectSpy } = blockNetwork();
    const record = vi.fn().mockResolvedValue(true);
    await sendSms({ provider: 'simulated', realEnabled: true }, message, { record });
    expect(record).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it('un reintento ya guardado no falla (la base de datos lo ignora)', async () => {
    const record = vi.fn().mockResolvedValue(false);
    await expect(sendSms({ provider: 'simulated', realEnabled: false }, message, { record })).resolves.toBeUndefined();
  });

  it('un fallo de la base de datos se propaga para que el aviso se reintente', async () => {
    const record = vi.fn().mockRejectedValue(new Error('base de datos caída'));
    await expect(sendSms({ provider: 'simulated', realEnabled: false }, message, { record })).rejects.toThrow('base de datos caída');
  });
});

describe('proveedor real de SMS (constitución 9)', () => {
  it('sin SMS_REAL_ENABLED se bloquea antes de cualquier red y sin guardar nada', async () => {
    const { fetchSpy, connectSpy } = blockNetwork();
    const record = vi.fn();
    await expect(sendSms({ provider: 'real', realEnabled: false }, message, { record })).rejects.toBeInstanceOf(SmsBlockedError);
    expect(record).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it('aunque se active, no hay ningún proveedor real implementado: también se bloquea sin red', async () => {
    const { fetchSpy, connectSpy } = blockNetwork();
    const record = vi.fn();
    await expect(sendSms({ provider: 'real', realEnabled: true }, message, { record })).rejects.toBeInstanceOf(SmsBlockedError);
    expect(record).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });
});

describe('teléfono inválido (REQ-017)', () => {
  it.each(['', '41791110002', '+41', '+41 79 111 00 02', '0791110002', '+4179111000200000', 'abc', '+41791110002;rm'])('rechaza %j sin enviar ni guardar', async (to) => {
    const { fetchSpy, connectSpy } = blockNetwork();
    const record = vi.fn();
    await expect(sendSms({ provider: 'simulated', realEnabled: false }, { ...message, to }, { record })).rejects.toBeInstanceOf(InvalidPhoneError);
    expect(record).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });
});
