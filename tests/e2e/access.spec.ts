import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { cleanup, createCompany, createUser, PASSWORD, uniqueEmail } from './helpers/backend';
import { countMails, deleteMailsTo, waitForMail } from './helpers/mailpit';
import { login } from './helpers/ui';

// REQ-003 (login del personal), REQ-004/REQ-031 (cuenta de cliente: registro, verificación, login y recuperación).
// Cada prueba usa un email único; los usuarios se borran al terminar.

test.afterAll(cleanup);

test('un cliente con cuenta inicia sesión y ve su cuenta', async ({ page }) => {
  const email = uniqueEmail('login');
  await createUser(email);
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/de\/account$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mein Konto' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});

test('REQ-003: contraseña incorrecta y email inexistente dan exactamente el mismo error', async ({ page }) => {
  const email = uniqueEmail('generic');
  await createUser(email);

  await login(page, email, 'contraseña-incorrecta-123');
  const wrongPassword = await page.locator('main').getByRole('alert').textContent();
  await expect(page).toHaveURL(/\/de\/login\?error=1$/);

  await login(page, uniqueEmail('inexistente'), 'contraseña-incorrecta-123');
  const unknownEmail = await page.locator('main').getByRole('alert').textContent();
  await expect(page).toHaveURL(/\/de\/login\?error=1$/);

  expect(wrongPassword).toBe(unknownEmail);
  expect(wrongPassword).toContain('nicht korrekt');
});

test('REQ-003: un usuario sin empresa ve un aviso y ningún dato en el panel del salón', async ({ page }) => {
  const email = uniqueEmail('sinempresa');
  await createUser(email);
  await login(page, email, PASSWORD);
  await page.goto('/de/dashboard');
  await expect(page.getByRole('status')).toContainText('keinem Salon');
  await expect(page.getByRole('heading', { name: 'Team' })).toHaveCount(0);
});

test('REQ-003: el panel del salón exige sesión y devuelve al panel tras iniciarla', async ({ page }) => {
  const email = uniqueEmail('panel');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId);
  await page.goto('/de/dashboard');
  await expect(page).toHaveURL(/\/de\/login\?next=%2Fde%2Fdashboard$/);
  await page.getByLabel('E-Mail').fill(email);
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page).toHaveURL(/\/de\/dashboard$/);
  await expect(page.getByText(company.name)).toBeVisible();
});

test('el parámetro next no permite redirigir fuera de la aplicación', async ({ page }) => {
  const email = uniqueEmail('next');
  await createUser(email);
  await page.goto('/de/login?next=https%3A%2F%2Fevil.example%2Fde%2Faccount');
  await page.getByLabel('E-Mail').fill(email);
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page).toHaveURL(/localhost:3100\/de\/account$/);
});

test('REQ-031: registro, verificación por email, inicio de sesión y cierre de sesión', async ({ page }) => {
  const email = uniqueEmail('signup');
  await page.goto('/de/signup');
  await page.getByLabel('Name').fill('Ana Prueba');
  await page.getByLabel('E-Mail').fill(email);
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page.getByRole('status')).toContainText('Bestätigung');

  const mail = await waitForMail(email, 'ReservaFácil');
  const link = mail.links.find((href) => href.includes('/auth/confirm'));
  expect(link, 'el correo tiene un enlace de confirmación').toBeTruthy();
  // El enlace se construye desde APP_URL, no desde la cabecera Host de la petición.
  expect(new URL(link ?? '').origin).toBe('http://localhost:3100');

  // Sin verificar no se puede entrar: el error es el genérico.
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/de\/login\?error=1$/);

  // Confirmar la cuenta NO abre sesión (login CSRF, T-10): se vuelve al inicio de sesión con un aviso y se entra con la contraseña.
  await page.goto(link ?? '');
  await expect(page).toHaveURL(/\/de\/login\?confirmed=1/);
  await expect(page.getByRole('status')).toContainText('bestätigt');
  await page.goto('/de/account');
  await expect(page).toHaveURL(/\/de\/login/);
  await login(page, email, PASSWORD);
  await expect(page.getByText(email)).toBeVisible();
  await expect(page).toHaveURL(/\/de\/account$/);
});

test('REQ-031: registrar un email que ya existe da la misma respuesta y no revela la cuenta', async ({ page }) => {
  const existing = uniqueEmail('existente');
  await createUser(existing);

  const messages: string[] = [];
  for (const email of [existing, uniqueEmail('nuevo')]) {
    await page.goto('/de/signup');
    await page.getByLabel('E-Mail').fill(email);
    await page.getByLabel('Passwort').fill(PASSWORD);
    await page.getByRole('button', { name: 'Konto erstellen' }).click();
    await expect(page).toHaveURL(/status=check$/);
    messages.push((await page.getByRole('status').textContent()) ?? '');
  }
  expect(messages[0]).toBe(messages[1]);
});

test('el registro rechaza una contraseña corta con un aviso, sin crear la cuenta', async ({ page }) => {
  const email = uniqueEmail('corta');
  await page.goto('/de/signup');
  await page.getByLabel('E-Mail').fill(email);
  // El navegador ya exige 10 caracteres; se salta para comprobar también la validación del servidor.
  await page.getByLabel('Passwort').evaluate((input: HTMLInputElement) => {
    input.removeAttribute('minlength');
  });
  await page.getByLabel('Passwort').fill('corta');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('mindestens 10 Zeichen');
  expect(await countMails(email)).toBe(0);
});

test('REQ-031: recuperar la contraseña (misma respuesta exista o no la cuenta) y entrar con la nueva', async ({ page }) => {
  const email = uniqueEmail('recuperar');
  await createUser(email);
  const nueva = 'otra-clave-larga-5678';

  const answers: string[] = [];
  for (const target of [email, uniqueEmail('desconocido')]) {
    await page.goto('/de/forgot-password');
    await page.getByLabel('E-Mail').fill(target);
    await page.getByRole('button', { name: 'Link senden' }).click();
    await expect(page).toHaveURL(/status=sent$/);
    answers.push((await page.getByRole('status').textContent()) ?? '');
  }
  expect(answers[0]).toBe(answers[1]);

  const mail = await waitForMail(email, 'Passwort');
  const link = mail.links.find((href) => href.includes('/auth/confirm'));
  expect(link).toBeTruthy();
  await page.goto(link ?? '');
  await expect(page).toHaveURL(/\/de\/reset-password$/);
  await page.getByLabel('Neues Passwort').fill(nueva);
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByRole('status')).toContainText('geändert');

  await page.getByRole('button', { name: 'Abmelden' }).click();
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/error=1$/);
  await login(page, email, nueva);
  await expect(page).toHaveURL(/\/de\/account$/);
});

test('no se envía ningún correo al pedir recuperar una cuenta que no existe', async ({ page }) => {
  const email = uniqueEmail('fantasma');
  await deleteMailsTo(email);
  await page.goto('/de/forgot-password');
  await page.getByLabel('E-Mail').fill(email);
  await page.getByRole('button', { name: 'Link senden' }).click();
  await expect(page).toHaveURL(/status=sent$/);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(await countMails(email)).toBe(0);
});

test('un enlace de confirmación manipulado o caducado lleva al login con un aviso', async ({ page }) => {
  await page.goto('/auth/confirm?token_hash=0000000000000000000000000000000000000000000000000000&type=signup&next=%2Fde%2Faccount');
  await expect(page).toHaveURL(/\/de\/login\?linkError=1$/);
  await expect(page.locator('main').getByRole('alert')).toContainText('ungültig oder abgelaufen');
});

test('la ruta de confirmación no redirige fuera de la aplicación', async ({ page }) => {
  await page.goto('/auth/confirm?token_hash=0000000000000000000000000000000000000000000000000000&type=signup&next=https%3A%2F%2Fevil.example');
  await expect(page).toHaveURL(/localhost:3100\/de\/login\?linkError=1$/);
});

test('el proxy único añade su cabecera y enruta por idioma', async ({ request }) => {
  const response = await request.get('/de', { maxRedirects: 0 });
  expect(response.headers()['x-reservafacil-proxy']).toBe('1');
  const root = await request.get('/en/login', { maxRedirects: 0 });
  expect(root.headers()['x-reservafacil-proxy']).toBe('1');
});

for (const path of ['/de/login', '/de/signup', '/de/forgot-password', '/en/login', '/es/signup']) {
  test(`accesibilidad y 375 px: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });
}

test('idioma: los textos cambian con la ruta y la página declara su lang', async ({ page }) => {
  await page.goto('/es/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeVisible();
  await page.goto('/en/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
});
