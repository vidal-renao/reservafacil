import { z } from 'zod';

// Entradas del flujo público de reserva y de las acciones del cliente (constitución 4). Zod ignora los campos desconocidos:
// la empresa nunca se lee del formulario, se obtiene del slug en el servidor.

const checkbox = z
  .string()
  .optional()
  .transform((value) => value === 'on');

export const monthParamSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const bookPublicSchema = z.object({
  serviceId: z.uuid(),
  // «any» = cualquier empleado (el servidor asigna al primero libre en un orden estable).
  employee: z.union([z.literal('any'), z.uuid()]).transform((value) => (value === 'any' ? null : value)),
  start: z.iso.datetime(),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .max(40)
    .transform((value) => (value === '' ? null : value)),
  smsConsent: checkbox,
});

export const changeBookingSchema = z.object({ start: z.iso.datetime(), employeeId: z.uuid() });
