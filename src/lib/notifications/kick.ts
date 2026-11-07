import 'server-only';
import { after } from 'next/server';
import { dispatchPending } from './dispatch';

/**
 * Pide un envío inmediato tras una acción que ha encolado avisos (reservar, cancelar, modificar…). Se ejecuta DESPUÉS de
 * responder y nunca falla: si no llega a enviarse, el despachador periódico (/api/jobs/dispatch) lo recoge.
 */
export function kickDispatcher(): void {
  after(async () => {
    try {
      await dispatchPending(20);
    } catch {
      // El despachador periódico lo reintenta.
    }
  });
}
