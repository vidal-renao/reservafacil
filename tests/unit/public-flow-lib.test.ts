import { describe, expect, it } from 'vitest';
import { buildMonth, monthBounds, monthOf, shiftMonth } from '../../src/lib/calendar-grid';
import { clientIp, trustedProxyHops } from '../../src/lib/client-ip';
import { resolvePicker } from '../../src/lib/picker';
import { bookPublicSchema, changeBookingSchema, monthParamSchema } from '../../src/lib/public-schemas';

const id = '3f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d';

describe('calendario mensual (REQ-034)', () => {
  it('semana empezando en lunes: noviembre de 2026 empieza en domingo', () => {
    const weeks = buildMonth('2026-11', new Set(), '2026-11-06', '2027-01-05');
    expect(weeks).toHaveLength(6);
    // 1 de noviembre de 2026 es domingo: la primera semana tiene seis huecos vacíos y el 1 en la última columna
    expect(weeks[0]?.map((c) => c.date)).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks[4]?.map((c) => c.date)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    const last = buildMonth('2026-11', new Set(), '2026-11-06', '2027-01-05').flat().filter((c) => c.date !== null).at(-1);
    expect(last?.date).toBe('2026-11-30');
  });

  it('cada semana tiene siete celdas y el mes tiene todos sus días', () => {
    for (const month of ['2026-02', '2028-02', '2026-03', '2026-10', '2026-12', '2027-01']) {
      const weeks = buildMonth(month, new Set(), '2020-01-01', '2030-01-01');
      expect(weeks.every((w) => w.length === 7)).toBe(true);
      const days = weeks.flat().filter((c) => c.date !== null);
      const expected = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
      expect(days).toHaveLength(expected);
    }
  });

  it('solo se puede elegir un día con huecos, dentro del horizonte y no pasado', () => {
    const available = new Set(['2026-11-10', '2026-11-12', '2026-11-05', '2026-11-30']);
    const cells = buildMonth('2026-11', available, '2026-11-06', '2026-11-29').flat().filter((c) => c.date !== null);
    const state = (date: string) => cells.find((c) => c.date === date)?.state;
    expect(state('2026-11-10')).toBe('available');
    expect(state('2026-11-12')).toBe('available');
    expect(state('2026-11-11')).toBe('unavailable'); // sin huecos
    expect(state('2026-11-05')).toBe('past'); // pasado, aunque el servidor dijera que hay hueco
    expect(state('2026-11-06')).toBe('unavailable'); // hoy, sin huecos
    expect(state('2026-11-30')).toBe('beyond'); // fuera del horizonte, aunque estuviera en la lista
  });

  it('el último día del horizonte se puede elegir y el siguiente no', () => {
    const cells = buildMonth('2026-11', new Set(['2026-11-29', '2026-11-30']), '2026-11-06', '2026-11-29').flat();
    expect(cells.find((c) => c.date === '2026-11-29')?.state).toBe('available');
    expect(cells.find((c) => c.date === '2026-11-30')?.state).toBe('beyond');
  });

  it('el día de hoy con huecos se puede elegir', () => {
    const cells = buildMonth('2026-11', new Set(['2026-11-06']), '2026-11-06', '2027-01-05').flat();
    expect(cells.find((c) => c.date === '2026-11-06')?.state).toBe('available');
  });

  it('los meses de cambio de hora tienen todos sus días', () => {
    const march = buildMonth('2026-03', new Set(['2026-03-29']), '2026-03-01', '2026-06-01').flat();
    expect(march.find((c) => c.date === '2026-03-29')?.state).toBe('available');
    const october = buildMonth('2026-10', new Set(['2026-10-25']), '2026-10-01', '2027-01-01').flat();
    expect(october.find((c) => c.date === '2026-10-25')?.state).toBe('available');
  });

  it('rechaza un mes mal formado', () => {
    expect(() => buildMonth('2026-13', new Set(), '2026-01-01', '2027-01-01')).toThrow();
    expect(() => buildMonth('2026-1', new Set(), '2026-01-01', '2027-01-01')).toThrow();
  });

  it('límites del mes y navegación entre meses', () => {
    expect(monthBounds('2026-02')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
    expect(monthBounds('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-03', 12)).toBe('2027-03');
    expect(monthOf('2026-11-30')).toBe('2026-11');
  });
});

describe('IP del cliente (límite por IP de REQ-028)', () => {
  const headers = (entries: Record<string, string>) => new Headers(entries);

  it('toma la última dirección de x-forwarded-for: la añadida por el proxy de confianza, no la que manda el cliente', () => {
    expect(clientIp(headers({ 'x-forwarded-for': '203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientIp(headers({ 'x-forwarded-for': '1.2.3.4, 198.51.100.9' }))).toBe('198.51.100.9');
    expect(clientIp(headers({ 'x-forwarded-for': ' 1.2.3.4 ,  198.51.100.9 ' }))).toBe('198.51.100.9');
  });

  it('acepta IPv6', () => {
    expect(clientIp(headers({ 'x-forwarded-for': '2001:db8::1' }))).toBe('2001:db8::1');
  });

  it('una cabecera con basura no sirve para esquivar el límite: cae en un grupo común', () => {
    expect(clientIp(headers({ 'x-forwarded-for': 'no-es-una-ip' }))).toBe('unknown');
    expect(clientIp(headers({ 'x-forwarded-for': '1.2.3.4, <script>' }))).toBe('unknown');
    expect(clientIp(headers({ 'x-forwarded-for': '' }))).toBe('unknown');
    expect(clientIp(headers({}))).toBe('unknown');
    expect(clientIp(headers({ 'x-forwarded-for': `${'1'.repeat(300)}` }))).toBe('unknown');
  });

  it('una IPv6 con zona no es una dirección real: no se usa como clave (se podría rotar la zona para esquivar el límite)', () => {
    expect(clientIp(headers({ 'x-forwarded-for': 'fe80::1%a' }))).toBe('unknown');
    expect(clientIp(headers({ 'x-forwarded-for': 'fe80::1%eth0' }))).toBe('unknown');
  });

  it('con varios proxies de confianza se cuenta desde el final; con menos entradas que proxies, grupo común', () => {
    const two = headers({ 'x-forwarded-for': '9.9.9.9, 198.51.100.5, 10.0.0.1' });
    expect(clientIp(two, 1)).toBe('10.0.0.1');
    expect(clientIp(two, 2)).toBe('198.51.100.5');
    expect(clientIp(two, 3)).toBe('9.9.9.9');
    expect(clientIp(headers({ 'x-forwarded-for': '198.51.100.5' }), 2)).toBe('unknown');
  });

  it('TRUSTED_PROXY_HOPS: entero entre 1 y 5, por defecto 1', () => {
    expect(trustedProxyHops({})).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: '2' })).toBe(2);
    for (const bad of ['0', '6', '-1', '1.5', 'x', '']) expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: bad })).toBe(1);
  });

  it('usa x-real-ip solo si no hay x-forwarded-for', () => {
    expect(clientIp(headers({ 'x-real-ip': '198.51.100.20' }))).toBe('198.51.100.20');
    expect(clientIp(headers({ 'x-forwarded-for': '198.51.100.9', 'x-real-ip': '198.51.100.20' }))).toBe('198.51.100.9');
  });
});

describe('esquemas del flujo público', () => {
  const ok = { serviceId: id, employee: 'any', start: '2031-06-02T08:00:00.000Z', name: 'Clara', email: ' Clara@Test.LOCAL ', phone: '', smsConsent: '' };

  it('reserva: normaliza el email, «cualquiera» significa sin empleado y el teléfono es opcional', () => {
    const parsed = bookPublicSchema.parse(ok);
    expect(parsed).toMatchObject({ serviceId: id, employee: null, name: 'Clara', email: 'clara@test.local', phone: null, smsConsent: false });
    expect(bookPublicSchema.parse({ ...ok, employee: id, phone: '+41 79 123 45 67', smsConsent: 'on' })).toMatchObject({ employee: id, smsConsent: true });
  });

  it.each([
    { name: '' }, { name: 'x'.repeat(121) }, { email: '' }, { email: 'no-es-email' }, { email: `${'a'.repeat(250)}@test.local` },
    { start: 'mañana' }, { start: '2031-06-02' }, { serviceId: 'x' }, { employee: 'otro' }, { phone: 'p'.repeat(41) },
  ])('reserva: rechaza %j', (patch) => {
    expect(bookPublicSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
  });

  it('modificación: nuevo hueco y empleado concreto (nunca «cualquiera»)', () => {
    expect(changeBookingSchema.parse({ start: '2031-06-02T08:00:00.000Z', employeeId: id })).toEqual({ start: '2031-06-02T08:00:00.000Z', employeeId: id });
    expect(changeBookingSchema.safeParse({ start: '2031-06-02T08:00:00.000Z', employeeId: 'any' }).success).toBe(false);
    expect(changeBookingSchema.safeParse({ start: '2031-06-02T08:00:00.000Z' }).success).toBe(false);
    expect(changeBookingSchema.safeParse({ start: 'x', employeeId: id }).success).toBe(false);
  });

  it('el mes de la dirección tiene formato AAAA-MM', () => {
    expect(monthParamSchema.safeParse('2026-11').success).toBe(true);
    for (const bad of ['2026-13', '2026-00', '26-11', '2026-1', '2026-11-01', '', 'x']) expect(monthParamSchema.safeParse(bad).success).toBe(false);
  });
});

describe('estado del selector de huecos', () => {
  const a = '3f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d';
  const b = '4f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d';
  const base = { today: '2026-11-06', lastBookable: '2027-01-05', allowAny: true, defaultEmployee: null, staffIds: [a, b] };

  it('valores por defecto: cualquier empleado, el mes de hoy y ningún día', () => {
    expect(resolvePicker({}, base)).toEqual({ employee: 'any', month: '2026-11', day: undefined });
  });

  it('respeta un empleado de la lista y descarta uno ajeno o inválido', () => {
    expect(resolvePicker({ employee: b }, base).employee).toBe(b);
    expect(resolvePicker({ employee: '5f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d' }, base).employee).toBe('any');
    expect(resolvePicker({ employee: 'basura' }, base).employee).toBe('any');
  });

  it('al modificar no hay «cualquiera»: se conserva el empleado actual o el primero', () => {
    const change = { ...base, allowAny: false, defaultEmployee: b };
    expect(resolvePicker({}, change).employee).toBe(b);
    expect(resolvePicker({ employee: 'any' }, change).employee).toBe(b);
    expect(resolvePicker({ employee: a }, change).employee).toBe(a);
    expect(resolvePicker({}, { ...change, defaultEmployee: 'no-esta' }).employee).toBe(a);
  });

  it('el mes se acota al horizonte y un mes inválido cae en el de hoy', () => {
    expect(resolvePicker({ month: '2026-12' }, base).month).toBe('2026-12');
    expect(resolvePicker({ month: '2020-01' }, base).month).toBe('2026-11');
    expect(resolvePicker({ month: '2030-01' }, base).month).toBe('2027-01');
    expect(resolvePicker({ month: '2026-13' }, base).month).toBe('2026-11');
    expect(resolvePicker({ month: 'x' }, base).month).toBe('2026-11');
  });

  it('el día debe estar en el mes elegido y dentro de [hoy, horizonte]', () => {
    expect(resolvePicker({ month: '2026-12', day: '2026-12-10' }, base).day).toBe('2026-12-10');
    expect(resolvePicker({ month: '2026-12', day: '2026-11-10' }, base).day).toBeUndefined();
    expect(resolvePicker({ day: '2026-11-05' }, base).day).toBeUndefined();
    expect(resolvePicker({ month: '2027-01', day: '2027-01-06' }, base).day).toBeUndefined();
    expect(resolvePicker({ day: '2026-11-06' }, base).day).toBe('2026-11-06');
    expect(resolvePicker({ day: 'basura' }, base).day).toBeUndefined();
    expect(resolvePicker({ day: '2026-12-10' }, base)).toEqual({ employee: 'any', month: '2026-12', day: '2026-12-10' });
  });
});
