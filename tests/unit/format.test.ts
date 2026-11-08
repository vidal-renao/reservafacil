import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, longDate } from '../../src/lib/format';

// REQ-022: fechas como 06.11.2026 y horas en 24 h, en los tres idiomas y en hora de Europe/Zurich.

describe('fecha y hora (REQ-022)', () => {
  it('06.11.2026 13:00 en invierno y +2 h en verano, igual en los tres idiomas', () => {
    for (const locale of ['de', 'en', 'es'] as const) {
      expect(formatDateTime('2026-11-06T12:00:00Z', locale)).toBe('06.11.2026 13:00');
      expect(formatDateTime('2026-07-06T12:00:00Z', locale)).toBe('06.07.2026 14:00');
    }
  });

  it('la medianoche es 00:00, nunca 24:00, y el día cambia en hora de Zúrich, no en UTC', () => {
    expect(formatDateTime('2026-11-06T23:00:00Z', 'de')).toBe('07.11.2026 00:00');
    expect(formatDateTime('2026-11-06T22:59:00Z', 'de')).toBe('06.11.2026 23:59');
    expect(formatDateTime('2026-07-06T22:00:00Z', 'es')).toBe('07.07.2026 00:00');
  });

  it('los cambios de hora de 2026', () => {
    expect(formatDateTime('2026-03-29T00:59:00Z', 'de')).toBe('29.03.2026 01:59');
    expect(formatDateTime('2026-03-29T01:00:00Z', 'de')).toBe('29.03.2026 03:00'); // 02:xx no existe
    expect(formatDateTime('2026-10-25T00:30:00Z', 'de')).toBe('25.10.2026 02:30'); // primera aparición
    expect(formatDateTime('2026-10-25T01:30:00Z', 'de')).toBe('25.10.2026 02:30'); // la repetida
  });

  it('con ceros a la izquierda y año de cuatro cifras', () => {
    expect(formatDateTime('2026-01-05T08:05:00Z', 'en')).toBe('05.01.2026 09:05');
    expect(formatDate('2026-01-05T08:05:00Z')).toBe('05.01.2026');
  });

  it('una fecha inválida da texto vacío', () => {
    expect(formatDateTime('no es una fecha', 'de')).toBe('');
    expect(formatDateTime('', 'de')).toBe('');
    expect(formatDate('x')).toBe('');
  });

  it('la fecha larga lleva el día de la semana en el idioma y la fecha numérica', () => {
    expect(longDate('2026-11-06', 'de')).toBe('Freitag, 06.11.2026');
    expect(longDate('2026-11-06', 'en')).toBe('Friday, 06.11.2026');
    expect(longDate('2026-11-06', 'es')).toBe('viernes, 06.11.2026');
    expect(longDate('2026-03-29', 'de')).toBe('Sonntag, 29.03.2026');
  });
});
