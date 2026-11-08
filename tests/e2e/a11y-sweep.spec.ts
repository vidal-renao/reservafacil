import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addSchedule,
  addService,
  assignService,
  cleanup,
  createBookingWithToken,
  createCompany,
  createCompanyInvitation,
  createUser,
  PASSWORD,
  sql,
  uniqueEmail,
} from './helpers/backend';
import { login } from './helpers/ui';

// NFR-001 / NFR-002 (T-10): barrido de TODAS las pantallas en los tres idiomas con axe (WCAG 2.1 A y AA), sin desbordamiento
// horizontal a 375 px, el atributo lang correcto y, en un grupo representativo, también en modo oscuro. Complementa los recorridos
// con axe de cada tarea (flujo público, panel, derechos sobre los datos...).

test.afterAll(cleanup);

const LOCALES = ['de', 'en', 'es'] as const;

async function check(page: Page, path: string, locale: string, options: { status?: number } = {}): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(options.status ?? 200);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('main, h1').first()).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    path,
  ).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} a 375 px`).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('barrido de accesibilidad y 375 px: pantallas públicas y de invitación en DE, EN y ES', async ({ page }) => {
  test.setTimeout(600_000);
  const ownerId = await createUser(uniqueEmail('sweep-owner'));
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const employeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, employeeId, serviceId);
  await addSchedule(company.id, employeeId, 1, 540, 720);
  const { token } = await createBookingWithToken(company.id);
  const invitation = await createCompanyInvitation();

  for (const locale of LOCALES) {
    const paths = [
      `/${locale}`,
      `/${locale}/login`,
      `/${locale}/signup`,
      `/${locale}/forgot-password`,
      `/${locale}/reset-password`,
      `/${locale}/${company.slug}`,
      `/${locale}/${company.slug}/book?service=${serviceId}`,
      `/${locale}/booking/${token}`,
      `/${locale}/booking/${token}/change`,
      `/${locale}/onboarding/${invitation}`,
    ];
    for (const path of paths) await check(page, path, locale);
    // Enlaces inexistentes: mensaje claro, sin datos, con el código 404 o la página de aviso.
    await check(page, `/${locale}/booking/enlace-inexistente`, locale, { status: 200 });
    await check(page, `/${locale}/staff-invite/enlace-inexistente`, locale, { status: 200 });
    await check(page, `/${locale}/no-existe-ningun-salon`, locale, { status: 404 });
  }
});

test('barrido de accesibilidad y 375 px: panel del salón (owner) y cuenta del cliente en DE, EN y ES', async ({ browser }) => {
  test.setTimeout(600_000);
  const ownerEmail = uniqueEmail('sweep-owner2');
  const ownerId = await createUser(ownerEmail);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const employeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, employeeId, serviceId);
  await addSchedule(company.id, employeeId, 1, 540, 720);
  const customerEmail = uniqueEmail('sweep-cliente');
  const customerId = await addCustomer(company.id, 'Clara Barrido', customerEmail);
  const bookingId = await addBooking(company.id, {
    customerId,
    employeeId,
    serviceId,
    start: '2031-03-10T09:00:00Z',
    end: '2031-03-10T09:30:00Z',
  });
  await createUser(customerEmail);

  const owner = await (await browser.newContext()).newPage();
  await login(owner, ownerEmail, PASSWORD);
  for (const locale of LOCALES) {
    for (const path of ['dashboard', 'dashboard/calendar', 'dashboard/calendar/new', 'dashboard/schedule', 'dashboard/services', 'dashboard/profile', 'dashboard/customers', `dashboard/customers/${customerId}`]) {
      await check(owner, `/${locale}/${path}`, locale);
    }
    await check(owner, `/${locale}/dashboard/customers/${customerId}?confirm=anonymize`, locale);
  }

  const customer = await (await browser.newContext()).newPage();
  await login(customer, customerEmail, PASSWORD);
  for (const locale of LOCALES) {
    for (const path of ['account', `account/${bookingId}`, `account/${bookingId}/change`, 'account/data']) {
      await check(customer, `/${locale}/${path}`, locale);
    }
  }
});

test('modo oscuro: pantallas representativas siguen cumpliendo axe (contraste)', async ({ browser }) => {
  test.setTimeout(300_000);
  const ownerEmail = uniqueEmail('sweep-dark');
  const ownerId = await createUser(ownerEmail);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const employeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, employeeId, serviceId);
  await addSchedule(company.id, employeeId, 1, 540, 720);
  const context = await browser.newContext({ colorScheme: 'dark' });
  const page = await context.newPage();
  for (const path of ['/de', '/de/login', '/de/signup', `/de/${company.slug}`, `/de/${company.slug}/book?service=${serviceId}`, '/offline.html']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      `${path} (oscuro)`,
    ).toEqual([]);
  }
  await login(page, ownerEmail, PASSWORD);
  for (const path of ['/de/dashboard', '/de/dashboard/calendar', '/de/dashboard/customers']) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      `${path} (oscuro)`,
    ).toEqual([]);
  }
});
