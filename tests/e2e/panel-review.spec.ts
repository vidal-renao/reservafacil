import { expect, test, type Browser, type Page } from '@playwright/test';
import { addBooking, addCustomer, addEmployee, addService, addStaffUser, assignService, cleanup, createCompany, createUser, PASSWORD, sql, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// Correcciones de la revisión independiente de T-06 (A-01, A-04, A-05, A-08, A-09), con prueba que falla sin ellas.

test.afterAll(cleanup);

async function salon(browser: Browser): Promise<{ page: Page; company: { id: string; slug: string; name: string }; ownerEmployeeId: string; serviceId: string }> {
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

const list = (page: Page) => page.getByRole('list', { name: 'Reservierungen' });

test('A-01: el perfil público no se queda en caché: se ve lo editado y un slug creado después de un 404', async ({ browser }) => {
  const { page, company } = await salon(browser);
  const visitor = await (await browser.newContext()).newPage();

  const before = await visitor.goto(`/de/${company.slug}`);
  expect(before?.status()).toBe(200);
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(company.name);

  await page.goto('/de/dashboard/profile');
  await page.getByLabel('Name des Salons').fill('Salon Nuevo Nombre');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await visitor.goto(`/de/${company.slug}`);
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Salon Nuevo Nombre');

  // Un slug inexistente da 404 y, cuando se crea, la misma dirección pasa a existir.
  const future = `t06-${company.slug.slice(4)}-b`;
  expect((await visitor.goto(`/de/${future}`))?.status()).toBe(404);
  await sql`insert into public.companies (slug, name) values (${future}, 'Creado después')`;
  try {
    const after = await visitor.goto(`/de/${future}`);
    expect(after?.status()).toBe(200);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Creado después');
  } finally {
    await sql`delete from public.companies where slug = ${future}`;
  }
});

test('REQ-016: un empleado cancela con éxito su propia reserva', async ({ browser }) => {
  const { company, serviceId } = await salon(browser);
  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  await assignService(company.id, staff.employeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Clienta de Berta');
  const start = new Date(Date.now() + 86_400_000 * 3).toISOString();
  const bookingId = await addBooking(company.id, { customerId, employeeId: staff.employeeId, serviceId, start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString() });

  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard/calendar?view=upcoming');
  await list(staffPage).getByRole('link', { name: 'Stornieren' }).click();
  await staffPage.getByRole('button', { name: 'Ja, stornieren' }).click();
  await expect(staffPage.locator('main').getByRole('status')).toContainText('Clienta de Berta');
  const rows = await sql<{ status: string; cancelled_by_ref: string | null }[]>`select status, cancelled_by_ref from public.bookings where id = ${bookingId}`;
  expect(rows[0]?.status).toBe('cancelled');
  expect(rows[0]?.cancelled_by_ref).not.toBeNull();
});

test('A-08: una reserva ya empezada no ofrece reasignar, y cancelar una ya cancelada da un mensaje propio', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const other = await addEmployee(company.id, 'Carla');
  await assignService(company.id, other, serviceId);
  const customerId = await addCustomer(company.id, 'Clienta en curso');
  const start = new Date(Date.now() - 10 * 60_000).toISOString();
  const bookingId = await addBooking(company.id, { customerId, employeeId: ownerEmployeeId, serviceId, start, end: new Date(Date.now() + 20 * 60_000).toISOString() });

  await page.goto('/de/dashboard/calendar?view=upcoming');
  await expect(list(page).getByText('Clienta en curso')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Neu zuweisen' })).toHaveCount(0);

  // Otra pestaña cancela mientras esta sigue mostrando la reserva: el segundo intento ya no es una cancelación nueva.
  await list(page).getByRole('link', { name: 'Stornieren' }).click();
  const confirm = page.getByRole('button', { name: 'Ja, stornieren' });
  await expect(confirm).toBeVisible();
  await sql`update public.bookings set status = 'rescheduled' where id = ${bookingId}`;
  await confirm.click();
  await expect(page.locator('main').getByRole('alert')).toContainText('kann nicht mehr geändert werden');
});

test('A-09: guardar la asignación no borra las de un empleado dado de baja', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const gone = await addEmployee(company.id, 'Antigua', { active: false });
  await assignService(company.id, gone, serviceId);
  const colleague = await addEmployee(company.id, 'Dora');
  await assignService(company.id, colleague, serviceId);

  await page.goto('/de/dashboard/services');
  // Las tarjetas de servicio son <details> plegados: se abren todas antes de usar sus formularios.
  await page.locator('li.service-card details').evaluateAll((els) => els.forEach((el) => ((el as HTMLDetailsElement).open = true)));
  const form = page.locator('form', { has: page.locator(`input[name="serviceId"][value="${serviceId}"]`) }).filter({ has: page.getByRole('button', { name: 'Zuordnung speichern' }) });
  await form.getByLabel('Dora').uncheck();
  await form.getByRole('button', { name: 'Zuordnung speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const rows = await sql<{ employee_id: string }[]>`select employee_id from public.employee_services where service_id = ${serviceId}`;
  expect(rows.map((r) => r.employee_id).sort()).toEqual([gone, ownerEmployeeId].sort());
});

test('A-04/A-05: más de 500 reservas se recortan por orden con un aviso y todos los nombres de cliente se resuelven', async ({ browser }) => {
  const { page, company, ownerEmployeeId, serviceId } = await salon(browser);
  const day = '2031-05-05';
  // 501 clientes distintos y 501 reservas de 1 minuto seguidas (nunca solapan) en un mismo día.
  await sql`
    with c as (
      insert into public.customers (company_id, name)
      select ${company.id}, 'K-' || lpad(i::text, 3, '0') from generate_series(0, 500) i
      returning id, name
    )
    insert into public.bookings (company_id, customer_id, employee_id, service_id, period, source)
    select ${company.id}, c.id, ${ownerEmployeeId}, ${serviceId},
           tstzrange(timestamptz '2031-05-05 06:00:00+00' + (substr(c.name, 3)::int) * interval '1 minute',
                     timestamptz '2031-05-05 06:00:00+00' + (substr(c.name, 3)::int + 1) * interval '1 minute'), 'internal'
    from c`;
  await page.goto(`/de/dashboard/calendar?view=day&date=${day}`);
  await expect(page.locator('main').getByRole('status').filter({ hasText: '500' })).toBeVisible();
  await expect(list(page).getByRole('listitem')).toHaveCount(500);
  // Las primeras por hora, con su nombre (no «Kunde»): el nombre de la 500.ª se resolvió aunque haya cientos de clientes.
  await expect(list(page).getByText('K-000')).toBeVisible();
  await expect(list(page).getByText('K-499')).toBeVisible();
  await expect(list(page).getByText('K-500')).toHaveCount(0);
  await expect(list(page).getByText('Kunde', { exact: false }).first()).toHaveCount(0);
  expect(await page.locator('main').getByRole('alert').count()).toBe(0);
});
