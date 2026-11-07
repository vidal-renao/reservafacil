import 'server-only';
import nodemailer from 'nodemailer';
import { getEnv } from '../env';
import { assertEmailHostAllowed, isLocalHost } from './guard';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Envío de correo por SMTP. En local es el buzón de Supabase (Mailpit), que captura los mensajes sin enviarlos.
 * Un servidor que no sea local exige EMAIL_REAL_ENABLED=true (constitución 9). Hasta T-08 el envío es síncrono desde
 * el servidor; entonces pasa a la cola de avisos.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  const env = getEnv();
  assertEmailHostAllowed(env.SMTP_HOST, env.EMAIL_REAL_ENABLED === 'true');
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    // Plazos cortos: un servidor de correo lento no debe dejar un aviso «enviándose» más de los 10 minutos tras los que otro
    // despachador lo reclama (y lo enviaría dos veces).
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // Mailpit local no usa TLS. Con cualquier otro servidor (solo si EMAIL_REAL_ENABLED=true) el cifrado es obligatorio.
    ...(isLocalHost(env.SMTP_HOST) ? { ignoreTLS: true } : { requireTLS: true }),
  });
  await transport.sendMail({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}
