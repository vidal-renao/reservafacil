import { describe, expect, it } from 'vitest';
import { parseRange, rangeLiteral } from '../../src/lib/ranges';

describe('rangos de PostgreSQL (tstzrange)', () => {
  it('lee el formato que devuelve PostgREST', () => {
    const range = parseRange('["2031-06-02 07:00:00+00","2031-06-02 10:00:00+00")');
    expect(range?.start.toISOString()).toBe('2031-06-02T07:00:00.000Z');
    expect(range?.end.toISOString()).toBe('2031-06-02T10:00:00.000Z');
  });

  it('lee desfases con minutos y sin comillas', () => {
    const range = parseRange('[2031-06-02 09:00:00+02,2031-06-02 12:00:00+02)');
    expect(range?.start.toISOString()).toBe('2031-06-02T07:00:00.000Z');
    expect(range?.end.toISOString()).toBe('2031-06-02T10:00:00.000Z');
    expect(parseRange('["2031-06-02 09:00:00.5+02:00","2031-06-02 12:00:00+02:00")')?.start.toISOString()).toBe('2031-06-02T07:00:00.500Z');
  });

  it.each(['', 'empty', '[,)', '["no es fecha","tampoco")', '[2031-06-02 07:00:00+00)', null, undefined, 42])('devuelve null con %j', (value) => {
    expect(parseRange(value as string)).toBeNull();
  });

  it('el literal de rango es semiabierto y en UTC', () => {
    expect(rangeLiteral(new Date('2031-06-02T07:00:00Z'), new Date('2031-06-02T10:00:00Z'))).toBe('[2031-06-02T07:00:00.000Z,2031-06-02T10:00:00.000Z)');
  });
});
