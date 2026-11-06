import { describe, expect, it } from 'vitest';
import { addDays, dayRangeUtc, formatMinutes, isoWeekday, isValidDateString, localDateOf, localToUtc, mondayOf, parseTime, todayLocal, weekDays } from '../../src/lib/zurich';

// Horas de Europe/Zurich sin librería externa. Fechas fijas, incluidos los cambios de hora de 2026:
//  · domingo 29 de marzo: a las 02:00 CET pasa a las 03:00 CEST (el día dura 23 h; 02:30 no existe)
//  · domingo 25 de octubre: a las 03:00 CEST pasa a las 02:00 CET (el día dura 25 h; 02:30 ocurre dos veces)

describe('fechas', () => {
  it('valida el formato y que la fecha exista', () => {
    expect(isValidDateString('2026-03-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('26-03-29')).toBe(false);
    expect(isValidDateString('2026-3-9')).toBe(false);
    expect(isValidDateString('')).toBe(false);
    expect(isValidDateString('2026-03-29T10:00')).toBe(false);
  });

  it('suma días sin depender de la zona horaria', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('el lunes de una semana', () => {
    expect(mondayOf('2026-03-29')).toBe('2026-03-23'); // domingo
    expect(mondayOf('2026-03-23')).toBe('2026-03-23'); // lunes
    expect(mondayOf('2026-03-25')).toBe('2026-03-23'); // miércoles
    expect(weekDays('2026-03-25')).toEqual([
      '2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29',
    ]);
  });
});

describe('día local → rango UTC', () => {
  it('un día de invierno dura 24 h y empieza a las 23:00 UTC del día anterior', () => {
    const r = dayRangeUtc('2026-01-15');
    expect(r.start.toISOString()).toBe('2026-01-14T23:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-01-15T23:00:00.000Z');
  });

  it('un día de verano empieza a las 22:00 UTC del día anterior', () => {
    expect(dayRangeUtc('2026-07-15').start.toISOString()).toBe('2026-07-14T22:00:00.000Z');
  });

  it('el día del cambio de marzo dura 23 horas', () => {
    const r = dayRangeUtc('2026-03-29');
    expect(r.start.toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-03-29T22:00:00.000Z');
    expect((r.end.getTime() - r.start.getTime()) / 3_600_000).toBe(23);
  });

  it('el día del cambio de octubre dura 25 horas', () => {
    const r = dayRangeUtc('2026-10-25');
    expect(r.start.toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-10-25T23:00:00.000Z');
    expect((r.end.getTime() - r.start.getTime()) / 3_600_000).toBe(25);
  });

  it('los días consecutivos no dejan huecos ni se solapan, tampoco en los cambios de hora', () => {
    for (const start of ['2026-03-26', '2026-10-22']) {
      const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
      for (let i = 0; i < days.length - 1; i += 1) {
        const a = dayRangeUtc(days[i] ?? '');
        const b = dayRangeUtc(days[i + 1] ?? '');
        expect(a.end.getTime()).toBe(b.start.getTime());
      }
    }
  });

  it('una semana que contiene el cambio de marzo suma 167 horas y la de octubre 169', () => {
    const march = weekDays('2026-03-29');
    const marchHours = (dayRangeUtc(march[6] ?? '').end.getTime() - dayRangeUtc(march[0] ?? '').start.getTime()) / 3_600_000;
    expect(marchHours).toBe(167);
    const october = weekDays('2026-10-25');
    const octoberHours = (dayRangeUtc(october[6] ?? '').end.getTime() - dayRangeUtc(october[0] ?? '').start.getTime()) / 3_600_000;
    expect(octoberHours).toBe(169);
  });

  it('una fecha inválida lanza', () => {
    expect(() => dayRangeUtc('2026-02-30')).toThrow();
  });
});

describe('fecha y hora local → instante UTC', () => {
  it('invierno y verano', () => {
    expect(localToUtc('2026-01-15', '09:00')?.toISOString()).toBe('2026-01-15T08:00:00.000Z');
    expect(localToUtc('2026-07-15', '09:00')?.toISOString()).toBe('2026-07-15T07:00:00.000Z');
  });

  it('la hora que no existe en marzo se rechaza', () => {
    expect(localToUtc('2026-03-29', '02:30')).toBeNull();
    expect(localToUtc('2026-03-29', '02:00')).toBeNull();
    expect(localToUtc('2026-03-29', '01:59')?.toISOString()).toBe('2026-03-29T00:59:00.000Z');
    expect(localToUtc('2026-03-29', '03:00')?.toISOString()).toBe('2026-03-29T01:00:00.000Z');
  });

  it('la hora repetida de octubre se interpreta como su primera aparición', () => {
    expect(localToUtc('2026-10-25', '02:30')?.toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(localToUtc('2026-10-25', '01:59')?.toISOString()).toBe('2026-10-24T23:59:00.000Z');
    expect(localToUtc('2026-10-25', '03:00')?.toISOString()).toBe('2026-10-25T02:00:00.000Z');
  });

  it('el final del día (24:00) es el inicio del siguiente', () => {
    expect(localToUtc('2026-03-28', '24:00')?.toISOString()).toBe('2026-03-28T23:00:00.000Z');
  });

  it('formatos inválidos', () => {
    expect(localToUtc('2026-01-15', '9:00')).toBeNull();
    expect(localToUtc('2026-01-15', '25:00')).toBeNull();
    expect(localToUtc('2026-01-15', '10:60')).toBeNull();
    expect(localToUtc('2026-01-15', '')).toBeNull();
    expect(localToUtc('2026-02-30', '10:00')).toBeNull();
  });
});

describe('día local de un instante', () => {
  it('usa la zona de Zúrich, no UTC: las 23:30 UTC ya son el día siguiente', () => {
    expect(localDateOf(new Date('2026-01-15T22:59:00Z'))).toBe('2026-01-15');
    expect(localDateOf(new Date('2026-01-15T23:00:00Z'))).toBe('2026-01-16'); // 00:00 CET
    expect(localDateOf(new Date('2026-07-15T21:59:00Z'))).toBe('2026-07-15');
    expect(localDateOf(new Date('2026-07-15T22:00:00Z'))).toBe('2026-07-16'); // 00:00 CEST
    expect(todayLocal(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });

  it('el domingo del cambio de octubre dura 25 horas y el cambio de día cae donde toca', () => {
    expect(localDateOf(new Date('2026-10-24T22:00:00Z'))).toBe('2026-10-25');
    expect(localDateOf(new Date('2026-10-25T22:59:00Z'))).toBe('2026-10-25');
    expect(localDateOf(new Date('2026-10-25T23:00:00Z'))).toBe('2026-10-26');
  });
});

describe('día de la semana y horas', () => {
  it('ISO: lunes 1 … domingo 7', () => {
    expect(isoWeekday('2026-03-23')).toBe(1);
    expect(isoWeekday('2026-03-28')).toBe(6);
    expect(isoWeekday('2026-03-29')).toBe(7);
  });

  it('minutos ↔ HH:MM', () => {
    expect(parseTime('09:30')).toBe(570);
    expect(parseTime('24:00')).toBe(1440);
    expect(parseTime('24:01')).toBeNull();
    expect(parseTime('9:30')).toBeNull();
    expect(formatMinutes(570)).toBe('09:30');
    expect(formatMinutes(1440)).toBe('24:00');
    expect(formatMinutes(0)).toBe('00:00');
  });
});
