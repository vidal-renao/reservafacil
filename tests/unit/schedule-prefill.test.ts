import { describe, expect, it } from 'vitest';
import { SCHEDULE_DEFAULTS, schedulePrefill, schedulePrefillParams } from '../../src/lib/schedule-prefill';

// Valores con los que se rellena el formulario de horario tras guardar (llegan por la dirección): solo se muestran, nunca se escriben.

describe('valores precargados del formulario de horario', () => {
  it('sin parámetros usa Montag, 09:00 y 18:00', () => {
    expect(schedulePrefill({})).toEqual({ weekdays: [1], start: '09:00', end: '18:00' });
    expect(SCHEDULE_DEFAULTS.end).toBe('18:00');
  });

  it('acepta días, inicio y fin válidos; sin repetidos y en orden', () => {
    expect(schedulePrefill({ days: '5,1,3,1', start: '10:00', end: '17:30' })).toEqual({ weekdays: [1, 3, 5], start: '10:00', end: '17:30' });
  });

  it('acepta un solo valor de parámetro repetido como lista', () => {
    expect(schedulePrefill({ days: ['2'], start: ['08:00'], end: ['12:00'] })).toEqual({ weekdays: [2], start: '08:00', end: '12:00' });
  });

  it.each([
    { days: '0' }, { days: '8' }, { days: '1,x' }, { days: '' }, { days: '1,,2' }, { days: '1,2,3,4,5,6,7,1' }, { days: ' 1' },
  ])('días inválidos %j: vuelve a Montag', (query) => {
    expect(schedulePrefill({ ...query, start: '10:00', end: '12:00' }).weekdays).toEqual([1]);
  });

  it.each([
    { start: '25:00', end: '18:00' }, { start: '9:00', end: '18:00' }, { start: '12:00', end: '09:00' }, { start: '09:00', end: '09:00' },
    { start: '09:00' }, { end: '17:00' }, { start: '<script>', end: '18:00' },
  ])('horas inválidas %j: vuelve a 09:00–18:00', (query) => {
    const { start, end } = schedulePrefill({ days: '1', ...query });
    expect({ start, end }).toEqual({ start: '09:00', end: '18:00' });
  });

  it('construye los parámetros de vuelta a partir de datos ya validados', () => {
    expect(schedulePrefillParams({ weekdays: [1, 2, 3, 4, 5], startMin: 540, endMin: 1080 })).toEqual({ days: '1,2,3,4,5', start: '09:00', end: '18:00' });
  });

  it('ida y vuelta: lo que se devuelve se vuelve a aceptar igual', () => {
    const params = schedulePrefillParams({ weekdays: [3], startMin: 600, endMin: 1050 });
    expect(schedulePrefill(params)).toEqual({ weekdays: [3], start: '10:00', end: '17:30' });
  });
});
