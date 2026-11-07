import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addSchedule,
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

// REQ-010 (calendario), REQ-013 (reserva interna), REQ-016 (cancelación del salón), REQ-030 (reasignar reservas de un empleado
// dado de baja), REQ-003 (tras iniciar sesión el personal llega al calendario). Las comprobaciones miran la base de datos.

test.afterAll(cleanup);

interface Salon {
  page: Page;
  company: { id: string; slug: string; name: string };
  ownerEmployeeId: string;
  serviceId: string;
}

async function salon(browser: Browser): Promise<Salon> {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const ownerEmployeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, ownerEmployeeId, serviceId);
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  return { page, company, ownerEmployeeId, serviceId };
}

/** Hora local de Zúrich (AAAA-MM-DD y HH:MM) como instante ISO en UTC, calculada por la base de datos. */
async function localInstant(day: string, time: string): Promise<string> {
  const rows = await sql<{ t: string }[]>`select ((${day}::date + ${time}::time) at time zone 'Europe/Zurich')::text as t`;
  return new Date(rows[0]?.t ?? '').toISOString();
}

/** Lunes (en la semana próxima, dentro del horizonte de 60 días) como AAAA-MM-DD. */
function nextMonday(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function axeAndNarrow(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

const list = (page: Page) => page.getByRole('list', { name: 'Reservierungen' });

test('REQ-003: tras iniciar sesión el personal llega al calendario', async ({ browser }) => {
  const { page } = await salon(browser);
  await page.goto('/de/dashboard/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Kalender' })).toBeVisible();
  const email = uniqueEmail('login');
  const ownerId = await createUser(email);
  await createCompany(ownerId);
  const other = await (await browser.newContext()).newPage();
  await login(other, email, PASSWORD);
  await expect(other).toHaveURL(/\/de\/dashboard\/calendar$/);
});

test('REQ-010: el owner ve el calendario de todos y el empleado solo el suyo (aunque también sea cliente de otra reserva)', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await assignService(company.id, staff.employeeId, serviceId);
  const clienteA = await addCustomer(company.id, 'Clienta Ana');
  const clienteB = await addCustomer(company.id, 'Clienta Berta');
  // Una ficha de cliente que pertenece a la cuenta de Berta, con una reserva atendida por la dueña: no debe salir en el
  // calendario de Berta como empleada (la política de lectura también deja ver las reservas propias como cliente).
  const clienteBerta = await addCustomer(company.id, 'Berta como clienta');
  await sql`update public.customers set user_id = ${staff.userId} where id = ${clienteBerta}`;

  const monday = nextMonday();
  const startAt = (hour: number) => localInstant(monday, `${String(hour).padStart(2, '0')}:00`);
  const end = (iso: string) => new Date(new Date(iso).getTime() + 30 * 60_000).toISOString();
  await addBooking(company.id, { customerId: clienteA, employeeId: ownerEmployeeId, serviceId, start: await startAt(10), end: end(await startAt(10)) });
  await addBooking(company.id, { customerId: clienteB, employeeId: staff.employeeId, serviceId, start: await startAt(11), end: end(await startAt(11)) });
  await addBooking(company.id, { customerId: clienteBerta, employeeId: ownerEmployeeId, serviceId, start: await startAt(14), end: end(await startAt(14)) });

  await page.goto(`/de/dashboard/calendar?view=day&date=${monday}`);
  await expect(list(page).getByText('Clienta Ana')).toBeVisible();
  await expect(list(page).getByText('Clienta Berta')).toBeVisible();
  await expect(list(page).getByText('Berta como clienta')).toBeVisible();
  await expect(list(page).getByText('10:00–10:30')).toBeVisible();

  // El owner filtra por empleado.
  await page.locator('select[name="employee"]').selectOption({ label: 'Berta' });
  await page.getByRole('button', { name: 'Anzeigen' }).click();
  await expect(list(page).getByText('Clienta Berta')).toBeVisible();
  await expect(list(page).getByText('Clienta Ana')).toHaveCount(0);

  // Berta, como empleada, solo ve sus citas: ni las de la dueña ni la que tiene como clienta.
  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto(`/de/dashboard/calendar?view=day&date=${monday}`);
  await expect(list(staffPage).getByText('Clienta Berta')).toBeVisible();
  await expect(staffPage.getByText('Clienta Ana')).toHaveCount(0);
  await expect(staffPage.getByText('Berta como clienta')).toHaveCount(0);
  await expect(staffPage.getByLabel('Mitarbeiter')).toHaveCount(0);
  // Pedir a mano el calendario de otro empleado no cambia nada.
  await staffPage.goto(`/de/dashboard/calendar?view=day&date=${monday}&employee=${ownerEmployeeId}`);
  await expect(staffPage.getByText('Clienta Ana')).toHaveCount(0);
  await expect(staffPage.getByText('Berta como clienta')).toHaveCount(0);
});

test('REQ-010: la vista semanal respeta los días de Zúrich, también en la semana del cambio de hora', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const customerId = await addCustomer(company.id, 'Clienta Semana');
  // Semana del lunes 2031-03-24 al domingo 2031-03-30 (el domingo 30 pasa de CET a CEST).
  const slot = (iso: string) => ({ start: iso, end: new Date(new Date(iso).getTime() + 30 * 60_000).toISOString() });
  await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, ...slot('2031-03-24T09:00:00Z') }); // lunes 10:00 local
  await addBooking(company.id, { customerId: await addCustomer(company.id, 'Domingo noche'), employeeId: ownerEmployeeId, serviceId, ...slot('2031-03-30T21:30:00Z') }); // domingo 23:30 local (CEST)
  await addBooking(company.id, { customerId: await addCustomer(company.id, 'Lunes madrugada'), employeeId: ownerEmployeeId, serviceId, ...slot('2031-03-30T22:30:00Z') }); // lunes 31 00:30 local: otra semana
  await addBooking(company.id, { customerId: await addCustomer(company.id, 'Domingo antes'), employeeId: ownerEmployeeId, serviceId, ...slot('2031-03-23T23:30:00Z') }); // lunes 24 00:30 local (CET): esta semana

  await page.goto('/de/dashboard/calendar?view=week&date=2031-03-27');
  await expect(list(page).getByText('Clienta Semana')).toBeVisible();
  await expect(list(page).getByText('Domingo noche')).toBeVisible();
  await expect(list(page).getByText('Domingo antes')).toBeVisible();
  await expect(list(page).getByText('Lunes madrugada')).toHaveCount(0);
  await expect(list(page).getByText('23:30–00:00')).toBeVisible();
  await expect(list(page).getByText('00:30–01:00').first()).toBeVisible();

  await page.goto('/de/dashboard/calendar?view=week&date=2031-03-31');
  await expect(list(page).getByText('Lunes madrugada')).toBeVisible();
  await expect(list(page).getByText('Domingo noche')).toHaveCount(0);

  // Y el día suelto del cambio de hora (23 horas) incluye al del domingo por la noche.
  await page.goto('/de/dashboard/calendar?view=day&date=2031-03-30');
  await expect(list(page).getByText('Domingo noche')).toBeVisible();
  await expect(list(page).getByText('Lunes madrugada')).toHaveCount(0);
});

test('REQ-016: el owner cancela una reserva con confirmación y sin límite de tiempo, queda registrado quién y se avisa al cliente por sus canales', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const customerId = await addCustomer(company.id, 'Clienta Cancelada', 'cancelada@test.local');
  const soon = new Date(Date.now() + 60 * 60_000); // dentro de una hora: el límite de 12 h es del cliente, no del salón
  const start = new Date(Math.ceil(soon.getTime() / 900_000) * 900_000).toISOString();
  const bookingId = await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString() });

  await page.goto('/de/dashboard/calendar?view=upcoming');
  await list(page).getByRole('link', { name: 'Stornieren' }).click();
  // Paso de confirmación: nada se cancela hasta confirmar.
  await expect(page.locator('main').getByRole('alert')).toContainText('wirklich stornieren');
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${bookingId}`)[0]?.status).toBe('confirmed');
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Clienta Cancelada');
  await expect(page.locator('main').getByRole('status')).toContainText('benachrichtigt');
  await expect(page.locator('main').getByRole('status')).toContainText('E-Mail');
  const rows = await sql<{ status: string; cancelled_by_ref: string | null; cancelled_at: string | null }[]>`
    select status, cancelled_by_ref, cancelled_at from public.bookings where id = ${bookingId}`;
  expect(rows[0]?.status).toBe('cancelled');
  expect(rows[0]?.cancelled_by_ref).not.toBeNull();
  expect(rows[0]?.cancelled_at).not.toBeNull();
  const audit = await sql<{ n: number }[]>`select count(*)::int as n from public.audit_log where entity_id = ${bookingId} and action = 'booking.cancelled'`;
  expect(audit[0]?.n).toBe(1);
  await expect(list(page).getByText('Clienta Cancelada')).toHaveCount(0);
});

test('REQ-016: un empleado no cancela la reserva de otro aunque fuerce el identificador', async ({ browser }) => {
  const { company, ownerEmployeeId, serviceId } = await salon(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await assignService(company.id, staff.employeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Clienta de la dueña');
  const ownBooking = await addBooking(company.id, { customerId, employeeId: staff.employeeId, serviceId, start: new Date(Date.now() + 86_400_000 * 3).toISOString(), end: new Date(Date.now() + 86_400_000 * 3 + 30 * 60_000).toISOString() });
  const foreign = await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start: new Date(Date.now() + 86_400_000 * 4).toISOString(), end: new Date(Date.now() + 86_400_000 * 4 + 30 * 60_000).toISOString() });

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/calendar?view=upcoming');
  // Pedir la confirmación de una reserva ajena no abre nada.
  await staffPage.goto(`/de/dashboard/calendar?view=upcoming&confirmCancel=${foreign}`);
  await expect(staffPage.getByRole('button', { name: 'Ja, stornieren' })).toHaveCount(0);
  // Con la confirmación de una propia, forzar el identificador de la ajena en el formulario: no cambia nada.
  await staffPage.getByRole('link', { name: 'Stornieren' }).click();
  const form = staffPage.locator('main form', { has: staffPage.getByRole('button', { name: 'Ja, stornieren' }) });
  await form.evaluate((el, id) => {
    const input = el.querySelector('input[name="bookingId"]');
    if (input instanceof HTMLInputElement) input.value = id;
  }, foreign);
  await form.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(staffPage.locator('main').getByRole('alert')).toContainText('Nicht gefunden');
  const rows = await sql<{ id: string; status: string }[]>`select id, status from public.bookings where id in (${foreign}, ${ownBooking})`;
  expect(rows.every((r) => r.status === 'confirmed')).toBe(true);
});

test('REQ-013: el owner crea una reserva interna eligiendo un hueco libre; se registra el consentimiento declarado', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);
  const monday = nextMonday();

  await page.goto('/de/dashboard/calendar/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Neue Reservierung' })).toBeVisible();
  await page.getByLabel('Leistung').selectOption({ label: 'Corte' });
  await page.getByLabel('Mitarbeiter').selectOption({ label: 'Owner' });
  await page.getByLabel('Datum').fill(monday);
  await page.getByRole('button', { name: 'Freie Zeiten anzeigen' }).click();
  await expect(page.getByRole('radio', { name: '09:00' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '11:30' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '12:00' })).toHaveCount(0); // el servicio termina justo al cierre

  await page.getByRole('radio', { name: '10:00' }).check();
  await page.getByLabel('Name des Kunden').fill('Clara Telefon');
  await page.getByLabel('Telefon (optional)').fill('+41 79 123 45 67');
  await page.getByLabel('Der Kunde hat SMS-Erinnerungen mündlich zugestimmt').check();
  await page.getByRole('button', { name: 'Reservierung anlegen' }).click();

  await expect(page).toHaveURL(new RegExp(`/de/dashboard/calendar\\?.*booked=1`));
  await expect(page.locator('main').getByRole('status')).toContainText('Reservierung angelegt');
  await expect(list(page).getByText('Clara Telefon')).toBeVisible();
  await expect(list(page).getByText('10:00–10:30')).toBeVisible();

  const rows = await sql<{ source: string; employee_id: string; name: string; sms_consent: boolean; source_c: string | null; actor: string | null; at: string | null; phone: string | null; email: string | null }[]>`
    select b.source, b.employee_id, c.name, c.sms_consent, c.sms_consent_source as source_c, c.sms_consent_actor as actor, c.sms_consent_at::text as at, c.phone, c.email
    from public.bookings b join public.customers c on c.id = b.customer_id where b.company_id = ${company.id}`;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ source: 'internal', employee_id: ownerEmployeeId, name: 'Clara Telefon', sms_consent: true, source_c: 'staff_declared', email: null });
  expect(rows[0]?.actor).not.toBeNull();
  expect(rows[0]?.at).not.toBeNull();

  // El hueco reservado ya no se ofrece.
  await page.goto(`/de/dashboard/calendar/new?service=${serviceId}&employee=${ownerEmployeeId}&date=${monday}`);
  await expect(page.getByRole('radio', { name: '09:00' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '10:00' })).toHaveCount(0);
});

test('REQ-013: sin email ni teléfono basta el nombre; el consentimiento sin teléfono no se registra; nombre vacío se rechaza', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);
  const monday = nextMonday();
  const url = `/de/dashboard/calendar/new?service=${serviceId}&employee=${ownerEmployeeId}&date=${monday}`;

  await page.goto(url);
  await page.getByRole('radio', { name: '09:00' }).check();
  await page.getByLabel('Name des Kunden').evaluate((el) => ((el as HTMLInputElement).required = false));
  await page.getByRole('button', { name: 'Reservierung anlegen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Bitte Eingaben prüfen');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${company.id}`)[0]?.n).toBe(0);

  await page.goto(url);
  await page.getByRole('radio', { name: '09:00' }).check();
  await page.getByLabel('Name des Kunden').fill('Solo Nombre');
  await page.getByLabel('Der Kunde hat SMS-Erinnerungen mündlich zugestimmt').check();
  await page.getByRole('button', { name: 'Reservierung anlegen' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Reservierung angelegt');
  const rows = await sql<{ sms_consent: boolean; sms_consent_at: string | null }[]>`
    select c.sms_consent, c.sms_consent_at::text from public.customers c join public.bookings b on b.customer_id = c.id where b.company_id = ${company.id}`;
  expect(rows).toEqual([{ sms_consent: false, sms_consent_at: null }]);
  // Sin email no hay enlace de cliente.
  const tokens = await sql<{ n: number }[]>`select count(*)::int as n from private.booking_tokens t join public.bookings b on b.id = t.booking_id where b.company_id = ${company.id}`;
  expect(tokens[0]?.n).toBe(0);
});

test('REQ-012/013: si el hueco se ocupa entre la consulta y la confirmación se avisa y no se crea una segunda reserva', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);
  const monday = nextMonday();
  await page.goto(`/de/dashboard/calendar/new?service=${serviceId}&employee=${ownerEmployeeId}&date=${monday}`);
  const radio = page.getByRole('radio', { name: '09:30' });
  await radio.check();
  const start = await radio.getAttribute('value');
  if (!start) throw new Error('El hueco no trae su hora');
  const customerId = await addCustomer(company.id, 'Llegó antes');
  await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString() });
  await page.getByLabel('Name des Kunden').fill('Llegó tarde');
  await page.getByRole('button', { name: 'Reservierung anlegen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('soeben vergeben');
  const count = await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${company.id} and status = 'confirmed'`;
  expect(count[0]?.n).toBe(1);
});

test('REQ-013: un empleado solo reserva para sí mismo; forzar a otro empleado se rechaza', async ({ browser }) => {
  const { company, ownerEmployeeId, serviceId } = await salon(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await assignService(company.id, staff.employeeId, serviceId);
  await addSchedule(company.id, staff.employeeId, 1, 540, 720);
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);
  const monday = nextMonday();

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto(`/de/dashboard/calendar/new?service=${serviceId}&employee=${staff.employeeId}&date=${monday}`);
  await expect(staffPage.getByLabel('Mitarbeiter')).toHaveCount(0); // sin selector: solo para sí mismo
  await staffPage.getByRole('radio', { name: '09:00' }).check();
  await staffPage.locator('main form input[name="employeeId"]').last().evaluate((el, id) => ((el as HTMLInputElement).value = id), ownerEmployeeId);
  await staffPage.getByLabel('Name des Kunden').fill('Intruso');
  await staffPage.getByRole('button', { name: 'Reservierung anlegen' }).click();
  await expect(staffPage.locator('main').getByRole('alert')).toBeVisible();
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${company.id}`)[0]?.n).toBe(0);

  // Para sí misma sí puede.
  await staffPage.goto(`/de/dashboard/calendar/new?service=${serviceId}&employee=${staff.employeeId}&date=${monday}`);
  await staffPage.getByRole('radio', { name: '09:00' }).check();
  await staffPage.getByLabel('Name des Kunden').fill('Propia');
  await staffPage.getByRole('button', { name: 'Reservierung anlegen' }).click();
  await expect(staffPage.locator('main').getByRole('status')).toContainText('Reservierung angelegt');
  const rows = await sql<{ employee_id: string }[]>`select employee_id from public.bookings where company_id = ${company.id}`;
  expect(rows).toEqual([{ employee_id: staff.employeeId }]);
});

test('REQ-030: las reservas futuras de un empleado dado de baja se reasignan o se cancelan desde el calendario', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const gone = await addStaffUser(company.id, 'gone', 'Berta');
  await assignService(company.id, gone.employeeId, serviceId);
  for (const id of [gone.employeeId, ownerEmployeeId]) await addSchedule(company.id, id, 1, 540, 720);
  const monday = nextMonday();
  const t9 = await localInstant(monday, '09:00');
  const t10 = await localInstant(monday, '10:00');
  const plus = (value: string) => new Date(new Date(value).getTime() + 30 * 60_000).toISOString();
  const c1 = await addCustomer(company.id, 'Clienta Libre');
  const c2 = await addCustomer(company.id, 'Clienta Ocupada');
  const c3 = await addCustomer(company.id, 'Clienta Cancelar');
  const free = await addBooking(company.id, { customerId: c1, employeeId: gone.employeeId, serviceId, start: t9, end: plus(t9) });
  const busy = await addBooking(company.id, { customerId: c2, employeeId: gone.employeeId, serviceId, start: t10, end: plus(t10) });
  const cancel = await addBooking(company.id, { customerId: c3, employeeId: gone.employeeId, serviceId, start: plus(t10), end: plus(plus(t10)) });
  await addBooking(company.id, { customerId: await addCustomer(company.id, 'Ya ocupa a la dueña'), employeeId: ownerEmployeeId, serviceId, start: t10, end: plus(t10) });

  // El owner da de baja a Berta y se le avisa de las reservas pendientes.
  await page.goto('/de/dashboard');
  await page.getByRole('listitem').filter({ hasText: 'Berta' }).getByRole('button', { name: 'Deaktivieren' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Offene künftige Termine: 3' })).toBeVisible();
  await page.getByRole('link', { name: 'Reservierungen ansehen' }).click();
  await expect(page).toHaveURL(/\/de\/dashboard\/calendar\?.*view=upcoming/);
  await expect(list(page).getByText('Clienta Libre')).toBeVisible();
  await expect(list(page).getByText('Clienta Ocupada')).toBeVisible();

  const item = (name: string) => list(page).getByRole('listitem').filter({ hasText: name });
  // Reasignar la libre a la dueña.
  await item('Clienta Libre').getByLabel('Neuer Mitarbeiter').selectOption({ label: 'Owner' });
  await item('Clienta Libre').getByRole('button', { name: 'Neu zuweisen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('übergeben');
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${free}`)[0]?.status).toBe('confirmed'); // aún sin confirmar
  await page.getByRole('button', { name: 'Ja, neu zuweisen' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Neu zugewiesen');
  const moved = await sql<{ employee_id: string; status: string }[]>`select employee_id, status from public.bookings where rescheduled_from_id = ${free}`;
  expect(moved).toEqual([{ employee_id: ownerEmployeeId, status: 'confirmed' }]);
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${free}`)[0]?.status).toBe('rescheduled');

  // La ocupada no se puede: la dueña ya tiene a alguien a esa hora. Nada cambia.
  await page.goto(`/de/dashboard/calendar?view=upcoming&employee=${gone.employeeId}`);
  await item('Clienta Ocupada').getByLabel('Neuer Mitarbeiter').selectOption({ label: 'Owner' });
  await item('Clienta Ocupada').getByRole('button', { name: 'Neu zuweisen' }).click();
  await page.getByRole('button', { name: 'Ja, neu zuweisen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('schon eine Reservierung');
  expect((await sql<{ employee_id: string }[]>`select employee_id from public.bookings where id = ${busy}`)[0]?.employee_id).toBe(gone.employeeId);

  // Cancelar las demás.
  await page.goto(`/de/dashboard/calendar?view=upcoming&employee=${gone.employeeId}`);
  await item('Clienta Cancelar').getByRole('link', { name: 'Stornieren' }).click();
  await page.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Clienta Cancelar');
  expect((await sql<{ status: string }[]>`select status from public.bookings where id = ${cancel}`)[0]?.status).toBe('cancelled');
});

test('REQ-030: un empleado no ve la opción de reasignar (la barrera real, forbidden, la prueba pgTAP 15)', async ({ browser }) => {
  const { company, serviceId } = await salon(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await assignService(company.id, staff.employeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Clienta');
  const start = new Date(Date.now() + 86_400_000 * 5).toISOString();
  await addBooking(company.id, { customerId, employeeId: staff.employeeId, serviceId, start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString() });
  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/calendar?view=upcoming');
  await expect(list(staffPage).getByText('Clienta')).toBeVisible();
  await expect(staffPage.getByLabel('Neuer Mitarbeiter')).toHaveCount(0);
  await expect(staffPage.getByRole('button', { name: 'Neu zuweisen' })).toHaveCount(0);
});

test('el calendario y la reserva interna cumplen axe y caben en 375 px', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);
  const customerId = await addCustomer(company.id, 'Una clienta con un nombre bastante largo para forzar el ajuste de línea en pantallas estrechas', 'una.direccion.de.correo.muy.larga@ejemplo-de-dominio-largo.test');
  const monday = nextMonday();
  const start = await localInstant(monday, '09:00');
  await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString() });
  for (const path of [
    `/de/dashboard/calendar?view=day&date=${monday}`,
    `/de/dashboard/calendar?view=week&date=${monday}`,
    '/de/dashboard/calendar?view=upcoming',
    `/de/dashboard/calendar/new?service=${serviceId}&employee=${ownerEmployeeId}&date=${monday}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axeAndNarrow(page);
  }
});
