import { describe, expect, it } from 'vitest';
import { CUSTOMER_CHANGE_LIMIT_HOURS, canCustomerChange } from '../../src/lib/booking-rules';

const start = new Date('2026-11-10T12:00:00.000Z');
const hours = (h: number): number => h * 60 * 60 * 1000;

describe('canCustomerChange (REQ-014, REQ-015, REQ-033)', () => {
  it('usa el límite aprobado de 12 h', () => {
    expect(CUSTOMER_CHANGE_LIMIT_HOURS).toBe(12);
  });

  it('permite con más de 12 h de antelación', () => {
    expect(canCustomerChange(start, new Date(start.getTime() - hours(12) - 1))).toBe(true);
  });

  it('permite con exactamente 12 h', () => {
    expect(canCustomerChange(start, new Date(start.getTime() - hours(12)))).toBe(true);
  });

  it('rechaza con un milisegundo menos de 12 h', () => {
    expect(canCustomerChange(start, new Date(start.getTime() - hours(12) + 1))).toBe(false);
  });

  it('rechaza una reserva que ya ha empezado', () => {
    expect(canCustomerChange(start, new Date(start.getTime() + 1))).toBe(false);
  });
});
