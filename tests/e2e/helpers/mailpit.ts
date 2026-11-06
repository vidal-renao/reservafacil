import { z } from 'zod';

// Cliente mínimo de la API HTTP de Mailpit (el buzón de Supabase local). Cada prueba usa un email único y consulta por
// destinatario, así que las pruebas no se pisan entre sí.
const BASE = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

const searchResult = z.object({
  messages: z.array(z.object({ ID: z.string(), Subject: z.string(), To: z.array(z.object({ Address: z.string() })) })),
});
const messageResult = z.object({ HTML: z.string(), Text: z.string(), Subject: z.string() });

export interface Mail {
  subject: string;
  html: string;
  text: string;
  links: string[];
}

function linksOf(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => (m[1] ?? '').replaceAll('&amp;', '&'));
}

/** Espera el primer correo dirigido a `to` (opcionalmente con un texto en el asunto) y devuelve su contenido. */
export async function waitForMail(to: string, subjectIncludes?: string, timeoutMs = 15_000): Promise<Mail> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(`${BASE}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const found = searchResult.parse(await response.json()).messages.filter(
      (m) => m.To.some((t) => t.Address.toLowerCase() === to.toLowerCase()) && (!subjectIncludes || m.Subject.includes(subjectIncludes)),
    );
    const first = found[0];
    if (first) {
      const detail = messageResult.parse(await (await fetch(`${BASE}/api/v1/message/${first.ID}`)).json());
      return { subject: detail.Subject, html: detail.HTML, text: detail.Text, links: linksOf(detail.HTML) };
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`No llegó ningún correo para ${to}`);
}

/** Cuenta los correos dirigidos a `to` (para comprobar que NO se ha enviado ninguno). */
export async function countMails(to: string): Promise<number> {
  const response = await fetch(`${BASE}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  return searchResult.parse(await response.json()).messages.filter((m) => m.To.some((t) => t.Address.toLowerCase() === to.toLowerCase())).length;
}

export async function deleteMailsTo(to: string): Promise<void> {
  await fetch(`${BASE}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`, { method: 'DELETE' });
}
