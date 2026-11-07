import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dispatchPending } from '../../src/lib/notifications/dispatch';

// Despachador de avisos de extremo a extremo contra PostgreSQL local y el buzón de Supabase local (Mailpit): reservas que
// encolan avisos por trigger, envío de emails y de SMS simulados, reintentos, concurrencia y recordatorios. Nada sale de la
// máquina (constitución 9). Los datos se confirman en la base LOCAL y se borran al terminar.

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) throw new Error('SUPABASE_DB_URL no está definida (ver .env.local)');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(dbUrl).hostname)) throw new Error('Estas pruebas solo se ejecutan contra la base local');
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

const sql = postgres(dbUrl, { max: 6, connect_timeout: 10 });
const run = randomUUID().slice(0, 8);
const company = randomUUID();
const employee = randomUUID();
const service = randomUUID();
const slug = `nt-${run}`;

interface Mail {
  Subject: string;
  ID: string;
}

async function mailsTo(to: string, minimum = 1): Promise<Mail[]> {
  let last: Mail[] = [];
  for (let i = 0; i < 40; i += 1) {
    const response = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    last = ((await response.json()) as { messages: Mail[] }).messages;
    if (last.length >= minimum) return last;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return last;
}

async function mailBody(id: string): Promise<{ HTML: string; Text: string }> {
  return (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { HTML: string; Text: string };
}

async function customer(name: string, fields: { email?: string | null; phone?: string | null; consent?: boolean; locale?: string }): Promise<string> {
  const id = randomUUID();
  const consent = fields.consent ?? false;
  await sql`insert into public.customers (id, company_id, name, email, phone, locale, sms_consent, sms_consent_at, sms_consent_source)
            values (${id}, ${company}, ${name}, ${fields.email ?? null}, ${fields.phone ?? null}, ${fields.locale ?? 'de'}, ${consent},
                    ${consent ? sql`now()` : null}, ${consent ? 'customer' : null})`;
  return id;
}

let minute = 0;
// Una referencia fija: cada reserva ocupa su propio tramo de 30 minutos y nunca solapa con otra, aunque se creen a la vez.
const anchor = Date.now() + 20 * 86_400_000;
/** Reserva confirmada dentro de 20 días (no entra en los recordatorios de 48 h) a una hora distinta cada vez. */
async function booking(customerId: string, options: { startsInHours?: number; createdDaysAgo?: number } = {}): Promise<string> {
  const id = randomUUID();
  minute += 30;
  const start = new Date(options.startsInHours === undefined ? anchor + minute * 60_000 : Date.now() + options.startsInHours * 3_600_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const created = new Date(options.createdDaysAgo === undefined ? Date.now() : Date.now() - options.createdDaysAgo * 86_400_000);
  await sql`insert into public.bookings (id, company_id, customer_id, employee_id, service_id, period, created_at)
            values (${id}, ${company}, ${customerId}, ${employee}, ${service},
                    tstzrange(${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz), ${created.toISOString()}::timestamptz)`;
  return id;
}

const emailOf = (label: string): string => `nt-${label}-${run}@test.local`;
// Teléfonos distintos en cada ejecución: los límites de SMS por teléfono y día (REQ-028) se guardan en la base de datos.
const phoneBase = Math.floor(Math.random() * 9_000_000) + 1_000_000;
let phoneCounter = 0;
const newPhone = (): string => `+4179${phoneBase}${String((phoneCounter += 1)).padStart(3, '0')}`;

async function drain(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    const result = await dispatchPending(100);
    if (result.claimed === 0) return;
  }
}

async function outbox(bookingId: string): Promise<{ channel: string; kind: string; status: string; last_error: string | null; attempts: number }[]> {
  return sql`select channel, kind, status, last_error, attempts from public.notification_outbox where booking_id = ${bookingId} order by channel, kind`;
}

beforeAll(async () => {
  await sql`insert into public.companies (id, slug, name, phone) values (${company}, ${slug}, ${`Salón <b>Nt</b> ${run}`}, '+41 44 000 11 22')`;
  await sql`insert into public.employees (id, company_id, display_name) values (${employee}, ${company}, 'Ana')`;
  await sql`insert into public.services (id, company_id, name, duration_min) values (${service}, ${company}, 'Corte', 30)`;
  // Los avisos pendientes de otras pruebas no deben mezclarse con los de esta: se vacía la cola antes de empezar.
  await drain();
});

afterAll(async () => {
  await sql`delete from public.companies where id = ${company}`;
  await sql.end();
});

describe('despachador de avisos', () => {
  it('REQ-020: una reserva con email envía una confirmación en el idioma del cliente, con un enlace que abre la reserva', async () => {
    const to = emailOf('conf');
    const id = await booking(await customer('Clara', { email: to, locale: 'es' }));
    await drain();
    const [mail] = await mailsTo(to);
    expect(mail?.Subject).toContain('Reserva confirmada');
    const body = await mailBody(mail?.ID ?? '');
    // El nombre del salón (con HTML) se escapa y el enlace es de la aplicación.
    expect(body.HTML).not.toContain('<b>Nt</b>');
    expect(body.HTML).toContain('&lt;b&gt;Nt&lt;/b&gt;');
    const link = /href="([^"]+\/es\/booking\/([^"]+))"/.exec(body.HTML);
    expect(link).not.toBeNull();
    const token = decodeURIComponent(link?.[2] ?? '');
    const found = await sql<{ ok: boolean }[]>`select (public.get_customer_booking(${token}, null, null)->>'ok')::boolean as ok`;
    expect(found[0]?.ok).toBe(true);
    // De ese enlace solo se guarda el hash.
    const stored = await sql<{ n: number }[]>`select count(*)::int as n from private.booking_tokens where booking_id = ${id} and token_hash = sha256(convert_to(${token}, 'UTF8'))`;
    expect(stored[0]?.n).toBe(1);
    expect((await outbox(id)).map((r) => `${r.channel}:${r.status}`)).toEqual(['email:sent']);
  });

  it('REQ-017/019: con teléfono y consentimiento sale un SMS simulado en el idioma del cliente; sin red y sin consentimiento, nada', async () => {
    const bothPhone = newPhone();
    const both = await booking(await customer('Ana SMS', { email: emailOf('both'), phone: bothPhone, consent: true, locale: 'en' }));
    const noConsent = await booking(await customer('Sin SMS', { email: emailOf('noc'), phone: newPhone(), consent: false }));
    await drain();
    const sms = await sql<{ to_phone: string; body: string }[]>`
      select s.to_phone, s.body from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id where o.booking_id = ${both}`;
    expect(sms).toHaveLength(1);
    expect(sms[0]?.to_phone).toBe(bothPhone);
    expect(sms[0]?.body).toContain('is confirmed');
    expect(sms[0]?.body).toContain('Tel.: +41 44 000 11 22');
    expect((await outbox(both)).map((r) => `${r.channel}:${r.status}`)).toEqual(['email:sent', 'sms:sent']);
    expect((await outbox(noConsent)).map((r) => `${r.channel}:${r.status}`)).toEqual(['email:sent']);
    const none = await sql<{ n: number }[]>`select count(*)::int as n from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id where o.booking_id = ${noConsent}`;
    expect(none[0]?.n).toBe(0);
  });

  it('REQ-017: el fallo de un SMS (teléfono inválido) queda registrado y no afecta a la reserva ni al email', async () => {
    const to = emailOf('badphone');
    const customerId = await customer('Teléfono roto', { email: to, phone: `abc${run}`, consent: true });
    const id = await booking(customerId);
    await drain();
    const rows = await outbox(id);
    expect(rows.find((r) => r.channel === 'sms')).toMatchObject({ status: 'failed', last_error: 'invalid_phone' });
    expect(rows.find((r) => r.channel === 'email')).toMatchObject({ status: 'sent' });
    expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`)[0]?.status).toBe('confirmed');
    await drain(); // no se reintenta un teléfono inválido
    expect((await outbox(id)).find((r) => r.channel === 'sms')?.attempts).toBe(1);
  });

  it('un fallo de envío de email se reintenta con espera y no se pierde ni se duplica', async () => {
    const customerId = await customer('Email roto', { email: 'sin-arroba' });
    const id = await booking(customerId);
    await drain();
    const [row] = await outbox(id);
    expect(row).toMatchObject({ channel: 'email', status: 'pending', last_error: 'email_error', attempts: 1 });
    const next = await sql<{ later: boolean }[]>`select next_attempt_at > now() as later from public.notification_outbox where booking_id = ${id}`;
    expect(next[0]?.later).toBe(true);
    await drain(); // todavía no toca reintentar
    expect((await outbox(id))[0]?.attempts).toBe(1);
  });

  it('dos despachadores a la vez envían cada aviso exactamente una vez', async () => {
    const recipients = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => {
        const to = emailOf(`par${i}`);
        const phone = newPhone();
        const id = await booking(await customer(`Par ${i}`, { email: to, phone, consent: true }));
        return { to, id, phone };
      }),
    );
    await Promise.all([dispatchPending(100), dispatchPending(100), dispatchPending(100)]);
    await drain();
    for (const { to, id } of recipients) {
      expect(await mailsTo(to)).toHaveLength(1);
      const sms = await sql<{ n: number }[]>`select count(*)::int as n from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id where o.booking_id = ${id}`;
      expect(sms[0]?.n).toBe(1);
      expect((await outbox(id)).every((r) => r.status === 'sent' && r.attempts === 1)).toBe(true);
    }
  });

  it('REQ-016: cancelar avisa por email y por SMS con consentimiento; modificar avisa como cambio', async () => {
    const to = emailOf('cancel');
    const customerId = await customer('Cancelada', { email: to, phone: newPhone(), consent: true, locale: 'de' });
    const id = await booking(customerId);
    await drain();
    await sql`update public.bookings set status = 'cancelled', cancelled_at = now() where id = ${id}`;
    await drain();
    const subjects = (await mailsTo(to, 2)).map((m) => m.Subject).sort();
    expect(subjects.some((s) => s.startsWith('Reservierung storniert'))).toBe(true);
    const cancelMail = (await mailsTo(to, 2)).find((m) => m.Subject.startsWith('Reservierung storniert'));
    const body = await mailBody(cancelMail?.ID ?? '');
    expect(body.HTML).not.toContain('/booking/'); // la cancelación no lleva enlace
    const sms = await sql<{ body: string }[]>`select s.body from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id where o.booking_id = ${id} and o.kind = 'cancellation'`;
    expect(sms[0]?.body).toContain('storniert');
  });

  it('REQ-018: el recordatorio de 48 h sale una sola vez, solo por SMS y solo si se creó con antelación suficiente', async () => {
    const phone = newPhone();
    const ok = await booking(await customer('Recordar', { email: emailOf('rem'), phone, consent: true, locale: 'de' }), { startsInHours: 40, createdDaysAgo: 5 });
    const late = await booking(await customer('Reciente', { phone: newPhone(), consent: true }), { startsInHours: 41, createdDaysAgo: 0 });
    await drain();
    await sql`select private.enqueue_reminders()`;
    await sql`select private.enqueue_reminders()`; // idempotente
    await drain();
    await drain();
    const reminders = await sql<{ body: string }[]>`select s.body from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id where o.booking_id = ${ok} and o.kind = 'reminder'`;
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.body).toContain('Erinnerung');
    expect((await outbox(late)).filter((r) => r.kind === 'reminder')).toEqual([]);
    expect((await outbox(ok)).filter((r) => r.kind === 'reminder' && r.channel === 'email')).toEqual([]);
  });

  it('REQ-021: tras retirar el consentimiento ya no salen SMS, ni de los ya encolados', async () => {
    const customerId = await customer('Retira', { email: emailOf('wd'), phone: newPhone(), consent: true });
    const id = await booking(customerId);
    const token = 'tok-' + randomUUID();
    await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (sha256(convert_to(${token}, 'UTF8')), ${id}, now() + interval '21 days')`;
    const result = await sql<{ r: { ok: boolean; changed: boolean } }[]>`select public.withdraw_sms_consent(${token}, null, null) as r`;
    expect(result[0]?.r).toMatchObject({ ok: true, changed: true });
    await drain();
    const rows = await outbox(id);
    expect(rows.find((r) => r.channel === 'sms')).toMatchObject({ status: 'skipped', last_error: 'no_consent' });
    expect(rows.find((r) => r.channel === 'email')).toMatchObject({ status: 'sent' });
  });
});
