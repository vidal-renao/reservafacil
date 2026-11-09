import { z } from 'zod';
import { localToUtc, parseTime } from './zurich';
import { normalizeWhatsappPhone } from './whatsapp-link';

// Esquemas de las entradas del panel del salón (constitución 4). Los formularios envían texto: aquí se convierte y se valida.
// Zod ignora los campos desconocidos, así que un campo añadido a mano (por ejemplo el horizonte de reserva) no llega a la acción.

const checkbox = z
  .string()
  .optional()
  .transform((value) => value === 'on');

const emptyToNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value));

export const serviceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  durationMin: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .refine((n) => n > 0 && n <= 480 && n % 15 === 0),
  priceChf: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value.replace(',', '.') : ''))
    .pipe(z.union([z.literal(''), z.string().regex(/^\d{1,6}(\.\d{1,2})?$/)]))
    .transform((value) => (value === '' ? null : Number(value))),
  active: checkbox,
});

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  address: emptyToNull(200),
  phone: z
    .string()
    .trim()
    .transform((value) => (value === '' ? null : value))
    .pipe(z.string().regex(/^[0-9+()/.\- ]{5,40}$/).nullable()),
  // Número de WhatsApp del salón (SPEC-002, nivel A): vacío = sin botón; si no, se guarda en formato internacional.
  whatsapp: z
    .string()
    .trim()
    .max(40)
    .default('')
    .transform((value, ctx) => {
      if (value === '') return null;
      const phone = normalizeWhatsappPhone(value);
      if (phone === null) {
        ctx.addIssue({ code: 'custom', message: 'whatsapp_invalid' });
        return z.NEVER;
      }
      return phone;
    }),
});

export const selfEmployeeSchema = z.object({ displayName: z.string().trim().min(1).max(80) });

const time = z
  .string()
  .trim()
  .refine((value) => parseTime(value) !== null);

export const scheduleSchema = z
  .object({
    employeeId: z.uuid(),
    // Varios días con el mismo tramo: sin repetidos y en orden. Máximo 7 para no aceptar listas infladas.
    weekdays: z
      .array(z.string().regex(/^[1-7]$/).transform(Number))
      .min(1)
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    start: time,
    end: time,
  })
  .transform((value, ctx) => {
    const startMin = parseTime(value.start) ?? 0;
    const endMin = parseTime(value.end) ?? 0;
    if (startMin >= endMin) {
      ctx.addIssue({ code: 'custom', message: 'El final debe ser posterior al inicio' });
      return z.NEVER;
    }
    return { employeeId: value.employeeId, weekdays: value.weekdays, startMin, endMin };
  });

const dateField = z.string().trim();
const timeOrEmpty = (fallback: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : fallback));

const MAX_ABSENCE_DAYS = 366;

export const absenceSchema = z
  .object({
    employeeId: z.uuid(),
    fromDate: dateField,
    fromTime: timeOrEmpty('00:00'),
    toDate: dateField,
    toTime: timeOrEmpty('24:00'),
  })
  .transform((value, ctx) => {
    const from = localToUtc(value.fromDate, value.fromTime);
    const to = localToUtc(value.toDate, value.toTime);
    if (!from || !to || to.getTime() <= from.getTime() || to.getTime() - from.getTime() > MAX_ABSENCE_DAYS * 86_400_000) {
      ctx.addIssue({ code: 'custom', message: 'Rango de ausencia no válido' });
      return z.NEVER;
    }
    return { employeeId: value.employeeId, from, to };
  });

export const bookInternalSchema = z.object({
  serviceId: z.uuid(),
  employeeId: z.uuid(),
  start: z.iso.datetime(),
  name: z.string().trim().min(1).max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .transform((value) => (value === '' ? null : value))
    .pipe(z.email().nullable()),
  phone: emptyToNull(40),
  smsConsentDeclared: checkbox,
});

export const bookingIdSchema = z.object({ bookingId: z.uuid() });
export const reassignSchema = z.object({ bookingId: z.uuid(), employeeId: z.uuid() });
export const assignEmployeesSchema = z.object({ serviceId: z.uuid(), employeeIds: z.array(z.uuid()).max(200) });
export const idSchema = z.object({ id: z.uuid() });
