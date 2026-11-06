import { z } from 'zod';
import { LOCALES } from './locales';

// Esquemas de todas las entradas externas de las acciones del servidor (constitución 4).
// Zod ignora los campos desconocidos: no llegan a los datos que usa la acción.

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

const password = z.string().min(10).max(200);
const locale = z.enum(LOCALES);
const token = z.string().trim().min(1).max(200);

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});

export const signupSchema = z.object({
  email,
  password,
  name: z.string().trim().max(120).default(''),
  locale,
});

export const forgotSchema = z.object({ email, locale });

export const resetPasswordSchema = z.object({ password });

export const inviteStaffSchema = z.object({ email });

export const acceptCompanySchema = z.object({
  token,
  slug: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(120),
});

export const acceptStaffSchema = z.object({
  token,
  displayName: z.string().trim().max(80).default(''),
});

export const deactivateEmployeeSchema = z.object({ employeeId: z.uuid() });

export const confirmParamsSchema = z.object({
  token_hash: z.string().min(10).max(200),
  // Solo los dos flujos que usa la aplicación: confirmar la cuenta y recuperar la contraseña.
  type: z.enum(['signup', 'recovery']),
});
