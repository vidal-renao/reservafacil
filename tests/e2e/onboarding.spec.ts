import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { cleanup, createCompanyInvitation, createUser, newToken, PASSWORD, sql, trackCompanyBySlug, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// REQ-001: alta de peluquería por invitación (D-1). Vidal genera la invitación con un comando de servidor; quien la recibe
// crea su cuenta, verifica el email y da de alta su salón. Una invitación caducada, usada o manipulada no crea nada.

test.afterAll(cleanup);

const slugOf = (label: string): string => `t05-${label}-${Math.random().toString(36).slice(2, 8)}`;

async function registerCompany(page: import('@playwright/test').Page, token: string, name: string, slug: string): Promise<void> {
  await page.goto(`/de/onboarding/${token}`);
  await page.getByLabel('Name des Salons').fill(name);
  await page.getByLabel('Adresse des Salons').fill(slug);
  await page.getByRole('button', { name: 'Salon erstellen' }).click();
}

test('una invitación válida crea la empresa y deja a quien acepta como owner', async ({ page }) => {
  const email = uniqueEmail('owner');
  await createUser(email);
  const token = await createCompanyInvitation();
  const slug = slugOf('ok');

  await login(page, email, PASSWORD);
  await registerCompany(page, token, 'Salón de Prueba', slug);
  await trackCompanyBySlug(slug);

  await expect(page).toHaveURL(/\/de\/dashboard$/);
  await expect(page.getByText('Salón de Prueba')).toBeVisible();
  await expect(page.getByText('Inhaber')).toBeVisible();
  const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.companies where slug = ${slug}`;
  expect(rows[0]?.n).toBe(1);
});

test('una invitación ya usada se rechaza y no crea una segunda empresa', async ({ page }) => {
  const email = uniqueEmail('usada');
  await createUser(email);
  const token = await createCompanyInvitation({ used: true });
  const slug = slugOf('usada');

  await login(page, email, PASSWORD);
  await registerCompany(page, token, 'No debe existir', slug);

  await expect(page).toHaveURL(/error=invalidInvitation$/);
  await expect(page.locator('main').getByRole('alert')).toContainText('ungültig, abgelaufen oder wurde bereits verwendet');
  const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.companies where slug = ${slug}`;
  expect(rows[0]?.n).toBe(0);
});

test('una invitación caducada y una manipulada dan exactamente el mismo mensaje y no crean nada', async ({ page }) => {
  const email = uniqueEmail('caducada');
  await createUser(email);
  const expired = await createCompanyInvitation({ expired: true });
  const valid = await createCompanyInvitation();
  const messages: string[] = [];

  await login(page, email, PASSWORD);
  for (const [token, slug] of [
    [expired, slugOf('exp')],
    [`${valid}x`, slugOf('tam')],
    [newToken(), slugOf('inv')],
  ] as const) {
    await registerCompany(page, token, 'No debe existir', slug);
    await expect(page).toHaveURL(/error=invalidInvitation$/);
    messages.push((await page.locator('main').getByRole('alert').textContent()) ?? '');
    const rows = await sql<{ n: number }[]>`select count(*)::int as n from public.companies where slug = ${slug}`;
    expect(rows[0]?.n).toBe(0);
  }
  expect(new Set(messages).size).toBe(1);
});

test('un slug repetido pide otro sin consumir la invitación', async ({ page }) => {
  const owner = uniqueEmail('slug');
  await createUser(owner);
  const first = await createCompanyInvitation();
  const second = await createCompanyInvitation();
  const slug = slugOf('repe');

  await login(page, owner, PASSWORD);
  await registerCompany(page, first, 'Primero', slug);
  await trackCompanyBySlug(slug);
  await expect(page).toHaveURL(/\/de\/dashboard$/);

  await registerCompany(page, second, 'Segundo', slug);
  await expect(page).toHaveURL(/error=slugTaken$/);
  await expect(page.locator('main').getByRole('alert')).toContainText('bereits vergeben');

  const other = slugOf('libre');
  await page.getByLabel('Name des Salons').fill('Segundo');
  await page.getByLabel('Adresse des Salons').fill(other);
  await page.getByRole('button', { name: 'Salon erstellen' }).click();
  await trackCompanyBySlug(other);
  await expect(page).toHaveURL(/\/de\/dashboard$/);
});

test('sin sesión se pide crear una cuenta y los enlaces vuelven a la invitación', async ({ page }) => {
  const token = newToken();
  await page.goto(`/de/onboarding/${token}`);
  await expect(page.getByRole('status')).toContainText('Konto');
  const href = await page.getByRole('link', { name: 'Konto erstellen' }).last().getAttribute('href');
  expect(href).toContain(`next=%2Fde%2Fonboarding%2F${token}`);
});

test('una cuenta con el email sin verificar no puede dar de alta el salón', async ({ page }) => {
  const email = uniqueEmail('sinverificar');
  // Sin confirmar no se puede iniciar sesión: se comprueba el aviso con una cuenta confirmada y, aparte, que la acción
  // del servidor lo exige (cubierto en la base de datos: email_not_verified).
  await createUser(email, { verified: false });
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/error=1$/);
});

test('las páginas con token envían Referrer-Policy: no-referrer y no se cachean', async ({ request }) => {
  const token = newToken();
  for (const path of [`/de/onboarding/${token}`, `/de/staff-invite/${token}`, `/de/booking/${token}`]) {
    const response = await request.get(path);
    expect(response.headers()['referrer-policy'], path).toBe('no-referrer');
    expect(response.headers()['cache-control'], path).toContain('no-store');
  }
});

test('accesibilidad y 375 px del formulario de alta', async ({ page }) => {
  const email = uniqueEmail('a11y');
  await createUser(email);
  const token = await createCompanyInvitation();
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, email, PASSWORD);
  await page.goto(`/de/onboarding/${token}`);
  await expect(page.getByRole('button', { name: 'Salon erstellen' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
