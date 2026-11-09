import 'server-only';
import { z } from 'zod';

// Variables de entorno del servidor, validadas una vez. Los valores reales viven en .env.local (ignorado por Git) o en el
// entorno de despliegue; aquí nunca hay secretos (constitución 5).
const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  // Dirección pública de la aplicación. Los enlaces de los correos se construyen SIEMPRE desde aquí, nunca desde la
  // cabecera Host de la petición.
  APP_URL: z.url(),
  EMAIL_PROVIDER: z.enum(['local-smtp']).default('local-smtp'),
  EMAIL_REAL_ENABLED: z.enum(['true', 'false']).default('false'),
  SMTP_HOST: z.string().min(1).default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(54325),
  // Servidor de correo real (solo con EMAIL_REAL_ENABLED=true): usuario y contraseña SMTP, por ejemplo los de Resend.
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).default('ReservaFácil <no-reply@reservafacil.local>'),
  // SMS (REQ-019): en la v1 solo existe el proveedor simulado. Uno real exige SMS_REAL_ENABLED=true, que solo se configura con
  // autorización expresa de Vidal (constitución 9).
  SMS_PROVIDER: z.enum(['simulated', 'real']).default('simulated'),
  SMS_REAL_ENABLED: z.enum(['true', 'false']).default('false'),
  // Secreto compartido del despachador de avisos (/api/jobs/dispatch). Sin él, el despachador por HTTP está desactivado.
  // Se valida aparte (src/lib/notifications/auth.ts): uno corto no tumba toda la aplicación, solo deja desactivado el despachador.
  JOBS_SECRET: z.string().optional(),
  // Vercel Cron manda su propio secreto con este nombre.
  CRON_SECRET: z.string().optional(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function getEnv(): ServerEnv {
  cached ??= schema.parse(process.env);
  return cached;
}
