import { describe, expect, it } from 'vitest';
import {
  absenceSchema,
  assignEmployeesSchema,
  bookingIdSchema,
  idSchema,
  bookInternalSchema,
  profileSchema,
  reassignSchema,
  scheduleSchema,
  selfEmployeeSchema,
  serviceSchema,
} from '../../src/lib/panel-schemas';

const id = '3f0c9f0e-6a40-4b8e-9c1e-0d9f7a1b2c3d';

describe('servicio (REQ-006)', () => {
  const ok = { name: 'Corte', durationMin: '30', priceChf: '45.50', active: 'on' };

  it('acepta un servicio válido y normaliza los tipos', () => {
    expect(serviceSchema.parse(ok)).toEqual({ name: 'Corte', durationMin: 30, priceChf: 45.5, active: true });
  });

  it('el precio es opcional y vacío significa sin precio', () => {
    expect(serviceSchema.parse({ ...ok, priceChf: '' }).priceChf).toBeNull();
    expect(serviceSchema.parse({ ok: 1, name: 'Corte', durationMin: '15' }).priceChf).toBeNull();
  });

  it('una casilla ausente significa desactivado', () => {
    expect(serviceSchema.parse({ name: 'Corte', durationMin: '30' }).active).toBe(false);
  });

  it.each(['0', '-15', '7', '20', '495', '600', '', 'abc', '30.5', '1e2', ' '])('rechaza la duración %j', (durationMin) => {
    expect(serviceSchema.safeParse({ ...ok, durationMin }).success).toBe(false);
  });

  it.each(['15', '30', '45', '60', '480'])('acepta la duración %s', (durationMin) => {
    expect(serviceSchema.safeParse({ ...ok, durationMin }).success).toBe(true);
  });

  it.each(['-1', 'abc', '10.999', '1000000', 'NaN', 'Infinity', '1e3'])('rechaza el precio %j', (priceChf) => {
    expect(serviceSchema.safeParse({ ...ok, priceChf }).success).toBe(false);
  });

  it('acepta el precio cero y con coma decimal', () => {
    expect(serviceSchema.parse({ ...ok, priceChf: '0' }).priceChf).toBe(0);
    expect(serviceSchema.parse({ ...ok, priceChf: '12,5' }).priceChf).toBe(12.5);
  });

  it('el nombre no puede estar vacío ni pasar de 120 caracteres', () => {
    expect(serviceSchema.safeParse({ ...ok, name: '   ' }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...ok, name: 'x'.repeat(121) }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...ok, name: 'x'.repeat(120) }).success).toBe(true);
  });
});

describe('perfil de la empresa (REQ-032)', () => {
  it('nombre obligatorio; dirección y teléfono opcionales', () => {
    expect(profileSchema.parse({ name: ' Salón ', address: '', phone: '' })).toEqual({ name: 'Salón', address: null, phone: null, whatsapp: null });
    expect(profileSchema.safeParse({ name: '', address: 'x', phone: '' }).success).toBe(false);
  });

  it('el teléfono solo admite caracteres de un número', () => {
    expect(profileSchema.safeParse({ name: 'S', address: '', phone: '+41 44 123 45 67' }).success).toBe(true);
    expect(profileSchema.safeParse({ name: 'S', address: '', phone: '<script>' }).success).toBe(false);
    expect(profileSchema.safeParse({ name: 'S', address: '', phone: '1'.repeat(41) }).success).toBe(false);
  });

  it('número de WhatsApp del salón (SPEC-002): vacío o ausente = sin botón; si no, se guarda en formato internacional', () => {
    expect(profileSchema.parse({ name: 'S', address: '', phone: '' }).whatsapp).toBeNull();
    expect(profileSchema.parse({ name: 'S', address: '', phone: '', whatsapp: '   ' }).whatsapp).toBeNull();
    expect(profileSchema.parse({ name: 'S', address: '', phone: '', whatsapp: '079 123 45 67' }).whatsapp).toBe('+41791234567');
    expect(profileSchema.parse({ name: 'S', address: '', phone: '', whatsapp: '+34 612 345 678' }).whatsapp).toBe('+34612345678');
    for (const bad of ['wa.me/41791234567', '<script>', '12345', '+'.concat('1'.repeat(16)), '1'.repeat(41)]) {
      expect(profileSchema.safeParse({ name: 'S', address: '', phone: '', whatsapp: bad }).success, bad).toBe(false);
    }
  });

  it('ignora el horizonte de reserva: no se edita desde la aplicación (D-4)', () => {
    const parsed = profileSchema.parse({ name: 'S', address: '', phone: '', bookingHorizonDays: '999' });
    expect('bookingHorizonDays' in parsed).toBe(false);
  });
});

describe('horario semanal (REQ-008)', () => {
  const ok = { employeeId: id, weekdays: ['1'], start: '09:00', end: '12:00' };

  it('acepta un tramo válido', () => {
    expect(scheduleSchema.parse(ok)).toEqual({ employeeId: id, weekdays: [1], startMin: 540, endMin: 720 });
  });

  it('acepta varios días a la vez, sin repetidos y en orden', () => {
    expect(scheduleSchema.parse({ ...ok, weekdays: ['5', '1', '3', '1'] }).weekdays).toEqual([1, 3, 5]);
  });

  it('24:00 es un final válido', () => {
    expect(scheduleSchema.parse({ ...ok, end: '24:00' }).endMin).toBe(1440);
  });

  it.each([
    { weekdays: [] }, { weekdays: ['0'] }, { weekdays: ['8'] }, { weekdays: ['x'] }, { weekdays: [''] }, { weekdays: ['1', 'x'] },
    { weekdays: ['1', '2', '3', '4', '5', '6', '7', '1'] }, { weekdays: [1] }, { weekdays: '1' },
    { start: '12:00', end: '09:00' }, { start: '09:00', end: '09:00' }, { start: '9:00' }, { end: '25:00' }, { start: '24:00', end: '24:00' },
    { employeeId: 'no-uuid' },
  ])('rechaza %j', (patch) => {
    expect(scheduleSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
  });
});

describe('ficha de empleado del owner', () => {
  it('recorta el nombre', () => {
    expect(selfEmployeeSchema.parse({ displayName: '  Vidal ' })).toEqual({ displayName: 'Vidal' });
  });

  it.each(['', '   ', 'x'.repeat(81)])('rechaza %j', (displayName) => {
    expect(selfEmployeeSchema.safeParse({ displayName }).success).toBe(false);
  });
});

describe('ausencia (REQ-008)', () => {
  const ok = { employeeId: id, fromDate: '2026-06-01', fromTime: '09:00', toDate: '2026-06-01', toTime: '12:00' };

  it('convierte la hora local de Zúrich a UTC', () => {
    const parsed = absenceSchema.parse(ok);
    expect(parsed.from.toISOString()).toBe('2026-06-01T07:00:00.000Z');
    expect(parsed.to.toISOString()).toBe('2026-06-01T10:00:00.000Z');
  });

  it('sin horas es el día entero', () => {
    const parsed = absenceSchema.parse({ employeeId: id, fromDate: '2026-06-01', toDate: '2026-06-02' });
    expect(parsed.from.toISOString()).toBe('2026-05-31T22:00:00.000Z');
    expect(parsed.to.toISOString()).toBe('2026-06-02T22:00:00.000Z');
  });

  it('rechaza el final anterior o igual al inicio, horas inexistentes y rangos desmesurados', () => {
    expect(absenceSchema.safeParse({ ...ok, toTime: '09:00' }).success).toBe(false);
    expect(absenceSchema.safeParse({ ...ok, toDate: '2026-05-31' }).success).toBe(false);
    expect(absenceSchema.safeParse({ ...ok, fromDate: '2026-03-29', fromTime: '02:30', toDate: '2026-03-29', toTime: '12:00' }).success).toBe(false);
    expect(absenceSchema.safeParse({ ...ok, toDate: '2028-06-01' }).success).toBe(false);
    expect(absenceSchema.safeParse({ ...ok, fromDate: '2026-02-30' }).success).toBe(false);
  });
});

describe('reserva interna (REQ-013)', () => {
  const ok = {
    serviceId: id,
    employeeId: id,
    start: '2026-06-01T08:00:00.000Z',
    name: 'Clara',
    email: '',
    phone: '',
  };

  it('solo el nombre es obligatorio; email y teléfono vacíos significan sin dato', () => {
    expect(bookInternalSchema.parse(ok)).toEqual({ ...ok, email: null, phone: null, smsConsentDeclared: false });
  });

  it('normaliza el email y la casilla de consentimiento declarado', () => {
    const parsed = bookInternalSchema.parse({ ...ok, email: ' Clara@Test.LOCAL ', phone: '+41 79 123 45 67', smsConsentDeclared: 'on' });
    expect(parsed.email).toBe('clara@test.local');
    expect(parsed.smsConsentDeclared).toBe(true);
  });

  it.each([
    { name: '' }, { name: 'x'.repeat(121) }, { email: 'no-es-email' }, { start: 'mañana' }, { start: '2026-06-01' },
    { serviceId: 'x' }, { employeeId: 'x' }, { phone: 'p'.repeat(41) },
  ])('rechaza %j', (patch) => {
    expect(bookInternalSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
  });
});

describe('reasignar', () => {
  it('pide dos identificadores', () => {
    expect(reassignSchema.safeParse({ bookingId: id, employeeId: id }).success).toBe(true);
    expect(reassignSchema.safeParse({ bookingId: id }).success).toBe(false);
    expect(reassignSchema.safeParse({ bookingId: 'x', employeeId: id }).success).toBe(false);
  });
});

describe('identificadores (barrera frente a la inyección en filtros de PostgREST)', () => {
  it('la lista de empleados solo admite UUID y como mucho 200', () => {
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: [id] }).success).toBe(true);
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: [] }).success).toBe(true);
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: ['a),(b'] }).success).toBe(false);
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: [`${id},${id}`] }).success).toBe(false);
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: Array.from({ length: 201 }, () => id) }).success).toBe(false);
    expect(assignEmployeesSchema.safeParse({ serviceId: id, employeeIds: Array.from({ length: 200 }, () => id) }).success).toBe(true);
  });

  it('bookingId e id solo admiten UUID', () => {
    for (const schema of [bookingIdSchema, idSchema]) {
      expect(schema.safeParse(schema === bookingIdSchema ? { bookingId: id } : { id }).success).toBe(true);
    }
    expect(bookingIdSchema.safeParse({ bookingId: "x' or '1'='1" }).success).toBe(false);
    expect(idSchema.safeParse({ id: '' }).success).toBe(false);
    expect(idSchema.safeParse({}).success).toBe(false);
  });
});
