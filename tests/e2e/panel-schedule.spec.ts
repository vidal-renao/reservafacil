import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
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

// REQ-008: horario semanal y ausencias. El owner gestiona los de todos; un empleado, solo los suyos.
// Las comprobaciones miran la base de datos, no solo el mensaje de la pantalla.

test.afterAll(cleanup);

async function owner(browser: Browser): Promise<{ page: Page; company: { id: string; slug: string; name: string }; ownerEmployeeId: string }> {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  return { page, company, ownerEmployeeId: employees[0]?.id ?? '' };
}

/** El navegador ya impide valores raros en campos de hora y fecha: se desactiva su validación para probar la del servidor. */
async function loosen(form: Locator): Promise<void> {
  await form.evaluate((el) => {
    (el as HTMLFormElement).noValidate = true;
    el.querySelectorAll('input[type="time"], input[type="date"]').forEach((input) => ((input as HTMLInputElement).type = 'text'));
  });
}

const scheduleForm = (page: Page) => page.locator('form', { has: page.getByRole('button', { name: 'Zeitraum hinzufügen' }) });
const absenceForm = (page: Page) => page.locator('form', { has: page.getByRole('button', { name: 'Abwesenheit eintragen' }) });

async function addSlot(page: Page, weekdays: string | string[], from: string, to: string): Promise<void> {
  const form = scheduleForm(page);
  await loosen(form);
  for (const box of await form.getByRole('checkbox').all()) await box.uncheck();
  for (const weekday of [weekdays].flat()) await form.getByRole('checkbox', { name: weekday, exact: true }).check();
  await form.getByLabel('Von', { exact: true }).fill(from);
  await form.getByLabel('Bis', { exact: true }).fill(to);
  await form.getByRole('button', { name: 'Zeitraum hinzufügen' }).click();
}

test('REQ-008: el owner añade y borra un tramo del horario semanal de un empleado', async ({ browser }) => {
  const { page, company } = await owner(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');

  await page.goto('/de/dashboard/schedule');
  await expect(page.getByRole('heading', { level: 1, name: 'Arbeitszeiten' })).toBeVisible();
  await page.getByLabel('Mitarbeiter').selectOption({ label: 'Berta' });
  await page.getByRole('button', { name: 'Anzeigen' }).click();
  await expect(page).toHaveURL(new RegExp(`employee=${staff.employeeId}`));

  await addSlot(page, 'Montag', '09:00', '12:00');
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  let rows = await sql<{ weekday: number; start_min: number; end_min: number }[]>`
    select weekday, start_min, end_min from public.weekly_schedules where employee_id = ${staff.employeeId}`;
  expect(rows).toEqual([{ weekday: 1, start_min: 540, end_min: 720 }]);
  await expect(page.getByRole('list', { name: 'Wochenplan' }).getByText('Montag 09:00–12:00').first()).toBeVisible();

  await page.goto(`/de/dashboard/schedule?employee=${staff.employeeId}`); // sin el aviso de la acción anterior
  await page.getByRole('list', { name: 'Wochenplan' }).getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  rows = await sql<{ weekday: number; start_min: number; end_min: number }[]>`
    select weekday, start_min, end_min from public.weekly_schedules where employee_id = ${staff.employeeId}`;
  expect(rows).toEqual([]);
});

test('REQ-008: se rechazan los tramos solapados con un mensaje claro y los tramos contiguos se permiten', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  await addSchedule(company.id, ownerEmployeeId, 2, 540, 720);

  await page.goto('/de/dashboard/schedule');
  await addSlot(page, 'Dienstag', '11:00', '13:00');
  await expect(page.getByRole('alert').filter({ hasText: 'überschneidet' })).toBeVisible();
  let count = await sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where employee_id = ${ownerEmployeeId}`;
  expect(count[0]?.n).toBe(1);

  await page.goto('/de/dashboard/schedule');
  await addSlot(page, 'Dienstag', '12:00', '15:00'); // contiguo: [09:00,12:00) y [12:00,15:00) no solapan
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  count = await sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where employee_id = ${ownerEmployeeId}`;
  expect(count[0]?.n).toBe(2);
});

test('REQ-008: el mismo tramo se añade a varios días de una vez', async ({ browser }) => {
  const { page, ownerEmployeeId } = await owner(browser);
  await page.goto('/de/dashboard/schedule');
  await addSlot(page, ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'], '09:00', '18:00');
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const rows = await sql<{ weekday: number; start_min: number; end_min: number }[]>`
    select weekday, start_min, end_min from public.weekly_schedules where employee_id = ${ownerEmployeeId} order by weekday`;
  expect(rows).toEqual([1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_min: 540, end_min: 1080 })));
  await expect(page.getByRole('list', { name: 'Wochenplan' }).getByText('Freitag 09:00–18:00').first()).toBeVisible();
});

test('REQ-008: vista semanal de lunes a domingo; «Bis» vale 18:00 por defecto y tras guardar se conservan días y horas', async ({ browser }) => {
  const { page } = await owner(browser);
  await page.goto('/de/dashboard/schedule');
  const week = page.getByRole('list', { name: 'Wochenplan' });
  const days = week.getByRole('listitem');
  await expect(days).toHaveCount(7);
  await expect(days.nth(0)).toContainText('Montag');
  await expect(days.nth(6)).toContainText('Sonntag');
  await expect(days.nth(2)).toContainText('Frei'); // día sin tramos
  await expect(scheduleForm(page).getByLabel('Bis', { exact: true })).toHaveValue('18:00');

  await addSlot(page, 'Mittwoch', '10:00', '17:30');
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await expect(days.nth(2)).toContainText('Mittwoch');
  await expect(days.nth(2)).toContainText('10:00–17:30');
  await expect(days.nth(2)).not.toContainText('Frei');
  await expect(days.nth(0)).toContainText('Frei');
  // El formulario conserva lo enviado, no vuelve a «Montag» y «12:00».
  const form = scheduleForm(page);
  await expect(form.getByRole('checkbox', { name: 'Mittwoch', exact: true })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: 'Montag', exact: true })).not.toBeChecked();
  await expect(form.getByLabel('Von', { exact: true })).toHaveValue('10:00');
  await expect(form.getByLabel('Bis', { exact: true })).toHaveValue('17:30');

  // Valores manipulados en la dirección: se ignoran y se usan los de por defecto.
  await page.goto('/de/dashboard/schedule?days=9,x&start=25:00&end=08:00');
  await expect(scheduleForm(page).getByLabel('Von', { exact: true })).toHaveValue('09:00');
  await expect(scheduleForm(page).getByLabel('Bis', { exact: true })).toHaveValue('18:00');
});

test('REQ-008: si uno de los días se solapa no se guarda ninguno; sin ningún día marcado se rechaza', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  await addSchedule(company.id, ownerEmployeeId, 2, 540, 720);
  await page.goto('/de/dashboard/schedule');
  await addSlot(page, ['Montag', 'Dienstag', 'Mittwoch'], '11:00', '13:00');
  await expect(page.getByRole('alert').filter({ hasText: 'überschneidet' })).toBeVisible();
  const count = () => sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where employee_id = ${ownerEmployeeId}`;
  expect((await count())[0]?.n).toBe(1);

  await page.goto('/de/dashboard/schedule');
  await addSlot(page, [], '09:00', '12:00');
  await expect(page.getByRole('alert').filter({ hasText: 'Bitte Eingaben prüfen' })).toBeVisible();
  expect((await count())[0]?.n).toBe(1);
});

test('REQ-008: un tramo con el final antes del inicio o con horas inválidas se rechaza en el servidor', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  for (const [from, to] of [['12:00', '09:00'], ['09:00', '09:00'], ['9:00', '12:00'], ['09:00', '25:00'], ['', '']] as const) {
    await page.goto('/de/dashboard/schedule');
    await addSlot(page, 'Mittwoch', from, to);
    await expect(page.getByRole('alert').filter({ hasText: 'Bitte Eingaben prüfen' })).toBeVisible();
  }
  const count = await sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where company_id = ${company.id}`;
  expect(count[0]?.n).toBe(0);
  expect(ownerEmployeeId).toBeTruthy();
});

test('REQ-008: un empleado gestiona solo lo suyo y no puede tocar el horario de otro', async ({ browser }) => {
  const { company, ownerEmployeeId } = await owner(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await addSchedule(company.id, ownerEmployeeId, 1, 540, 720);

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/schedule');
  // Sin selector de empleado: solo el suyo.
  await expect(staffPage.getByLabel('Mitarbeiter')).toHaveCount(0);
  await addSlot(staffPage, 'Donnerstag', '10:00', '14:00');
  await expect(staffPage.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const own = await sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where employee_id = ${staff.employeeId}`;
  expect(own[0]?.n).toBe(1);

  // Fuerza el identificador del empleado del owner en el formulario: no cambia nada y se avisa.
  await staffPage.goto('/de/dashboard/schedule');
  await scheduleForm(staffPage).evaluate((el, id) => {
    const input = el.querySelector('input[name="employeeId"]');
    if (input instanceof HTMLInputElement) input.value = id;
  }, ownerEmployeeId);
  await addSlot(staffPage, 'Freitag', '10:00', '14:00');
  await expect(staffPage.locator('main').getByRole('alert')).toContainText('Nicht gefunden');
  const other = await sql<{ n: number }[]>`select count(*)::int as n from public.weekly_schedules where employee_id = ${ownerEmployeeId}`;
  expect(other[0]?.n).toBe(1);

  // Tampoco puede ver el horario de otro pidiéndolo por la dirección.
  await staffPage.goto(`/de/dashboard/schedule?employee=${ownerEmployeeId}`);
  await expect(staffPage.getByText('Montag 09:00–12:00')).toHaveCount(0);
});

test('REQ-008: una ausencia se guarda en hora de Zúrich y avisa de las reservas afectadas sin cancelarlas', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, ownerEmployeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Clienta');
  // 2031-06-02 10:00-10:30 hora de Zúrich (verano, UTC+2) = 08:00-08:30 UTC
  const bookingId = await addBooking(company.id, {
    customerId, employeeId: ownerEmployeeId, serviceId, start: '2031-06-02T08:00:00Z', end: '2031-06-02T08:30:00Z',
  });

  await page.goto('/de/dashboard/schedule');
  const form = absenceForm(page);
  await loosen(form);
  await form.getByLabel('Von (Datum)').fill('2031-06-02');
  await form.getByLabel('Von (Uhrzeit, optional)').fill('09:00');
  await form.getByLabel('Bis (Datum)').fill('2031-06-02');
  await form.getByLabel('Bis (Uhrzeit, optional)').fill('12:00');
  await form.getByRole('button', { name: 'Abwesenheit eintragen' }).click();

  await expect(page.locator('main').getByRole('alert')).toContainText('1 bestehende Reservierung');
  const absences = await sql<{ lo: string; hi: string }[]>`
    select to_char(lower(period) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as lo, to_char(upper(period) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as hi
    from public.absences where employee_id = ${ownerEmployeeId}`;
  expect(absences).toEqual([{ lo: '2031-06-02T07:00', hi: '2031-06-02T10:00' }]);
  const booking = await sql<{ status: string }[]>`select status from public.bookings where id = ${bookingId}`;
  expect(booking[0]?.status).toBe('confirmed'); // la ausencia no cancela nada sola
});

test('REQ-008: una ausencia sin reservas afectadas se guarda sin aviso; hora inexistente y rangos inválidos se rechazan', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  await page.goto('/de/dashboard/schedule');
  let form = absenceForm(page);
  await loosen(form);
  await form.getByLabel('Von (Datum)').fill('2031-07-01');
  await form.getByLabel('Bis (Datum)').fill('2031-07-03');
  await form.getByRole('button', { name: 'Abwesenheit eintragen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  // Sin horas = días enteros: 1 de julio 00:00 a 4 de julio 00:00 hora local (22:00 UTC del día anterior).
  const rows = await sql<{ lo: string; hi: string }[]>`
    select to_char(lower(period) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as lo, to_char(upper(period) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as hi
    from public.absences where employee_id = ${ownerEmployeeId}`;
  expect(rows).toEqual([{ lo: '2031-06-30T22:00', hi: '2031-07-03T22:00' }]);

  for (const [fromDate, fromTime, toDate, toTime] of [
    ['2031-07-05', '', '2031-07-04', ''], // final anterior al inicio
    ['2031-03-30', '02:30', '2031-03-30', '12:00'], // hora que no existe (cambio de marzo de 2031: domingo 30)
    ['2031-02-30', '', '2031-03-01', ''], // fecha inexistente
    ['2031-07-05', '10:00', '2031-07-05', '10:00'], // rango vacío
  ] as const) {
    await page.goto('/de/dashboard/schedule');
    form = absenceForm(page);
    await loosen(form);
    await form.getByLabel('Von (Datum)').fill(fromDate);
    await form.getByLabel('Von (Uhrzeit, optional)').fill(fromTime);
    await form.getByLabel('Bis (Datum)').fill(toDate);
    await form.getByLabel('Bis (Uhrzeit, optional)').fill(toTime);
    await form.getByRole('button', { name: 'Abwesenheit eintragen' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Bitte Eingaben prüfen' })).toBeVisible();
  }
  const count = await sql<{ n: number }[]>`select count(*)::int as n from public.absences where company_id = ${company.id}`;
  expect(count[0]?.n).toBe(1);
});

test('REQ-008: borrar una ausencia; el owner de otra empresa no puede borrar la de esta', async ({ browser }) => {
  const a = await owner(browser);
  const b = await owner(browser);
  await sql`insert into public.absences (company_id, employee_id, period) values (${a.company.id}, ${a.ownerEmployeeId}, tstzrange('2031-08-01T00:00:00Z', '2031-08-02T00:00:00Z'))`;
  await sql`insert into public.absences (company_id, employee_id, period) values (${b.company.id}, ${b.ownerEmployeeId}, tstzrange('2031-08-01T00:00:00Z', '2031-08-02T00:00:00Z'))`;
  const foreign = (await sql<{ id: string }[]>`select id from public.absences where company_id = ${a.company.id}`)[0]?.id ?? '';

  // B fuerza el identificador de la ausencia de A en su propio botón de borrar.
  await b.page.goto('/de/dashboard/schedule');
  await b.page.locator('main form', { has: b.page.getByRole('button', { name: 'Löschen' }) }).evaluate((el, id) => {
    const input = el.querySelector('input[name="id"]');
    if (input instanceof HTMLInputElement) input.value = id;
  }, foreign);
  await b.page.getByRole('list', { name: 'Abwesenheiten' }).getByRole('button', { name: 'Löschen' }).click();
  await expect(b.page.locator('main').getByRole('alert')).toContainText('Nicht gefunden');
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.absences where company_id = ${a.company.id}`)[0]?.n).toBe(1);
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.absences where company_id = ${b.company.id}`)[0]?.n).toBe(1);

  // A borra la suya.
  await a.page.goto('/de/dashboard/schedule');
  await a.page.getByRole('list', { name: 'Abwesenheiten' }).getByRole('button', { name: 'Löschen' }).click();
  await expect(a.page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.absences where company_id = ${a.company.id}`)[0]?.n).toBe(0);
});

test('la pantalla de horarios cumple axe y cabe en 375 px', async ({ browser }) => {
  const { page, company, ownerEmployeeId } = await owner(browser);
  await addStaffUser(company.id, 'staff', 'Mitarbeiterin mit einem ebenfalls sehr langen Anzeigenamen');
  await addSchedule(company.id, ownerEmployeeId, 1, 0, 1440);
  await sql`insert into public.absences (company_id, employee_id, period) values (${company.id}, ${ownerEmployeeId}, tstzrange('2031-08-01T00:00:00Z', '2031-08-20T00:00:00Z'))`;
  await page.goto('/de/dashboard/schedule');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
