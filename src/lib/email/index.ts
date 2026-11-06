import 'server-only';
import nodemailer from 'nodemailer';
import { getEnv } from '../env';
import { assertEmailHostAllowed } from './guard';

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
    ignoreTLS: true,
  });
  await transport.sendMail({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}
