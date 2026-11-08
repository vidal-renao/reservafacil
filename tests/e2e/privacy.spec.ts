import { createHash } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addService,
  addStaffUser,
  assignService,
  cleanup,
  createCompany,
  createUser,
  PASSWORD,
  sql,
  uniqueEmail,
} from './helpers/backend';
import { login } from './helpers/ui';

// REQ-029: exportar y eliminar (anonimizar) los datos personales de una persona en una empresa, por el owner y por el propio
// cliente. Las comprobaciones miran la base de datos.

test.afterAll(cleanup);

interface Salon {
  page: Page;
  company: { id: string; slug: string; name: string };
  ownerEmployeeId: string;
  serviceId: string;
  ownerEmail: string;
}

async function salon(browser: Browser): Promise<Salon> {
  const ownerEmail = uniqueEmail('owner');
  const ownerId = await createUser(ownerEmail);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const ownerEmployeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, ownerEmployeeId, serviceId);
  const page = await (await browser.newContext()).newPage();
  await login(page, ownerEmail, PASSWORD);
  return { page, company, ownerEmployeeId, serviceId, ownerEmail };
}

const plus = (iso: string, minutes = 30): string => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
const inDays = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString();

async function person(s: Salon, name: string, email: string, phone: string | null, bookings: { days: number; status?: 'confirmed' | 'cancelled' }[]): Promise<{ customerId: string; bookingIds: string[] }> {
  const customerId = await addCustomer(s.company.id, name, email);
  if (phone) await sql`update public.customers set phone = ${phone}, sms_consent = true, sms_consent_at = now(), sms_consent_source = 'customer' where id = ${customerId}`;
  const bookingIds: string[] = [];
  for (const [i, b] of bookings.entries()) {
    const start = new Date(new Date(inDays(b.days)).getTime() + i * 3_600_000).toISOString();
    const id = await addBooking(s.company.id, { customerId, employeeId: s.ownerEmployeeId, serviceId: s.serviceId, start, end: plus(start) });
    if (b.status === 'cancelled') await sql`update public.bookings set status = 'cancelled', cancelled_at = now() where id = ${id}`;
    bookingIds.push(id);
  }
  // Los avisos que el trigger encola se dan por enviados (en la vida real los envía el despachador).
  await sql`update public.notification_outbox set status = 'sent', sent_at = now() where booking_id = any(${bookingIds}::uuid[])`;
  return { customerId, bookingIds };
}

async function axeAndNarrow(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('REQ-029: el owner ve a las personas de su empresa (las fichas del mismo email se agrupan) y busca', async ({ browser }) => {
  const s = await salon(browser);
  const email = uniqueEmail('pia');
  await person(s, 'Pia Primera', email, null, [{ days: -3 }]);
  await person(s, 'Pia Segunda', email.toUpperCase(), '+41791119001', [{ days: -2 }, { days: -1, status: 'cancelled' }]);
  await person(s, 'Quentin Otro', uniqueEmail('quentin'), null, [{ days: -5 }]);

  await s.page.goto('/de/dashboard/customers');
  await expect(s.page.getByRole('heading', { level: 1, name: 'Kunden' })).toBeVisible();
  const people = s.page.getByRole('list', { name: 'Personen' }).getByRole('listitem');
  await expect(people).toHaveCount(2);
  await expect(people.filter({ hasText: 'Pia' })).toContainText('3 Reservierungen');
  await expect(people.filter({ hasText: 'Quentin' })).toContainText('1 Reservierung');

  await s.page.getByLabel('Suche').fill('quent');
  await s.page.getByRole('button', { name: 'Suchen' }).click();
  await expect(people).toHaveCount(1);
  await expect(people.first()).toContainText('Quentin');
  await axeAndNarrow(s.page);
});

test('REQ-029: el owner exporta los datos de una persona en un archivo JSON, sin datos de otras personas ni enlaces', async ({ browser }) => {
  const s = await salon(browser);
  const email = uniqueEmail('exporta');
  const mine = await person(s, 'Eva Exporta', email, '+41791119002', [{ days: 3 }]);
  await person(s, 'Otra Persona', uniqueEmail('otra'), null, [{ days: 4 }]);
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (sha256(convert_to('token-exporta', 'UTF8')), ${mine.bookingIds[0] ?? ''}, now() + interval '4 days')`;

  await s.page.goto('/de/dashboard/customers');
  await s.page.getByRole('listitem').filter({ hasText: 'Eva Exporta' }).getByRole('link', { name: /Details/ }).click();
  await expect(s.page.getByRole('heading', { level: 1, name: 'Kundendaten' })).toBeVisible();
  const [download] = await Promise.all([s.page.waitForEvent('download'), s.page.getByRole('link', { name: 'Daten exportieren' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^reservafacil-.*\.json$/);
  const path = await download.path();
  const { readFileSync } = await import('node:fs');
  const raw = readFileSync(path, 'utf8');
  const data = JSON.parse(raw) as { ok: boolean; customers: { name: string; email: string; phone: string }[]; bookings: unknown[]; messages: unknown[] };
  expect(data).not.toHaveProperty('ok');
  expect(data.customers).toHaveLength(1);
  expect(data.customers[0]).toMatchObject({ name: 'Eva Exporta', email, phone: '+41791119002' });
  expect(data.bookings).toHaveLength(1);
  expect(raw).not.toContain('Otra Persona');
  expect(raw).not.toContain(createHash('sha256').update('token-exporta').digest('hex'));
  expect(raw).not.toMatch(/token/i);
  // Queda en la auditoría, atribuido al owner.
  const audit = await sql<{ n: number }[]>`select count(*)::int as n from public.audit_log where company_id = ${s.company.id} and action = 'customer.exported' and actor_ref is not null`;
  expect(audit[0]?.n).toBe(1);
  // La descarga nunca se cachea ni se interpreta como otra cosa.
  const again = await s.page.request.get(download.url());
  expect(again.headers()['cache-control']).toBe('no-store');
  expect(again.headers()['x-content-type-options']).toBe('nosniff');
  expect(again.headers()['content-type']).toContain('application/json');
});

test('REQ-029: anonimizar pide confirmación, se niega mientras haya reservas futuras y, una vez canceladas, borra el contacto y conserva el historial', async ({ browser }) => {
  const s = await salon(browser);
  const email = uniqueEmail('borra');
  const p = await person(s, 'Bruno Borrar', email, '+41791119003', [{ days: -4 }, { days: 6 }]);
  const other = await person(s, 'Carla Conserva', uniqueEmail('conserva'), null, [{ days: 8 }]);
  const past = p.bookingIds[0] ?? '';
  const future = p.bookingIds[1] ?? '';

  await s.page.goto('/de/dashboard/customers');
  await s.page.getByRole('listitem').filter({ hasText: 'Bruno Borrar' }).getByRole('link', { name: /Details/ }).click();
  await s.page.getByRole('link', { name: 'Daten anonymisieren' }).click();
  await expect(s.page.locator('main').getByRole('alert')).toContainText('unwiderruflich');
  expect((await sql<{ name: string }[]>`select name from public.customers where id = ${p.customerId}`)[0]?.name).toBe('Bruno Borrar'); // nada sin confirmar

  // Con una reserva futura confirmada se niega y explica qué hacer.
  await s.page.getByRole('button', { name: 'Ja, anonymisieren' }).click();
  await expect(s.page.locator('main').getByRole('alert')).toContainText('künftige Reservierungen');
  expect((await sql<{ name: string }[]>`select name from public.customers where id = ${p.customerId}`)[0]?.name).toBe('Bruno Borrar');

  // Cancelada la reserva futura (y enviado su aviso), ya se puede.
  await sql`update public.bookings set status = 'cancelled', cancelled_at = now() where id = ${future}`;
  await s.page.goto(`/de/dashboard/customers/${p.customerId}?confirm=anonymize`);
  await s.page.getByRole('button', { name: 'Ja, anonymisieren' }).click();
  await expect(s.page.locator('main').getByRole('alert')).toContainText('Benachrichtigungen');
  await sql`update public.notification_outbox set status = 'sent', sent_at = now() where booking_id = ${future}`;
  await s.page.goto(`/de/dashboard/customers/${p.customerId}?confirm=anonymize`);
  await s.page.getByRole('button', { name: 'Ja, anonymisieren' }).click();
  await expect(s.page.locator('main').getByRole('status')).toContainText('Daten anonymisiert');

  const fichas = await sql<{ name: string; email: string | null; phone: string | null; sms_consent: boolean; anonymized_at: string | null }[]>`
    select name, email::text as email, phone, sms_consent, anonymized_at::text from public.customers where id = ${p.customerId}`;
  expect(fichas[0]).toMatchObject({ name: '[eliminado]', email: null, phone: null, sms_consent: false });
  expect(fichas[0]?.anonymized_at).not.toBeNull();
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where id in (${past}, ${future})`)[0]?.n).toBe(2); // el historial se conserva
  expect((await sql<{ name: string }[]>`select name from public.customers where id = ${other.customerId}`)[0]?.name).toBe('Carla Conserva');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from private.actor_refs where customer_id = ${p.customerId}`)[0]?.n).toBe(0);

  // Ya no aparece en la lista y el calendario muestra «eliminado» en lugar del nombre.
  await s.page.goto('/de/dashboard/customers');
  await expect(s.page.getByRole('list', { name: 'Personen' }).getByText('Bruno Borrar')).toHaveCount(0);
  await expect(s.page.getByRole('list', { name: 'Personen' }).getByText('Carla Conserva')).toBeVisible();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(Date.now() - 4 * 86_400_000));
  await s.page.goto(`/de/dashboard/calendar?view=day&date=${day}`);
  await expect(s.page.getByRole('list', { name: 'Reservierungen' })).toContainText('Gelöschter Kunde');
  await expect(s.page.getByRole('list', { name: 'Reservierungen' })).not.toContainText('Bruno');
});

test('REQ-029: un empleado y el owner de otra empresa no acceden a los datos de clientes', async ({ browser }) => {
  const a = await salon(browser);
  const b = await salon(browser);
  const staff = await addStaffUser(a.company.id, 'staff', 'Mitarbeiter');
  const mine = await person(a, 'Ana Cliente', uniqueEmail('ana'), null, [{ days: 5 }]);

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/customers');
  await expect(staffPage.locator('main').getByRole('alert')).toContainText('Inhaber');
  await expect(staffPage.getByRole('list', { name: 'Personen' })).toHaveCount(0);
  const response = await staffPage.request.get(`/de/dashboard/customers/${mine.customerId}/export`);
  expect(response.status()).toBe(403);

  // El owner de B pide la ficha de A: no existe para él.
  await b.page.goto(`/de/dashboard/customers/${mine.customerId}`);
  await expect(b.page.locator('main').getByRole('alert')).toBeVisible();
  await expect(b.page.locator('main')).not.toContainText('Ana Cliente');
  const foreign = await b.page.request.get(`/de/dashboard/customers/${mine.customerId}/export`);
  expect(foreign.status()).toBe(404);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.audit_log where action = 'customer.exported' and company_id = ${a.company.id}`)[0]?.n).toBe(0);

  // Sin sesión, la exportación pide iniciar sesión.
  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto(`/de/dashboard/customers/${mine.customerId}/export`);
  await expect(anonymous).toHaveURL(/\/de\/login/);
});

test('REQ-029: el cliente con cuenta exporta y borra sus datos en cada empresa; con reservas futuras debe cancelarlas antes', async ({ browser }) => {
  const s = await salon(browser);
  const email = uniqueEmail('cuenta');
  await createUser(email);
  const p = await person(s, 'Clara Cuenta', email, '+41791119004', [{ days: -2 }, { days: 7 }]);

  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  await page.goto('/de/account');
  await page.getByRole('link', { name: 'Meine Daten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Meine Daten' })).toBeVisible();
  const company = page.getByRole('listitem').filter({ hasText: s.company.name });
  await expect(company).toContainText('2 Reservierungen');

  const [download] = await Promise.all([page.waitForEvent('download'), company.getByRole('link', { name: 'Meine Daten exportieren' }).click()]);
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(readFileSync(await download.path(), 'utf8')) as { customers: { name: string }[]; bookings: unknown[] };
  expect(data.customers[0]?.name).toBe('Clara Cuenta');
  expect(data.bookings).toHaveLength(2);
  await axeAndNarrow(page);

  await company.getByRole('link', { name: 'Meine Daten löschen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('unwiderruflich');
  await page.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('künftige Reservierungen');
  expect((await sql<{ name: string }[]>`select name from public.customers where id = ${p.customerId}`)[0]?.name).toBe('Clara Cuenta');

  await sql`update public.bookings set status = 'cancelled', cancelled_at = now() where id = ${p.bookingIds[1] ?? ''}`;
  await sql`update public.notification_outbox set status = 'sent', sent_at = now() where booking_id = ${p.bookingIds[1] ?? ''}`;
  await page.goto(`/de/account/data?confirm=${s.company.id}`);
  await page.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Daten gelöscht');
  const fichas = await sql<{ name: string; email: string | null; user_id: string | null }[]>`select name, email::text as email, user_id from public.customers where id = ${p.customerId}`;
  expect(fichas[0]).toMatchObject({ name: '[eliminado]', email: null, user_id: null });
  await expect(page.getByRole('listitem').filter({ hasText: s.company.name })).toHaveCount(0);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where customer_id = ${p.customerId}`)[0]?.n).toBe(2);
});

test('REQ-029: sin sesión la pantalla de «mis datos» y su exportación piden iniciar sesión (la cuenta sin verificar, en pgTAP 18)', async ({ browser }) => {
  const s = await salon(browser);
  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto('/de/account/data');
  await expect(anonymous).toHaveURL(/\/de\/login/);
  const download = await anonymous.request.get(`/de/account/data/${s.company.id}/export`);
  expect(download.headers()['content-type']).toContain('text/html'); // la página de inicio de sesión, no un archivo
  expect(download.url()).toContain('/login');
});

test('los textos de los derechos sobre los datos existen en los tres idiomas y el salón no muestra claves sin traducir', async ({ browser }) => {
  const s = await salon(browser);
  await person(s, 'Idiomas Prueba', uniqueEmail('idiomas'), null, [{ days: 5 }]);
  for (const [locale, title] of [['de', 'Kunden'], ['en', 'Customers'], ['es', 'Clientes']] as const) {
    await s.page.goto(`/${locale}/dashboard/customers`);
    await expect(s.page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    const text = await s.page.locator('main').innerText();
    expect(text).not.toMatch(/\b(privacy|panel|dashboard)\.[a-zA-Z.]+/);
  }
});
