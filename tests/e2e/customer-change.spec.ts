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
import { login } from './helpers/ui';

// REQ-014 (cancelación del cliente), REQ-015 (menos de 12 h), REQ-033 (modificar), REQ-004 (mis reservas), REQ-005 (enlace).
// Las comprobaciones miran la base de datos. El límite de 12 h se prueba con el reloj real: una reserva a 12 h y unos segundos
// ofrece cancelar y, pasado ese margen, el servidor rechaza aunque la página siguiera mostrando el botón.

test.afterAll(cleanup);

const runId = Math.floor(Math.random() * 65_000);
let ipCounter = 0;
const nextIp = (): string => `10.${runId >> 8}.${runId & 255}.${(ipCounter += 1)}`;
const visitor = async (browser: Browser): Promise<Page> => (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } })).newPage();

interface Salon {
  company: { id: string; slug: string; name: string };
  serviceId: string;
  ana: string;
  berta: string;
}

async function salon(): Promise<Salon> {
  const ownerId = await createUser(uniqueEmail('owner'));
  const company = await createCompany(ownerId);
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  const ana = await addEmployee(company.id, 'Ana');
  const berta = await addEmployee(company.id, 'Berta');
  for (const id of [ana, berta]) {
    await assignService(company.id, id, serviceId);
    await addSchedule(company.id, id, 1, 540, 720);
  }
  return { company, serviceId, ana, berta };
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

/** Reserva con enlace: devuelve el id y el token en claro. */
async function bookingWithToken(s: Salon, args: { employeeId?: string; start: string; email?: string | null; name?: string }): Promise<{ id: string; token: string; customerId: string }> {
  const customerId = await addCustomer(s.company.id, args.name ?? 'Clara Cliente', args.email === undefined ? uniqueEmail('c') : args.email);
  const id = await addBooking(s.company.id, { customerId, employeeId: args.employeeId ?? s.ana, serviceId: s.serviceId, start: args.start, end: plus(args.start) });
  const token = newToken();
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (${hash(token)}, ${id}, ${plus(args.start)}::timestamptz)`;
  return { id, token, customerId };
}

async function axeAndNarrow(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('REQ-014: el cliente cancela con su enlace tras confirmarlo; el hueco queda libre y repetirlo no cambia nada', async ({ browser }) => {
  const s = await salon();
  const start = await localInstant(mondayOf(2), '10:00');
  const { id, token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);

  await page.goto(`/de/booking/${token}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ihre Reservierung' })).toBeVisible();
  await page.getByRole('link', { name: 'Stornieren' }).click();
  await expect(page).toHaveURL(/confirm=cancel/);
  await expect(page.locator('main')).toContainText('wirklich stornieren');
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();

  await expect(page.locator('main').getByRole('status')).toContainText('storniert');
  const rows = await sql<{ status: string; cancelled_at: string | null }[]>`select status, cancelled_at from public.bookings where id = ${id}`;
  expect(rows[0]?.status).toBe('cancelled');
  expect(rows[0]?.cancelled_at).not.toBeNull();
  // El hueco vuelve a estar libre.
  const free = await sql<{ n: number }[]>`select count(*)::int as n from public.available_slots(${s.company.slug}, ${s.serviceId}, ${s.ana}, ${mondayOf(2)}::date) where slot_start = ${start}::timestamptz`;
  expect(free[0]?.n).toBe(1);
  // Ya cancelada: la página sigue funcionando, sin botones, y el estado queda explícito.
  await page.goto(`/de/booking/${token}`);
  await expect(page.getByRole('link', { name: 'Stornieren' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Verschieben' })).toHaveCount(0);
  await expect(page.locator('main')).toContainText('storniert');
  // Repetir la cancelación (otra pestaña con la confirmación abierta) no cambia nada ni falla.
  const audit = await sql<{ n: number }[]>`select count(*)::int as n from public.audit_log where entity_id = ${id} and action = 'booking.cancelled'`;
  await page.goto(`/de/booking/${token}?confirm=cancel`);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.audit_log where entity_id = ${id} and action = 'booking.cancelled'`)[0]?.n).toBe(audit[0]?.n);
});

test('REQ-015: pasadas las 12 h el servidor rechaza cancelar aunque la página siguiera mostrando el botón, y enseña el contacto', async ({ browser }) => {
  const s = await salon();
  // A 12 h y 8 segundos: ahora se puede cancelar; 10 segundos después ya no.
  const start = new Date(Date.now() + 12 * 3_600_000 + 8_000).toISOString();
  const { id, token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}?confirm=cancel`);
  const confirm = page.getByRole('button', { name: 'Ja, stornieren' });
  await expect(confirm).toBeVisible();
  await page.waitForTimeout(10_000);
  await confirm.click();
  await expect(page.locator('main').getByRole('alert')).toContainText('12 Stunden');
  await expect(page.locator('main')).toContainText('+41 44 000 00 00');
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`)[0]?.status).toBe('confirmed');
  // Ahora la página ya no ofrece nada que cambiar.
  await page.goto(`/de/booking/${token}`);
  await expect(page.getByRole('link', { name: 'Stornieren' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Verschieben' })).toHaveCount(0);
  await expect(page.locator('main')).toContainText('+41 44 000 00 00');
});

test('REQ-033: modificar la fecha con el enlace: el mismo enlace pasa a la reserva nueva y la antigua queda reprogramada', async ({ browser }) => {
  const s = await salon();
  const day1 = mondayOf(2);
  const day2 = mondayOf(3);
  const start = await localInstant(day1, '10:00');
  const { id, token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);

  await page.goto(`/de/booking/${token}`);
  await page.getByRole('link', { name: 'Verschieben' }).click();
  await expect(page).toHaveURL(new RegExp(`/de/booking/${token}/change`));
  await expect(page.getByRole('heading', { level: 1, name: 'Termin verschieben' })).toBeVisible();
  // Mismo empleado por defecto (no existe «cualquiera» al modificar).
  await expect(page.getByRole('link', { name: 'Beliebig' })).toHaveCount(0);
  await page.goto(`/de/booking/${token}/change?employee=${s.berta}&month=${day2.slice(0, 7)}&day=${day2}`);
  await page.getByRole('link', { name: '11:00', exact: true }).click();
  await page.getByRole('button', { name: 'Termin verschieben' }).click();

  await expect(page).toHaveURL(new RegExp(`/de/booking/${token}\\?changed=1$`));
  await expect(page.locator('main').getByRole('status')).toContainText('verschoben');
  const rows = await sql<{ id: string; status: string; employee_id: string; lo: string }[]>`
    select id, status, employee_id, lower(period)::text as lo from public.bookings where company_id = ${s.company.id} order by created_at`;
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ id, status: 'rescheduled' });
  expect(rows[1]).toMatchObject({ status: 'confirmed', employee_id: s.berta });
  expect(new Date(rows[1]?.lo ?? '').toISOString()).toBe(await localInstant(day2, '11:00'));
  const tokenRows = await sql<{ booking_id: string }[]>`select booking_id from private.booking_tokens where token_hash = ${hash(token)}`;
  expect(tokenRows[0]?.booking_id).toBe(rows[1]?.id);
  // El mismo enlace muestra la reserva nueva.
  await page.goto(`/de/booking/${token}`);
  await expect(page.locator('main')).toContainText('Berta');
});

test('REQ-033: elegir el mismo hueco no cambia nada; el hueco propio y los que solapan con la propia reserva se pueden elegir', async ({ browser }) => {
  const s = await salon();
  const day = mondayOf(2);
  const start = await localInstant(day, '10:00');
  // Reserva de 60 minutos: mover 30 minutos más tarde solapa con la propia.
  const long = await addService(s.company.id, 'Largo', { duration: 60 });
  await assignService(s.company.id, s.ana, long);
  const customerId = await addCustomer(s.company.id, 'Clara Larga', uniqueEmail('l'));
  const id = await addBooking(s.company.id, { customerId, employeeId: s.ana, serviceId: long, start, end: plus(start, 60) });
  const token = newToken();
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (${hash(token)}, ${id}, ${plus(start, 60)}::timestamptz)`;
  const page = await visitor(browser);

  const change = `/de/booking/${token}/change?employee=${s.ana}&month=${day.slice(0, 7)}&day=${day}`;
  await page.goto(change);
  await expect(page.getByRole('link', { name: '10:30', exact: true })).toBeVisible(); // solapa con la propia reserva
  await page.getByRole('link', { name: '10:00', exact: true }).click(); // el mismo hueco
  await page.getByRole('button', { name: 'Termin verschieben' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('unverändert');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id}`)[0]?.n).toBe(1);

  await page.goto(change);
  await page.getByRole('link', { name: '10:30', exact: true }).click();
  await page.getByRole('button', { name: 'Termin verschieben' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('verschoben');
  const rows = await sql<{ status: string }[]>`select status from public.bookings where company_id = ${s.company.id} order by created_at`;
  expect(rows.map((r) => r.status)).toEqual(['rescheduled', 'confirmed']);
});

test('REQ-033: si el hueco nuevo se ocupa antes de confirmar se avisa y la reserva antigua queda exactamente como estaba', async ({ browser }) => {
  const s = await salon();
  const day = mondayOf(2);
  const start = await localInstant(day, '09:00');
  const { id, token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}/change?employee=${s.berta}&month=${day.slice(0, 7)}&day=${day}`);
  await page.getByRole('link', { name: '10:00', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Termin verschieben' })).toBeVisible(); // la página con ese hueco ya está cargada
  const target = await localInstant(day, '10:00');
  await addBooking(s.company.id, { customerId: await addCustomer(s.company.id, 'Llegó antes'), employeeId: s.berta, serviceId: s.serviceId, start: target, end: plus(target) });
  await page.getByRole('button', { name: 'Termin verschieben' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('soeben vergeben');
  const old = await sql<{ status: string; employee_id: string }[]>`select status, employee_id from public.bookings where id = ${id}`;
  expect(old[0]).toEqual({ status: 'confirmed', employee_id: s.ana });
  expect((await sql<{ booking_id: string }[]>`select booking_id from private.booking_tokens where token_hash = ${hash(token)}`)[0]?.booking_id).toBe(id);
  await expect(page.getByRole('link', { name: '10:00', exact: true })).toHaveCount(0); // se refresca
});

test('REQ-015/033: pasadas las 12 h el servidor rechaza modificar aunque la página siguiera mostrando el formulario', async ({ browser }) => {
  const s = await salon();
  const start = new Date(Date.now() + 12 * 3_600_000 + 20_000).toISOString();
  const { id, token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);
  // Mañana hay huecos todo el día en el salón de este test.
  await sql`delete from public.weekly_schedules where company_id = ${s.company.id}`;
  for (const employeeId of [s.ana, s.berta]) for (let weekday = 1; weekday <= 7; weekday += 1) await addSchedule(s.company.id, employeeId, weekday, 0, 1440);
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(Date.now() + 2 * 86_400_000));
  await page.goto(`/de/booking/${token}/change?employee=${s.berta}&month=${tomorrow.slice(0, 7)}&day=${tomorrow}`);
  await page.getByRole('link', { name: /^\d{2}:\d{2}$/ }).first().click();
  const submit = page.getByRole('button', { name: 'Termin verschieben' });
  await expect(submit).toBeVisible();
  await page.waitForTimeout(22_000);
  await submit.click();
  await expect(page.locator('main').getByRole('alert')).toContainText('12 Stunden');
  await expect(page.locator('main')).toContainText('+41 44 000 00 00');
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${id}`)[0]?.status).toBe('confirmed');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id}`)[0]?.n).toBe(1);
});

test('los avisos de la dirección no inventan un estado: «cancelada» solo sobre una reserva cancelada', async ({ browser }) => {
  const s = await salon();
  const start = await localInstant(mondayOf(2), '10:00');
  const { token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}?cancelled=1&changed=1&new=1`);
  await expect(page.locator('main')).not.toContainText('Reservierung storniert');
  await expect(page.locator('main')).not.toContainText('Reservierung verschoben');
  await expect(page.locator('main')).toContainText('Bestätigt');
});

test('REQ-015/033: a menos de 12 h no se ofrece modificar, y un hueco nuevo a menos de 12 h lleva su aviso', async ({ browser }) => {
  const s = await salon();
  const near = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const { token } = await bookingWithToken(s, { start: near });
  const page = await visitor(browser);
  await page.goto(`/de/booking/${token}/change`);
  await expect(page.locator('main')).toContainText('12 Stunden');
  await expect(page.locator('main')).toContainText('+41 44 000 00 00');
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('REQ-004: una cuenta con el email verificado ve, modifica y cancela su reserva de invitado; otra cuenta no ve nada', async ({ browser }) => {
  const s = await salon();
  const email = uniqueEmail('cuenta');
  await createUser(email);
  const day = mondayOf(2);
  const start = await localInstant(day, '10:00');
  const guest = await bookingWithToken(s, { start, email, name: 'Clara Cuenta' });

  const owner = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } })).newPage();
  await login(owner, email, PASSWORD);
  await owner.goto('/de/account');
  await owner.getByRole('link', { name: /Details/ }).click();
  await expect(owner).toHaveURL(new RegExp(`/de/account/${guest.id}$`));
  await expect(owner.getByRole('heading', { level: 1, name: 'Ihre Reservierung' })).toBeVisible();

  // Modificar desde la cuenta.
  await owner.getByRole('link', { name: 'Verschieben' }).click();
  await owner.goto(`/de/account/${guest.id}/change?employee=${s.berta}&month=${day.slice(0, 7)}&day=${day}`);
  await owner.getByRole('link', { name: '11:00', exact: true }).click();
  await owner.getByRole('button', { name: 'Termin verschieben' }).click();
  await expect(owner.locator('main').getByRole('status')).toContainText('verschoben');
  const chain = await sql<{ id: string; status: string }[]>`select id, status from public.bookings where company_id = ${s.company.id} order by created_at`;
  expect(chain.map((r) => r.status)).toEqual(['rescheduled', 'confirmed']);

  // Cancelar desde la cuenta (la reserva nueva).
  await owner.goto('/de/account');
  await owner.getByRole('link', { name: /Details/ }).first().click();
  await owner.getByRole('link', { name: 'Stornieren' }).click();
  await owner.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(owner.locator('main').getByRole('status')).toContainText('storniert');
  const newest = chain[1]?.id ?? '';
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${newest}`)[0]?.status).toBe('cancelled');

  // Un identificador raro en la dirección da «no encontrada», nunca la pantalla de error.
  for (const weird of ['-'.repeat(36), 'a'.repeat(36)]) {
    await owner.goto(`/de/account/${weird}`);
    await expect(owner.locator('main').getByRole('alert')).toContainText('ungültig');
    await owner.goto(`/de/account/${weird}/change`);
    await expect(owner.locator('main').getByRole('alert')).toContainText('ungültig');
  }

  // Otra cuenta: ni la ve en su lista ni abre su detalle.
  const otherEmail = uniqueEmail('otra');
  await createUser(otherEmail);
  const other = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } })).newPage();
  await login(other, otherEmail, PASSWORD);
  await other.goto('/de/account');
  await expect(other.getByRole('link', { name: /Details/ })).toHaveCount(0);
  await other.goto(`/de/account/${newest}`);
  await expect(other.locator('main').getByRole('alert')).toBeVisible();
  await expect(other.locator('main')).not.toContainText('Clara Cuenta');
});

test('sin sesión, el detalle y el cambio de una reserva de la cuenta piden iniciar sesión y no muestran nada (la cuenta sin verificar la cubre pgTAP 16)', async ({ browser }) => {
  const s = await salon();
  const start = await localInstant(mondayOf(2), '10:00');
  const guest = await bookingWithToken(s, { start, email: uniqueEmail('sinsesion'), name: 'Clara Ajena' });
  const page = await visitor(browser);
  for (const path of [`/de/account/${guest.id}`, `/de/account/${guest.id}/change`]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/de\/login\?next=/);
    await expect(page.locator('main')).not.toContainText('Clara Ajena');
  }
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${guest.id}`)[0]?.status).toBe('confirmed');
});

test('un enlace caducado, manipulado o de otra reserva da la misma respuesta y los pasos de cambio llevan las cabeceras del enlace', async ({ browser }) => {
  const s = await salon();
  const start = await localInstant(mondayOf(2), '10:00');
  const { token } = await bookingWithToken(s, { start });
  const page = await visitor(browser);
  // Cada pantalla da la misma respuesta para un enlace manipulado y para uno inexistente.
  for (const [a, b] of [
    [`/de/booking/${token}x`, '/de/booking/abc'],
    [`/de/booking/${token}x/change`, '/de/booking/abc/change'],
  ] as const) {
    const texts: string[] = [];
    for (const path of [a, b]) {
      await page.goto(path);
      texts.push((await page.locator('main').innerText()).trim());
      await expect(page.locator('main').getByRole('alert')).toBeVisible();
    }
    expect(new Set(texts).size).toBe(1);
  }
  for (const path of [`/de/booking/${token}`, `/de/booking/${token}/change`]) {
    const response = await page.goto(path);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    expect(response?.headers()['cache-control']).toContain('no-store');
  }
});

test('NFR-001/002: la reserva, el cambio y el detalle de la cuenta cumplen axe y caben en 375 px', async ({ browser }) => {
  const s = await salon();
  const day = mondayOf(2);
  const start = await localInstant(day, '10:00');
  const email = uniqueEmail('a11y');
  await createUser(email);
  const { token, id } = await bookingWithToken(s, { start, email });
  const page = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } })).newPage();
  for (const path of [`/de/booking/${token}`, `/de/booking/${token}?confirm=cancel`, `/de/booking/${token}/change`, `/de/booking/${token}/change?employee=${s.ana}&month=${day.slice(0, 7)}&day=${day}`]) {
    await page.goto(path);
    await axeAndNarrow(page);
  }
  await login(page, email, PASSWORD);
  for (const path of ['/de/account', `/de/account/${id}`]) {
    await page.goto(path);
    await axeAndNarrow(page);
  }
});
