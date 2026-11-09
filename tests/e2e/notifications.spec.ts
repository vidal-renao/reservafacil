import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addEmployee,
  addSchedule,
  addService,
  assignService,
  cleanup,
  createCompany,
  createUser,
  hash,
  newToken,
  PASSWORD,
  sql,
  uniqueEmail,
} from './helpers/backend';
import { waitForMail } from './helpers/mailpit';
import { login } from './helpers/ui';

// REQ-016/017/019/020/021: los avisos por email y SMS simulado de extremo a extremo (reservar, cancelar, modificar, cancelación
// del salón, consentimiento) y el despachador por HTTP. Los emails se leen del buzón de Supabase local (Mailpit); los SMS, de la
// tabla de SMS simulados. Nada sale de la máquina (constitución 9).

test.afterAll(cleanup);

const runId = Math.floor(Math.random() * 65_000);
let ipCounter = 0;
const nextIp = (): string => `10.${runId >> 8}.${runId & 255}.${(ipCounter += 1)}`;
const phoneBase = Math.floor(Math.random() * 9_000_000) + 1_000_000;
let phoneCounter = 0;
const newPhone = (): string => `+4179${phoneBase}${String((phoneCounter += 1)).padStart(3, '0')}`;

async function visitor(browser: Browser): Promise<Page> {
  return (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } })).newPage();
}

interface Salon {
  company: { id: string; slug: string; name: string };
  serviceId: string;
  ana: string;
  berta: string;
  ownerEmail: string;
}

async function salon(): Promise<Salon> {
  const ownerEmail = uniqueEmail('owner');
  const ownerId = await createUser(ownerEmail);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  const ana = await addEmployee(company.id, 'Ana');
  const berta = await addEmployee(company.id, 'Berta');
  for (const id of [ana, berta]) {
    await assignService(company.id, id, serviceId);
    await addSchedule(company.id, id, 1, 540, 720);
  }
  return { company, serviceId, ana, berta, ownerEmail };
}

function mondayOf(weeksAhead: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7 * weeksAhead);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function localInstant(day: string, time: string): Promise<string> {
  const rows = await sql<{ t: string }[]>`select ((${day}::date + ${time}::time) at time zone 'Europe/Zurich')::text as t`;
  return new Date(rows[0]?.t ?? '').toISOString();
}

const plus = (iso: string, minutes = 30): string => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

async function waitFor<T>(read: () => Promise<T | undefined>, what: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`No apareció: ${what}`);
}

/** SMS simulados de una reserva, por tipo de aviso. */
async function smsOf(bookingId: string, kind: string): Promise<{ to_phone: string; body: string }[]> {
  return sql<{ to_phone: string; body: string }[]>`
    select s.to_phone, s.body from private.sms_simulated s join public.notification_outbox o on o.id = s.outbox_id
    where o.booking_id = ${bookingId} and o.kind = ${kind}`;
}

async function customerWith(companyId: string, fields: { email: string | null; phone?: string | null; consent?: boolean; name?: string; locale?: string }): Promise<string> {
  const id = await addCustomer(companyId, fields.name ?? 'Clara Cliente', fields.email);
  await sql`update public.customers set phone = ${fields.phone ?? null}, locale = ${fields.locale ?? 'de'},
            sms_consent = ${fields.consent ?? false}, sms_consent_at = ${fields.consent ? sql`now()` : null}, sms_consent_source = ${fields.consent ? 'customer' : null}
            where id = ${id}`;
  return id;
}

async function bookingWithToken(s: Salon, args: { customerId: string; employeeId?: string; start: string }): Promise<{ id: string; token: string }> {
  const id = await addBooking(s.company.id, { customerId: args.customerId, employeeId: args.employeeId ?? s.ana, serviceId: s.serviceId, start: args.start, end: plus(args.start) });
  const token = newToken();
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (${hash(token)}, ${id}, ${plus(args.start)}::timestamptz)`;
  return { id, token };
}

test('REQ-005/017/020: reservar envía el email con un enlace que abre la reserva y un SMS simulado en el idioma del cliente', async ({ browser }) => {
  const s = await salon();
  const day = mondayOf(2);
  const email = uniqueEmail('cliente');
  const phone = newPhone();
  const page = await visitor(browser);

  await page.goto(`/de/${s.company.slug}/book?service=${s.serviceId}&employee=any&month=${day.slice(0, 7)}&day=${day}`);
  await page.getByRole('link', { name: '09:00', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Clara Aviso');
  await page.getByLabel('E-Mail', { exact: true }).fill(email);
  await page.getByLabel('Telefon (optional)').fill(phone);
  await page.getByLabel('Ja, ich möchte SMS zu meiner Reservierung erhalten').check();
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click();
  await expect(page).toHaveURL(/\/booking\//);

  const mail = await waitForMail(email, 'Reservierung bestätigt');
  expect(mail.subject).toContain(s.company.name);
  const link = mail.links.find((href) => href.includes('/de/booking/'));
  expect(link).toBeDefined();
  expect(new URL(link ?? '').origin).toBe('http://localhost:3100');
  // El enlace del email es distinto del de la página de confirmación y también abre la reserva.
  const other = await visitor(browser);
  await other.goto(link ?? '');
  await expect(other.getByRole('heading', { level: 1, name: 'Ihre Reservierung' })).toBeVisible();
  await expect(other.locator('main')).toContainText('Corte');
  expect(link).not.toBe(page.url().split('?')[0]);

  const booking = (await sql<{ id: string }[]>`select id from public.bookings where company_id = ${s.company.id}`)[0]?.id ?? '';
  const sms = await waitFor(async () => {
    const rows = await smsOf(booking, 'confirmation');
    return rows.length > 0 ? rows : undefined;
  }, 'el SMS simulado');
  expect(sms).toHaveLength(1);
  expect(sms[0]?.to_phone).toBe(phone);
  expect(sms[0]?.body).toContain('bestätigt');
  expect(sms[0]?.body).not.toContain('http'); // el SMS no lleva enlaces
  const statuses = await sql<{ channel: string; status: string }[]>`select channel, status from public.notification_outbox where booking_id = ${booking} order by channel`;
  expect(statuses).toEqual([{ channel: 'email', status: 'sent' }, { channel: 'sms', status: 'sent' }]);
});

test('REQ-016/020: cuando el cliente cancela con su enlace recibe el email de cancelación y no un SMS (R-01 de T-10)', async ({ browser }) => {
  const s = await salon();
  const email = uniqueEmail('cancela');
  const customerId = await customerWith(s.company.id, { email, phone: newPhone(), consent: true });
  const start = await localInstant(mondayOf(2), '10:00');
  const { id, token } = await bookingWithToken(s, { customerId, start });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}?confirm=cancel`);
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('storniert');

  const mail = await waitForMail(email, 'Reservierung storniert');
  expect(mail.html).not.toContain('/booking/'); // nada que cambiar: sin enlace
  // Quien cancela ya lo ve en pantalla: no se le manda un SMS (reservar con el teléfono de un tercero y cancelar en bucle
  // enviaría SMS sin tope; las cancelaciones están exentas del límite). Se espera a que el despachador procese la cola.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  expect(await smsOf(id, 'cancellation')).toHaveLength(0);
  const queued = await sql<{ n: number }[]>`select count(*)::int as n from public.notification_outbox where booking_id = ${id} and kind = 'cancellation' and channel = 'sms'`;
  expect(queued[0]?.n).toBe(0);
  // La confirmación pendiente de esa reserva ya no tiene sentido y no se envía.
  const confirmation = await sql<{ status: string; last_error: string | null }[]>`select status, last_error from public.notification_outbox where booking_id = ${id} and kind = 'confirmation' order by channel`;
  expect(confirmation.every((r) => r.status === 'skipped' && r.last_error === 'obsolete')).toBe(true);
});

test('REQ-033/020: modificar la fecha avisa de la reserva nueva con un enlace que la abre', async ({ browser }) => {
  const s = await salon();
  const email = uniqueEmail('modifica');
  const customerId = await customerWith(s.company.id, { email, locale: 'es' });
  const day = mondayOf(2);
  const { token } = await bookingWithToken(s, { customerId, start: await localInstant(day, '09:00') });
  const page = await visitor(browser);
  await page.goto(`/es/booking/${token}/change?employee=${s.berta}&month=${day.slice(0, 7)}&day=${day}`);
  await page.getByRole('link', { name: '11:00', exact: true }).click();
  await page.getByRole('button', { name: 'Mover la cita' }).click();
  await expect(page).toHaveURL(/changed=1/);

  const mail = await waitForMail(email, 'Reserva modificada');
  expect(mail.text).toContain('Berta');
  const link = mail.links.find((href) => href.includes('/es/booking/'));
  const other = await visitor(browser);
  await other.goto(link ?? '');
  await expect(other.locator('main')).toContainText('Berta');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.notification_outbox o join public.bookings b on b.id = o.booking_id where b.company_id = ${s.company.id} and o.kind = 'cancellation'`)[0]?.n).toBe(0);
});

test('REQ-016: el salón cancela y el cliente recibe el aviso; sin ningún canal el panel pide avisar en persona', async ({ browser }) => {
  const s = await salon();
  const page = await (await browser.newContext()).newPage();
  await login(page, s.ownerEmail, PASSWORD);
  const day = mondayOf(2);

  const email = uniqueEmail('salon');
  const withChannels = await customerWith(s.company.id, { email, phone: newPhone(), consent: true, name: 'Con Canales' });
  const alone = await customerWith(s.company.id, { email: null, name: 'Sin Canales' });
  const a = await bookingWithToken(s, { customerId: withChannels, start: await localInstant(day, '09:00') });
  const b = await bookingWithToken(s, { customerId: alone, start: await localInstant(day, '10:00') });

  await page.goto('/de/dashboard/calendar?view=upcoming');
  await page.getByRole('listitem').filter({ hasText: 'Con Canales' }).getByRole('link', { name: 'Stornieren' }).click();
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('benachrichtigt: E-Mail + SMS');
  await waitForMail(email, 'Reservierung storniert');
  expect((await waitFor(async () => (await smsOf(a.id, 'cancellation')).length > 0 ? true : undefined, 'el SMS'))).toBe(true);

  await page.goto('/de/dashboard/calendar?view=upcoming');
  await page.getByRole('link', { name: 'Stornieren' }).click();
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('persönlich');
  const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.notification_outbox where booking_id = ${b.id}`;
  expect(rows[0]?.n).toBe(0); // sin canal no se encola nada
});

test('REQ-021: el cliente retira el consentimiento de SMS desde su reserva y deja de recibirlos; la reserva sigue', async ({ browser }) => {
  const s = await salon();
  const email = uniqueEmail('retira');
  const customerId = await customerWith(s.company.id, { email, phone: newPhone(), consent: true });
  const { id, token } = await bookingWithToken(s, { customerId, start: await localInstant(mondayOf(2), '10:00') });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}`);
  await expect(page.locator('main')).toContainText('SMS zu dieser Reservierung');
  await page.getByRole('button', { name: 'SMS-Zustimmung widerrufen' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('widerrufen');
  await expect(page.locator('main')).toContainText('keine SMS zu dieser Reservierung');
  await expect(page.getByRole('button', { name: 'SMS-Zustimmung widerrufen' })).toHaveCount(0);
  expect((await sql<{ sms_consent: boolean }[]>`select sms_consent from public.customers where id = ${customerId}`)[0]?.sms_consent).toBe(false);
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`)[0]?.status).toBe('confirmed');

  // Cancelar después: llega el email pero ningún SMS.
  await page.goto(`/de/booking/${token}?confirm=cancel`);
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await waitForMail(email, 'Reservierung storniert');
  expect(await smsOf(id, 'cancellation')).toHaveLength(0);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.notification_outbox where booking_id = ${id} and channel = 'sms' and kind = 'cancellation'`)[0]?.n).toBe(0);
});

test('REQ-021: la reserva muestra el estado del consentimiento solo si hay teléfono, y cumple axe y 375 px', async ({ browser }) => {
  const s = await salon();
  const day = mondayOf(2);
  const on = await bookingWithToken(s, { customerId: await customerWith(s.company.id, { email: uniqueEmail('on'), phone: newPhone(), consent: true }), start: await localInstant(day, '09:00') });
  const off = await bookingWithToken(s, { customerId: await customerWith(s.company.id, { email: uniqueEmail('off'), phone: newPhone(), consent: false }), start: await localInstant(day, '10:00') });
  const none = await bookingWithToken(s, { customerId: await customerWith(s.company.id, { email: uniqueEmail('none') }), start: await localInstant(day, '11:00') });
  const page = await visitor(browser);

  await page.goto(`/de/booking/${off.token}`);
  await expect(page.locator('main')).toContainText('keine SMS zu dieser Reservierung');
  await expect(page.getByRole('button', { name: 'SMS-Zustimmung widerrufen' })).toHaveCount(0);
  await page.goto(`/de/booking/${none.token}`);
  await expect(page.locator('main')).not.toContainText('SMS');
  await page.goto(`/de/booking/${on.token}`);
  await expect(page.getByRole('button', { name: 'SMS-Zustimmung widerrufen' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('el despachador por HTTP exige el secreto compartido y envía lo pendiente sin devolver datos de avisos', async ({ request }) => {
  const secret = process.env.JOBS_SECRET ?? '';
  expect(secret.length).toBeGreaterThanOrEqual(32);
  const s = await salon();
  const email = uniqueEmail('worker');
  // Una reserva creada directamente en la base de datos encola su aviso por trigger, sin que ninguna acción lo envíe.
  const customerId = await customerWith(s.company.id, { email });
  await bookingWithToken(s, { customerId, start: await localInstant(mondayOf(3), '10:00') });

  const wrong: Record<string, string>[] = [{}, { authorization: 'Bearer ' }, { authorization: `Bearer ${secret}x` }, { authorization: `Basic ${secret}` }, { authorization: secret }];
  for (const headers of wrong) {
    const response = await request.post('/api/jobs/dispatch', { headers });
    expect(response.status()).toBe(401);
    expect(await response.text()).toBe('');
  }
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.notification_outbox o join public.bookings b on b.id = o.booking_id where b.company_id = ${s.company.id} and o.status = 'sent'`)[0]?.n).toBe(0);

  const response = await request.post('/api/jobs/dispatch', { headers: { authorization: `Bearer ${secret}` } });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toContain('no-store');
  const body = (await response.json()) as Record<string, number>;
  expect(Object.keys(body).sort()).toEqual(['claimed', 'failed', 'retried', 'sent']);
  expect(body.claimed).toBeGreaterThan(0);
  await waitForMail(email, 'Reservierung bestätigt');

  // GET también (los planificadores externos suelen llamar con GET) y vacío no es un error.
  const again = await request.get('/api/jobs/dispatch', { headers: { authorization: `Bearer ${secret}` } });
  expect(again.status()).toBe(200);
});
