import { expect, test } from '@playwright/test';
import { addCustomer, cleanup, createCompany, createUser, PASSWORD, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// T-17 (CA-4 y CA-6): el menú del panel marca la sección actual y los controles miden al menos 44 px.

test.afterAll(cleanup);

test('el menú del panel marca solo la sección actual', async ({ page }) => {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const customerId = await addCustomer(company.id, 'Nav Kunde');
  await login(page, email, PASSWORD);

  const nav = page.getByRole('navigation', { name: 'Salon-Navigation' });
  const expectOnly = async (name: string | null): Promise<void> => {
    await expect(nav.locator('a[aria-current="page"]')).toHaveCount(name ? 1 : 0);
    if (name) await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
  };

  await page.goto('/de/dashboard');
  await expectOnly('Team');
  await page.goto('/de/dashboard/calendar');
  await expectOnly('Kalender');
  await page.goto('/de/dashboard/calendar/new');
  await expectOnly('Kalender');
  await page.goto('/de/dashboard/services');
  await expectOnly('Leistungen');
  await page.goto(`/de/dashboard/customers/${customerId}`);
  await expectOnly('Kunden');
});

test('botones, campos y enlaces del panel miden al menos 44 px a 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  await createCompany(ownerId, { ownerEmployee: true });
  await login(page, email, PASSWORD);

  const height = async (locator: ReturnType<typeof page.locator>): Promise<number> => (await locator.first().boundingBox())?.height ?? 0;
  await page.goto('/de/dashboard/calendar');
  expect(await height(page.getByRole('navigation', { name: 'Salon-Navigation' }).getByRole('link'))).toBeGreaterThanOrEqual(44);
  expect(await height(page.getByRole('navigation', { name: 'Ansicht' }).getByRole('link'))).toBeGreaterThanOrEqual(44);
  expect(await height(page.getByRole('button', { name: 'Anzeigen' }))).toBeGreaterThanOrEqual(44);
  expect(await height(page.getByLabel('Datum'))).toBeGreaterThanOrEqual(44);
});
