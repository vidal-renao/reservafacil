import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { addStaffUser, cleanup, createCompany, createUser, PASSWORD, sql, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// Un salón de una sola persona: el owner crea su propia ficha de empleado para poder recibir reservas.

test.afterAll(cleanup);

const BUTTON = 'Mich als Mitarbeiter hinzufügen';
const NAME = 'Ihr Name für Kundinnen und Kunden';

async function ownerPage(browser: Browser, ownerEmployee: boolean): Promise<{ page: Page; userId: string; company: { id: string } }> {
  const email = uniqueEmail('owner-self');
  const userId = await createUser(email);
  const company = await createCompany(userId, { ownerEmployee });
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  return { page, userId, company };
}

const rowsOf = (companyId: string) =>
  sql<{ user_id: string | null; display_name: string; active: boolean }[]>`select user_id, display_name, active from public.employees where company_id = ${companyId}`;

test('el owner sin ficha se añade como empleado, queda ligado a su cuenta y el botón desaparece', async ({ browser }) => {
  const { page, userId, company } = await ownerPage(browser, false);
  await page.goto('/de/dashboard');
  await page.getByLabel(NAME).fill('  Vidal  ');
  await page.getByRole('button', { name: BUTTON }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mitarbeiter' })).toBeVisible();
  expect(await rowsOf(company.id)).toEqual([{ user_id: userId, display_name: 'Vidal', active: true }]);
  await expect(page.getByRole('button', { name: BUTTON })).toHaveCount(0);

  await page.goto('/de/dashboard/schedule');
  await expect(page.getByRole('button', { name: 'Zeitraum hinzufügen' })).toBeVisible();
});

test('un nombre vacío se rechaza en el servidor y no crea nada', async ({ browser }) => {
  const { page, company } = await ownerPage(browser, false);
  await page.goto('/de/dashboard');
  await page.getByLabel(NAME).evaluate((el) => (el as HTMLInputElement).removeAttribute('required'));
  await page.getByLabel(NAME).fill('   ');
  await page.getByRole('button', { name: BUTTON }).click();
  await expect(page.locator('main').getByRole('alert')).toBeVisible();
  expect(await rowsOf(company.id)).toEqual([]);
});

test('enviar dos veces el formulario no duplica la ficha', async ({ browser }) => {
  const { page, userId, company } = await ownerPage(browser, false);
  await page.goto('/de/dashboard');
  const stale = await page.context().newPage();
  await stale.goto('/de/dashboard');
  await page.getByLabel(NAME).fill('Vidal');
  await page.getByRole('button', { name: BUTTON }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mitarbeiter' })).toBeVisible();
  await stale.getByLabel(NAME).fill('Otro nombre');
  await stale.getByRole('button', { name: BUTTON }).click();
  await expect(stale.getByRole('button', { name: BUTTON })).toHaveCount(0);
  expect(await rowsOf(company.id)).toEqual([{ user_id: userId, display_name: 'Vidal', active: true }]);
});

test('no se ofrece al owner que ya tiene ficha ni a un empleado', async ({ browser }) => {
  const { page, company } = await ownerPage(browser, true);
  await page.goto('/de/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: BUTTON })).toHaveCount(0);

  const staff = await addStaffUser(company.id, 'staff', 'Berta');
  const staffPage = await (await browser.newContext()).newPage();
  await login(staffPage, staff.email, PASSWORD);
  await staffPage.goto('/de/dashboard');
  await expect(staffPage.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(staffPage.getByRole('button', { name: BUTTON })).toHaveCount(0);
});

test('la pantalla con el formulario cumple axe y cabe en 375 px', async ({ browser }) => {
  const { page } = await ownerPage(browser, false);
  await page.goto('/de/dashboard');
  await expect(page.getByRole('button', { name: BUTTON })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
