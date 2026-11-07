// Envío de SMS (REQ-017, REQ-019). En la v1 solo existe el proveedor SIMULADO: guarda el mensaje en la base de datos (tabla
// private.sms_simulated) y no abre ninguna conexión de red ni genera coste. Un proveedor real exige SMS_REAL_ENABLED=true, que
// solo se configura con autorización expresa de Vidal (constitución 9); ningún propietario puede activarlo, y aunque se active
// no hay ningún proveedor real implementado: sin esa autorización y esa integración, nunca se contacta con un proveedor.

export type SmsProvider = 'simulated' | 'real';

export interface SmsConfig {
  provider: SmsProvider;
  realEnabled: boolean;
}

export interface SmsMessage {
  outboxId: string;
  to: string;
  body: string;
}

export interface SmsDeps {
  /** Guarda un SMS simulado (función de base de datos). Devuelve false si ya estaba guardado. */
  record: (message: SmsMessage) => Promise<boolean>;
}

/** El proveedor real está bloqueado o no existe: no se reintenta. */
export class SmsBlockedError extends Error {
  readonly code = 'sms_blocked';
}

/** El teléfono no es una dirección válida para enviar: no se reintenta. */
export class InvalidPhoneError extends Error {
  readonly code = 'invalid_phone';
}

const E164 = /^\+[0-9]{6,15}$/;

export async function sendSms(config: SmsConfig, message: SmsMessage, deps: SmsDeps): Promise<void> {
  if (!E164.test(message.to)) throw new InvalidPhoneError('Teléfono inválido');
  if (config.provider === 'simulated') {
    // Solo base de datos: ninguna llamada de red.
    await deps.record(message);
    return;
  }
  if (!config.realEnabled) throw new SmsBlockedError('El proveedor real de SMS está desactivado (SMS_REAL_ENABLED)');
  throw new SmsBlockedError('No hay ningún proveedor real de SMS implementado en la v1');
}
