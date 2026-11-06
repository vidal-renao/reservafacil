import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { cleanup, createCompany, createUser, PASSWORD, sql, uniqueEmail } from './helpers/backend';
import { countMails, waitForMail } from './helpers/mailpit';
import { login } from './helpers/ui';

// REQ-002 (invitar empleados) y REQ-030 (baja: el acceso se corta en la siguiente petición).

test.afterAll(cleanup);

async function ownerWithCompany(browser: Browser): Promise<{ page: Page; companyName: string; companyId: string }> {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  await page.goto('/de/dashboard');
  return { page, companyName: company.name, companyId: company.id };
}

async function invite(page: Page, email: string): Promise<string> {
  await page.getByLabel('E-Mail des Mitarbeiters').fill(email);
  await page.getByRole('button', { name: 'Einladung senden' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Einladung gesendet' })).toBeVisible();
  const mail = await waitForMail(email, 'Einladung');
  const link = mail.links.find((href) => href.includes('/staff-invite/'));
  if (!link) throw new Error('El correo no trae el enlace de invitación');
  return link;
}

test('REQ-002: el owner invita por email, el invitado acepta con su cuenta y entra como empleado', async ({ browser }) => {
  const { page: ownerPage, companyName } = await ownerWithCompany(browser);
  const inviteeEmail = uniqueEmail('empleado');
  await createUser(inviteeEmail);

  const link = await invite(ownerPage, inviteeEmail);
  // El enlace se construye desde APP_URL y el correo nombra al salón.
  expect(new URL(link).origin).toBe('http://localhost:3100');
  const mail = await waitForMail(inviteeEmail, 'Einladung');
  expect(mail.html).toContain(companyName);
  await expect(ownerPage.getByText(inviteeEmail)).toBeVisible();

  const inviteePage = await (await browser.newContext()).newPage();
  await login(inviteePage, inviteeEmail, PASSWORD);
  await inviteePage.goto(link);
  await inviteePage.getByLabel('Ihr Anzeigename').fill('Eva Empleada');
  await inviteePage.getByRole('button', { name: 'Einladung annehmen' }).click();

  await expect(inviteePage).toHaveURL(/\/de\/dashboard$/);
  await expect(inviteePage.getByText(companyName)).toBeVisible();
  await expect(inviteePage.getByText('Mitarbeiter', { exact: true })).toBeVisible();
  // Un empleado no ve la gestión de invitaciones.
  await expect(inviteePage.getByRole('heading', { name: 'Mitarbeiter einladen' })).toHaveCount(0);

  await ownerPage.reload();
  await expect(ownerPage.getByText('Eva Empleada · aktiv')).toBeVisible();
  // La invitación aceptada ya no figura como pendiente.
  await expect(ownerPage.getByText(inviteeEmail)).toHaveCount(0);
});

test('REQ-002: un enlace reenviado a otra cuenta no da acceso ni consume la invitación', async ({ browser }) => {
  const { page: ownerPage, companyId } = await ownerWithCompany(browser);
  const inviteeEmail = uniqueEmail('invitado');
  const intruderEmail = uniqueEmail('intruso');
  await createUser(inviteeEmail);
  const intruderId = await createUser(intruderEmail);

  const link = await invite(ownerPage, inviteeEmail);

  const intruderPage = await (await browser.newContext()).newPage();
  await login(intruderPage, intruderEmail, PASSWORD);
  await intruderPage.goto(link);
  await intruderPage.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(intruderPage.locator('main').getByRole('alert')).toContainText('ungültig, abgelaufen oder gilt für eine andere');

  const members = await sql<{ n: number }[]>`select count(*)::int as n from public.memberships where company_id = ${companyId} and user_id = ${intruderId}`;
  expect(members[0]?.n).toBe(0);
  await intruderPage.goto('/de/dashboard');
  await expect(intruderPage.getByRole('status')).toContainText('keinem Salon');

  // La invitación sigue disponible para su destinatario legítimo.
  const inviteePage = await (await browser.newContext()).newPage();
  await login(inviteePage, inviteeEmail, PASSWORD);
  await inviteePage.goto(link);
  await inviteePage.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(inviteePage).toHaveURL(/\/de\/dashboard$/);
});

test('REQ-002: una invitación caducada o con una cuenta sin sesión se rechaza', async ({ browser }) => {
  const { page: ownerPage, companyId } = await ownerWithCompany(browser);
  const inviteeEmail = uniqueEmail('caduca');
  await createUser(inviteeEmail);
  const link = await invite(ownerPage, inviteeEmail);

  await sql`update public.staff_invitations set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where company_id = ${companyId}`;
  const inviteePage = await (await browser.newContext()).newPage();
  await login(inviteePage, inviteeEmail, PASSWORD);
  await inviteePage.goto(link);
  await inviteePage.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(inviteePage.locator('main').getByRole('alert')).toContainText('ungültig');

  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto(link);
  await expect(anonymous.getByRole('status')).toContainText('Konto');
});

test('REQ-002: un email inválido no envía ninguna invitación', async ({ browser }) => {
  const { page: ownerPage } = await ownerWithCompany(browser);
  const input = ownerPage.getByLabel('E-Mail des Mitarbeiters');
  // Se salta la validación del navegador para comprobar la del servidor.
  await input.evaluate((el: HTMLInputElement) => {
    if (el.form) el.form.noValidate = true;
  });
  await input.fill('esto-no-es-un-email');
  await ownerPage.getByRole('button', { name: 'Einladung senden' }).click();
  await expect(ownerPage).toHaveURL(/invite=error$/);
  await expect(ownerPage.locator('main').getByRole('alert')).toContainText('konnte nicht gesendet werden');
});

test('REQ-030: al dar de baja a un empleado, su siguiente petición ya no ve nada del salón', async ({ browser }) => {
  const { page: ownerPage, companyName } = await ownerWithCompany(browser);
  const employeeEmail = uniqueEmail('baja');
  await createUser(employeeEmail);
  const link = await invite(ownerPage, employeeEmail);

  const employeePage = await (await browser.newContext()).newPage();
  await login(employeePage, employeeEmail, PASSWORD);
  await employeePage.goto(link);
  await employeePage.getByLabel('Ihr Anzeigename').fill('Baja Prueba');
  await employeePage.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(employeePage.getByText(companyName)).toBeVisible();

  await ownerPage.reload();
  await ownerPage.getByRole('button', { name: /Deaktivieren\s+Baja Prueba/ }).click();
  await expect(ownerPage.getByRole('status').filter({ hasText: 'Mitarbeiter deaktiviert' })).toContainText('Offene künftige Termine: 0');

  // Misma sesión, siguiente petición: sin datos del salón.
  await employeePage.reload();
  await expect(employeePage.getByRole('status')).toContainText('keinem Salon');
  await expect(employeePage.getByText(companyName)).toHaveCount(0);
  await expect(employeePage.getByRole('heading', { name: 'Team' })).toHaveCount(0);
});

test('REQ-030: no se puede dar de baja al último owner', async ({ browser }) => {
  const { page, companyId } = await ownerWithCompany(browser);
  await page.getByRole('button', { name: /Deaktivieren\s+Owner/ }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('letzte Inhaber');
  const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.memberships where company_id = ${companyId} and role = 'owner' and active`;
  expect(rows[0]?.n).toBe(1);
});

test('no se envía correo a un destinatario cuando la invitación falla', async ({ browser }) => {
  const { page } = await ownerWithCompany(browser);
  const victim = uniqueEmail('nadie');
  const input = page.getByLabel('E-Mail des Mitarbeiters');
  // Se salta la validación del navegador para comprobar la del servidor.
  await input.evaluate((el: HTMLInputElement) => {
    if (el.form) el.form.noValidate = true;
  });
  await input.fill(`${victim} extra`);
  await page.getByRole('button', { name: 'Einladung senden' }).click();
  await expect(page).toHaveURL(/invite=error$/);
  await expect(page.locator('main').getByRole('alert')).toBeVisible();
  expect(await countMails(victim)).toBe(0);
});

test('accesibilidad y 375 px del panel del salón', async ({ browser }) => {
  const { page } = await ownerWithCompany(browser);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/de/dashboard');
  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
