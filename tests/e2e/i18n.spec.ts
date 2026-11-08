import { expect, test } from '@playwright/test';
import {
  addBooking,
  addCustomer,
  addEmployee,
  addSchedule,
  addService,
  assignService,
  cleanup,
  createCompany,
  createUser,
  hash,
  newToken,
  PASSWORD,
  sql,
  uniqueEmail,
} from './helpers/backend';
import { login } from './helpers/ui';

// REQ-022: toda la interfaz en DE, EN y ES con DE por defecto; ninguna clave sin traducir llega a la pantalla; fechas como
// 06.11.2026 y horas en 24 h. La igualdad de claves entre idiomas la prueba el test unitario de paridad.

test.afterAll(cleanup);

const LOCALES = ['de', 'en', 'es'] as const;
// Una clave sin traducir se pinta como «espacio.clave» (por ejemplo «panel.nav.calendar»).
const UNTRANSLATED = /\b(common|home|login|signup|forgot|reset|dashboard|panel|public|book|booking|account|privacy|notify|onboarding|staffInvite|email|nav)\.[a-z][A-Za-z]+(\.[A-Za-z]+)*\b/;

test('la raíz lleva al alemán, el idioma por defecto', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/de$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('un idioma desconocido da 404', async ({ page }) => {
  const response = await page.goto('/fr/login');
  expect(response?.status()).toBe(404);
});

test('las pantallas públicas están en cada idioma, con su atributo lang y sin claves sin traducir', async ({ page }) => {
  const ownerId = await createUser(uniqueEmail('owner'));
  const company = await createCompany(ownerId);
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  const employeeId = await addEmployee(company.id, 'Ana');
  await assignService(company.id, employeeId, serviceId);
  await addSchedule(company.id, employeeId, 1, 540, 720);

  const titles: Record<(typeof LOCALES)[number], Record<string, string>> = {
    de: { login: 'Anmelden', signup: 'Konto erstellen', forgot: 'Passwort zurücksetzen' },
    en: { login: 'Sign in', signup: 'Create account', forgot: 'Reset password' },
    es: { login: 'Iniciar sesión', signup: 'Crear cuenta', forgot: 'Restablecer contraseña' },
  };
  for (const locale of LOCALES) {
    for (const [path, key] of [['login', 'login'], ['signup', 'signup'], ['forgot-password', 'forgot']] as const) {
      await page.goto(`/${locale}/${path}`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.getByRole('heading', { level: 1, name: titles[locale][key] })).toBeVisible();
    }
    for (const path of ['', `/${company.slug}`, `/${company.slug}/book?service=${serviceId}`, '/booking/enlace-inexistente']) {
      await page.goto(`/${locale}${path}`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      expect(await page.locator('body').innerText()).not.toMatch(UNTRANSLATED);
    }
  }
});

test('la reserva y el panel muestran las fechas como 06.11.2026 y las horas en 24 h en los tres idiomas', async ({ browser }) => {
  const ownerEmail = uniqueEmail('owner');
  const ownerId = await createUser(ownerEmail);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const employeeId = employees[0]?.id ?? '';
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, employeeId, serviceId);
  const customerId = await addCustomer(company.id, 'Clara Idiomas', uniqueEmail('c'));
  const start = '2031-01-14T14:30:00Z'; // 15:30 en Zúrich (invierno)
  const bookingId = await addBooking(company.id, { customerId, employeeId, serviceId, start, end: '2031-01-14T15:00:00Z' });
  const token = newToken();
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at) values (${hash(token)}, ${bookingId}, '2031-01-14T15:00:00Z')`;

  const visitor = await (await browser.newContext()).newPage();
  for (const locale of LOCALES) {
    await visitor.goto(`/${locale}/booking/${token}`);
    await expect(visitor.locator('main')).toContainText('14.01.2031 15:30');
    expect(await visitor.locator('main').innerText()).not.toMatch(UNTRANSLATED);
  }

  const owner = await (await browser.newContext()).newPage();
  await login(owner, ownerEmail, PASSWORD);
  for (const [locale, heading] of [['de', 'Kalender'], ['en', 'Calendar'], ['es', 'Calendario']] as const) {
    await owner.goto(`/${locale}/dashboard/calendar?view=day&date=2031-01-14`);
    await expect(owner.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(owner.locator('main')).toContainText('14.01.2031');
    await expect(owner.locator('main')).toContainText('15:30–16:00');
    expect(await owner.locator('main').innerText()).not.toMatch(UNTRANSLATED);
    for (const path of ['services', 'schedule', 'profile', 'customers', '']) {
      await owner.goto(`/${locale}/dashboard${path ? `/${path}` : ''}`);
      expect(await owner.locator('main').innerText()).not.toMatch(UNTRANSLATED);
    }
  }
});
