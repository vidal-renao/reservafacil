import 'server-only';
import { sendEmail } from '../email';
import { getEnv } from '../env';
import { serviceRpc } from '../rpc';
import { InvalidPhoneError, SmsBlockedError, sendSms } from '../sms';
import { composeEmail, composeSms, payloadSchema } from './compose';

// Despachador de la cola de avisos (REQ-017, REQ-018, REQ-020). Reclama los avisos pendientes (la base de datos los vuelve a
// comprobar: reserva vigente, contacto, consentimiento y límites de SMS), los envía y marca el resultado. Un fallo de un aviso
// nunca afecta a la reserva ni a los demás avisos, y el motivo que se guarda es un código, no el mensaje del servidor (podría
// llevar datos personales). La entrega es «al menos una vez»: si el proceso muere entre enviar y marcar, el aviso vuelve a
// reclamarse a los 10 minutos.

export interface DispatchResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export async function dispatchPending(limit = 20): Promise<DispatchResult> {
  const env = getEnv();
  const rpc = serviceRpc();
  const rows = await rpc.claimNotifications(limit);
  const result: DispatchResult = { claimed: rows.length, sent: 0, retried: 0, failed: 0 };

  for (const row of rows) {
    const finish = async (ok: boolean, code: string | null, retry: boolean): Promise<void> => {
      await rpc.completeNotification(row.id, ok, code, retry);
      if (ok) result.sent += 1;
      else if (retry) result.retried += 1;
      else result.failed += 1;
    };
    try {
      const payload = payloadSchema.parse(row.payload);
      if (row.channel === 'email') {
        if (row.kind === 'reminder') {
          await finish(false, 'invalid_kind', false);
          continue;
        }
        await sendEmail(composeEmail(row.kind, payload, env.APP_URL));
      } else {
        await sendSms(
          { provider: env.SMS_PROVIDER, realEnabled: env.SMS_REAL_ENABLED === 'true' },
          { outboxId: row.id, to: payload.to, body: composeSms(row.kind, payload) },
          { record: (message) => rpc.recordSimulatedSms(message.outboxId, message.to, message.body) },
        );
      }
      await finish(true, null, false);
    } catch (error) {
      try {
        if (error instanceof InvalidPhoneError || error instanceof SmsBlockedError) await finish(false, error.code, false);
        else await finish(false, row.channel === 'email' ? 'email_error' : 'sms_error', true);
      } catch {
        // No se pudo ni marcar el fallo: el aviso queda «enviándose» y se reclama de nuevo a los 10 minutos.
      }
    }
  }
  return result;
}
