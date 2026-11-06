import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { cleanup, createBookingWithToken, createCompany, createUser, newToken, uniqueEmail } from './helpers/backend';

// REQ-005: la reserva con enlace personal. El token solo da acceso a esa reserva, no muestra datos del cliente y un enlace
// caducado, manipulado o inexistente da exactamente la misma respuesta.

test.afterAll(cleanup);

test('el enlace muestra la reserva del salón sin datos personales del cliente', async ({ page }) => {
  const company = await createCompany(await createUser(uniqueEmail('salon')));
  const { token } = await createBookingWithToken(company.id);

  const response = await page.goto(`/de/booking/${token}`);
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  expect(response?.headers()['cache-control']).toContain('no-store');
  await expect(page.getByRole('heading', { level: 1, name: 'Ihre Reservierung' })).toBeVisible();
  await expect(page.getByText(company.name)).toBeVisible();
  await expect(page.getByText('Corte')).toBeVisible();
  await expect(page.getByText('Bestätigt')).toBeVisible();
  const body = (await page.locator('main').textContent()) ?? '';
  expect(body).not.toContain('Cliente Secreto');
  expect(body).not.toContain('secreto@test.local');
});

test('un enlace caducado, uno manipulado y uno inexistente dan exactamente el mismo mensaje', async ({ page }) => {
  const company = await createCompany(await createUser(uniqueEmail('salon')));
  const valid = await createBookingWithToken(company.id);
  const expired = await createBookingWithToken(company.id, { expiredToken: true });

  const bodies: string[] = [];
  for (const token of [expired.token, `${valid.token}x`, valid.token.slice(0, -1), newToken()]) {
    await page.goto(`/de/booking/${token}`);
    await expect(page.locator('main').getByRole('alert')).toContainText('ungültig oder abgelaufen');
    bodies.push((await page.locator('main').textContent()) ?? '');
  }
  expect(new Set(bodies).size).toBe(1);
  expect(bodies[0]).not.toContain(company.name);
});

test('el enlace sirve en los tres idiomas', async ({ page }) => {
  const company = await createCompany(await createUser(uniqueEmail('salon')));
  const { token } = await createBookingWithToken(company.id);
  await page.goto(`/en/booking/${token}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Your booking' })).toBeVisible();
  await expect(page.getByText('Confirmed')).toBeVisible();
  await page.goto(`/es/booking/${token}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Tu reserva' })).toBeVisible();
  await expect(page.getByText('Confirmada')).toBeVisible();
});

test('accesibilidad y 375 px de la página de la reserva', async ({ page }) => {
  const company = await createCompany(await createUser(uniqueEmail('salon')));
  const { token } = await createBookingWithToken(company.id);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/de/booking/${token}`);
  await expect(page.getByText('Bestätigt')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
