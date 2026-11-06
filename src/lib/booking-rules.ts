/** Límite aprobado (SPEC-001 sección 0): el cliente cancela o modifica hasta 12 h antes. */
export const CUSTOMER_CHANGE_LIMIT_HOURS = 12;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Solo para mostrar avisos en la interfaz. La regla real se aplica en el servidor
 * y en la base de datos (REQ-014, REQ-015, REQ-033). Con exactamente 12 h se permite.
 */
export function canCustomerChange(bookingStart: Date, now: Date): boolean {
  return bookingStart.getTime() - now.getTime() >= CUSTOMER_CHANGE_LIMIT_HOURS * HOUR_MS;
}
