import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { isLocalHost } from './guard';

export interface SmtpEnv {
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_USER?: string | undefined;
  SMTP_PASSWORD?: string | undefined;
}

/**
 * Opciones del transporte SMTP. En local (Mailpit) no hay cifrado ni usuario. Con cualquier otro servidor (solo si
 * EMAIL_REAL_ENABLED=true) el cifrado es obligatorio (TLS implícito en el 465, STARTTLS exigido en los demás) y hacen falta usuario
 * y contraseña: nunca se envía en claro ni sin autenticar.
 */
export function smtpOptions(env: SmtpEnv): SMTPTransport.Options {
  const base = {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    // Plazos cortos: un servidor de correo lento no debe dejar un aviso «enviándose» más de los 10 minutos tras los que otro
    // despachador lo reclama (y lo enviaría dos veces).
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  };
  if (isLocalHost(env.SMTP_HOST)) return { ...base, secure: false, ignoreTLS: true };
  if (!env.SMTP_USER) throw new Error('Falta SMTP_USER para el servidor de correo');
  if (!env.SMTP_PASSWORD) throw new Error('Falta SMTP_PASSWORD para el servidor de correo');
  return {
    ...base,
    secure: env.SMTP_PORT === 465,
    ...(env.SMTP_PORT === 465 ? {} : { requireTLS: true }),
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
  };
}
