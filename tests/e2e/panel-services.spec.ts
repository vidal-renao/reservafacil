import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addEmployee,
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

// REQ-006 (servicios), REQ-007 (servicios por empleado), REQ-032 (perfil público editable por el owner).
// Las comprobaciones miran la base de datos, no solo el mensaje de la pantalla.

test.afterAll(cleanup);

/** Las tarjetas de servicio y el alta manual son <details> plegados: se abren antes de usar sus formularios. */
async function openManual(page: Page): Promise<void> {
  const manual = page.locator('details.service-manual');
  if (!(await manual.evaluate((el) => (el as HTMLDetailsElement).open))) await manual.locator('summary').click();
}
async function openCard(page: Page, serviceName: string): Promise<void> {
  const card = page.locator('li.service-card details', { has: page.locator(`input[name="name"][value="${serviceName}"]`) });
  if (!(await card.evaluate((el) => (el as HTMLDetailsElement).open))) await card.locator('summary').click();
}


async function ownerSession(browser: Browser): Promise<{ page: Page; company: { id: string; slug: string; name: string }; ownerEmployeeId: string }> {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  return { page, company, ownerEmployeeId: employees[0]?.id ?? '' };
}

async function noHorizontalScroll(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function axeClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('REQ-006: el owner crea un servicio y queda guardado con sus datos', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  await page.goto('/de/dashboard/services');
  await expect(page.getByRole('heading', { level: 1, name: 'Leistungen' })).toBeVisible();

  await openManual(page);
  const form = page.locator('form', { has: page.getByRole('button', { name: 'Leistung anlegen' }) });
  await form.getByLabel('Name').fill('Herrenschnitt');
  await form.getByLabel('Dauer in Minuten').fill('45');
  await form.getByLabel('Preis in CHF (optional)').fill('45,50');
  await form.getByRole('button', { name: 'Leistung anlegen' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const rows = await sql<{ name: string; duration_min: number; price_chf: string; active: boolean }[]>`
    select name, duration_min, price_chf, active from public.services where company_id = ${company.id}`;
  expect(rows).toEqual([{ name: 'Herrenschnitt', duration_min: 45, price_chf: '45.50', active: true }]);
});

test('REQ-006: se rechaza una duración no válida en el servidor y no se guarda nada', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  await page.goto('/de/dashboard/services');
  for (const duration of ['20', '0', '-15', '495', 'abc']) {
    await page.goto('/de/dashboard/services');
    await openManual(page);
    const form = page.locator('form', { has: page.getByRole('button', { name: 'Leistung anlegen' }) });
    // El navegador ya impide estos valores: se desactiva su validación para probar la del servidor.
    await form.evaluate((el) => ((el as HTMLFormElement).noValidate = true));
    await form.getByLabel('Dauer in Minuten').evaluate((el) => ((el as HTMLInputElement).type = 'text'));
    await form.getByLabel('Name').fill('Ungültig');
    await form.getByLabel('Dauer in Minuten').fill(duration);
    await form.getByRole('button', { name: 'Leistung anlegen' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Bitte Eingaben prüfen' })).toBeVisible();
  }
  const count = await sql<{ n: number }[]>`select count(*)::int as n from public.services where company_id = ${company.id}`;
  expect(count[0]?.n).toBe(0);
});

test('REQ-006: editar la duración no cambia las reservas existentes y desactivar las conserva', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await ownerSession(browser);
  const serviceId = await addService(company.id, 'Färben', { duration: 30 });
  await assignService(company.id, ownerEmployeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Cliente');
  const start = '2031-01-06T09:00:00Z';
  const end = '2031-01-06T09:30:00Z';
  const bookingId = await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start, end });

  await page.goto('/de/dashboard/services');
  await openCard(page, 'Färben');
  const card = page.locator('form', { has: page.locator('input[name="name"][value="Färben"]') });
  await card.getByLabel('Dauer in Minuten').fill('60');
  await card.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  let rows = await sql<{ duration_min: number }[]>`select duration_min from public.services where id = ${serviceId}`;
  expect(rows[0]?.duration_min).toBe(60);
  let booking = await sql<{ p: string; status: string }[]>`select period::text as p, status from public.bookings where id = ${bookingId}`;
  expect(booking[0]?.p).toContain('2031-01-06 09:00:00+00');
  expect(booking[0]?.p).toContain('2031-01-06 09:30:00+00');

  await page.goto('/de/dashboard/services'); // sin el aviso de la acción anterior
  await openCard(page, 'Färben');
  const card2 = page.locator('form', { has: page.locator('input[name="name"][value="Färben"]') });
  await card2.getByLabel('Aktiv').uncheck();
  await card2.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  rows = await sql<{ duration_min: number }[]>`select duration_min from public.services where id = ${serviceId} and not active`;
  expect(rows).toHaveLength(1);
  booking = await sql<{ p: string; status: string }[]>`select period::text as p, status from public.bookings where id = ${bookingId}`;
  expect(booking[0]?.status).toBe('confirmed');
});

test('REQ-007: asignar empleados a un servicio; sin empleados aparece el aviso', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await ownerSession(browser);
  const colleague = await addStaffUser(company.id, 'colega', 'Berta');
  const serviceId = await addService(company.id, 'Waschen');

  await page.goto('/de/dashboard/services');
  await expect(page.getByText('Keine Mitarbeiter zugeordnet')).toBeVisible();

  await openCard(page, 'Waschen');
  const assign = page.locator('form', { has: page.locator(`input[name="serviceId"][value="${serviceId}"]`) }).filter({ has: page.getByRole('button', { name: 'Zuordnung speichern' }) });
  await assign.getByLabel('Berta').check();
  await assign.getByLabel('Owner').check();
  await assign.getByRole('button', { name: 'Zuordnung speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  let assigned = await sql<{ employee_id: string }[]>`select employee_id from public.employee_services where service_id = ${serviceId} order by employee_id`;
  expect(assigned.map((r) => r.employee_id).sort()).toEqual([colleague.employeeId, ownerEmployeeId].sort());
  await expect(page.getByText('Keine Mitarbeiter zugeordnet')).toHaveCount(0);

  // Quitar a uno: solo queda el otro.
  await page.goto('/de/dashboard/services'); // sin el aviso de la acción anterior
  await openCard(page, 'Waschen');
  const assign2 = page.locator('form', { has: page.locator(`input[name="serviceId"][value="${serviceId}"]`) }).filter({ has: page.getByRole('button', { name: 'Zuordnung speichern' }) });
  await assign2.getByLabel('Berta').uncheck();
  await assign2.getByRole('button', { name: 'Zuordnung speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  assigned = await sql<{ employee_id: string }[]>`select employee_id from public.employee_services where service_id = ${serviceId}`;
  expect(assigned.map((r) => r.employee_id)).toEqual([ownerEmployeeId]);
});

test('REQ-006: un empleado (no owner) no gestiona servicios y un owner no toca los de otra empresa', async ({ browser }) => {
  const a = await ownerSession(browser);
  const b = await ownerSession(browser);
  const serviceA = await addService(a.company.id, 'Dienst A', { duration: 30 });
  const staff = await addStaffUser(a.company.id, 'staff', 'Mitarbeiterin');

  // Empleado de A: la página avisa y no hay formularios.
  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/services');
  await expect(staffPage.locator('main').getByRole('alert')).toContainText('Inhaber');
  await expect(staffPage.getByRole('button', { name: 'Leistung anlegen' })).toHaveCount(0);

  // Owner de B fuerza el identificador de un servicio de A en su propio formulario: nada cambia y se avisa.
  await b.page.goto('/de/dashboard/services');
  await openManual(b.page);
  const createForm = b.page.locator('form', { has: b.page.getByRole('button', { name: 'Leistung anlegen' }) });
  await createForm.getByLabel('Name').fill('Eigene');
  await createForm.getByLabel('Dauer in Minuten').fill('30');
  await createForm.getByRole('button', { name: 'Leistung anlegen' }).click();
  await expect(b.page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await openCard(b.page, 'Eigene');
  const editForm = b.page.locator('form', { has: b.page.locator('input[name="name"][value="Eigene"]') });
  await editForm.evaluate((el, id) => {
    const input = el.querySelector('input[name="id"]');
    if (input instanceof HTMLInputElement) input.value = id;
  }, serviceA);
  await editForm.getByLabel('Name').fill('Gehackt');
  await editForm.getByRole('button', { name: 'Speichern' }).click();
  await expect(b.page.getByRole('alert').filter({ hasText: 'Nicht gefunden' })).toBeVisible();
  const rows = await sql<{ name: string }[]>`select name from public.services where id = ${serviceA}`;
  expect(rows[0]?.name).toBe('Dienst A');
});

test('REQ-032: el owner edita el perfil y la página pública lo muestra con los servicios activos asignados', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await ownerSession(browser);
  const shown = await addService(company.id, 'Sichtbar', { duration: 30, price: 40 });
  const noStaff = await addService(company.id, 'Ohne Personal');
  const inactive = await addService(company.id, 'Abgeschafft', { active: false });
  await assignService(company.id, ownerEmployeeId, shown);
  await assignService(company.id, ownerEmployeeId, inactive);
  expect(noStaff).toBeTruthy();

  await page.goto('/de/dashboard/profile');
  await expect(page.getByRole('heading', { level: 1, name: 'Salonprofil' })).toBeVisible();
  await page.getByLabel('Name des Salons').fill('Salon Rosa');
  await page.getByLabel('Adresse').fill('Bahnhofstrasse 1, 8001 Zürich');
  await page.getByLabel('Telefon').fill('+41 44 123 45 67');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();

  const rows = await sql<{ name: string; address: string; phone: string; booking_horizon_days: number }[]>`
    select name, address, phone, booking_horizon_days from public.companies where id = ${company.id}`;
  expect(rows[0]).toEqual({ name: 'Salon Rosa', address: 'Bahnhofstrasse 1, 8001 Zürich', phone: '+41 44 123 45 67', booking_horizon_days: 60 });

  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto(`/de/${company.slug}`);
  await expect(anonymous.getByRole('heading', { level: 1, name: 'Salon Rosa' })).toBeVisible();
  await expect(anonymous.getByText('Bahnhofstrasse 1, 8001 Zürich')).toBeVisible();
  await expect(anonymous.getByText('+41 44 123 45 67')).toBeVisible();
  await expect(anonymous.getByText('Sichtbar')).toBeVisible();
  await expect(anonymous.getByText('CHF 40.00')).toBeVisible();
  await expect(anonymous.getByText('Ohne Personal')).toHaveCount(0);
  await expect(anonymous.getByText('Abgeschafft')).toHaveCount(0);
  // No se filtra nada interno.
  const html = await anonymous.content();
  expect(html).not.toContain(company.id);
  expect(html).not.toContain(ownerEmployeeId);

  await axeClean(anonymous);
  await noHorizontalScroll(anonymous);
});

test('REQ-032: un campo de horizonte añadido a mano no se guarda (D-4) y un empleado no edita el perfil', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  const staff = await addStaffUser(company.id, 'staff2', 'Mitarbeiter');
  await page.goto('/de/dashboard/profile');
  await page.locator('main form').first().evaluate((form) => {
    const input = document.createElement('input');
    input.name = 'bookingHorizonDays';
    input.value = '180';
    form.appendChild(input);
  });
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const rows = await sql<{ booking_horizon_days: number }[]>`select booking_horizon_days from public.companies where id = ${company.id}`;
  expect(rows[0]?.booking_horizon_days).toBe(60);

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/profile');
  await expect(staffPage.locator('main').getByRole('alert')).toContainText('Inhaber');
  await expect(staffPage.getByRole('button', { name: 'Profil speichern' })).toHaveCount(0);
});

test('REQ-032: una dirección inexistente da 404 y los datos de contacto se escapan', async ({ browser }) => {
  const { company } = await ownerSession(browser);
  await sql`update public.companies set name = ${'<b>Salon</b> & Co'}, address = ${'<img src=x onerror=alert(1)>'} where id = ${company.id}`;
  const anonymous = await (await browser.newContext()).newPage();
  const missing = await anonymous.goto('/de/no-existe-este-salon');
  expect(missing?.status()).toBe(404);
  await anonymous.goto(`/de/${company.slug}`);
  await expect(anonymous.getByRole('heading', { level: 1 })).toHaveText('<b>Salon</b> & Co');
  expect(await anonymous.locator('main img').count()).toBe(0);
});

test('las pantallas de servicios y perfil cumplen axe y caben en 375 px', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await ownerSession(browser);
  const serviceId = await addService(company.id, 'Ein sehr langer Name einer Leistung, der in einer schmalen Spalte umbrechen muss', { price: 12.5 });
  await assignService(company.id, ownerEmployeeId, serviceId);
  await addEmployee(company.id, 'Mitarbeiterin mit einem ebenfalls ziemlich langen Anzeigenamen');
  for (const path of ['/de/dashboard/services', '/de/dashboard/profile']) {
    await page.goto(path);
    await axeClean(page);
    await noHorizontalScroll(page);
  }
});
