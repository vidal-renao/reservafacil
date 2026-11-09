import { expect, test } from '@playwright/test';
import { cleanup, createBookingWithToken, createCompany, createUser, PASSWORD, uniqueEmail } from './helpers/backend';
import { waitForMail } from './helpers/mailpit';
import { login } from './helpers/ui';

// Hallazgos de la revisión independiente de T-05 (cookies, cabeceras, enlaces de correo, /account, registro repetido).

test.afterAll(cleanup);

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

test('A-01: la cookie de sesión es httpOnly y SameSite=Lax', async ({ page, context }) => {
  const email = uniqueEmail('cookie');
  await createUser(email);
  await login(page, email, PASSWORD);
  const cookies = (await context.cookies()).filter((c) => /^sb-.*-auth-token/.test(c.name));
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) {
    expect(cookie.httpOnly, cookie.name).toBe(true);
    expect(cookie.sameSite, cookie.name).toBe('Lax');
  }
  // Nada del código del navegador puede leer la sesión.
  expect(await page.evaluate(() => document.cookie)).not.toContain('auth-token');
});

for (const path of ['/de/login', '/en/signup', '/es/forgot-password']) {
  test(`A-03: cabeceras de seguridad en ${path}`, async ({ request }) => {
    const headers = (await request.get(path)).headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['referrer-policy']).toBeTruthy();
  });
}

for (const locale of ['de', 'en', 'es']) {
  test(`las páginas con token mantienen no-referrer y no-store en /${locale}`, async ({ request }) => {
    for (const segment of ['onboarding', 'staff-invite', 'booking']) {
      const headers = (await request.get(`/${locale}/${segment}/abc_DEF-123`)).headers();
      expect(headers['referrer-policy'], `${locale}/${segment}`).toBe('no-referrer');
      expect(headers['cache-control'], `${locale}/${segment}`).toContain('no-store');
      expect(headers['x-frame-options']).toBe('DENY');
    }
  });
}

test('A-02: un enlace con dos token_hash o dos type se rechaza (fijación de sesión)', async ({ page }) => {
  const dup = 'token_hash=0000000000000000000000000000000000000000000000000000';
  await page.goto(`/auth/confirm?${dup}&type=signup&next=%2Fde%2Faccount&${dup.replace('0000', '1111')}`);
  await expect(page).toHaveURL(/\/de\/login\?linkError=1$/);
  await page.goto(`/auth/confirm?${dup}&type=signup&type=recovery&next=%2Fde%2Faccount`);
  await expect(page).toHaveURL(/\/de\/login\?linkError=1$/);
  await page.goto(`/auth/confirm?${dup}&type=magiclink&next=%2Fde%2Faccount`);
  await expect(page).toHaveURL(/\/de\/login\?linkError=1$/);
});

test('A-02: el ataque completo con un token_hash VÁLIDO del atacante no deja a la víctima con la sesión del atacante', async ({ page }) => {
  // 1) El atacante se registra con su propio email y obtiene de su correo un token_hash válido.
  const attacker = uniqueEmail('atacante');
  const own = await fetch(`${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent('http://localhost:3100/auth/confirm?next=/de/account')}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: attacker, password: PASSWORD }),
  });
  expect(own.ok).toBe(true);
  const attackerLink = (await waitForMail(attacker, 'ReservaFácil')).links.find((href) => href.includes('/auth/confirm')) ?? '';
  const attackerHash = new URL(attackerLink).searchParams.get('token_hash');
  expect(attackerHash).toBeTruthy();

  // 2) Pide a Auth un registro para el email de la víctima con un redirect_to que ya lleva el token del atacante.
  const victim = uniqueEmail('victima');
  const redirectTo = `http://localhost:3100/auth/confirm?token_hash=${attackerHash}&type=signup&next=/de/account`;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: victim, password: PASSWORD }),
  });
  expect(response.ok).toBe(true);

  // 3) El correo AUTÉNTICO de la víctima llega con dos token_hash, el del atacante primero.
  const link = (await waitForMail(victim, 'ReservaFácil')).links.find((href) => href.includes('/auth/confirm')) ?? '';
  expect(link.match(/token_hash=/g)?.length, 'el correo trae dos token_hash').toBe(2);

  // 4) La víctima abre su enlace: no debe quedar con la sesión del atacante.
  await page.goto(link);
  await expect(page).toHaveURL(/\/de\/login\?linkError=1$/);
  await page.goto('/de/account');
  await expect(page).toHaveURL(/\/de\/login/);
});

test('R-02 (T-10): el enlace de confirmación del atacante, abierto por la víctima, no abre ninguna sesión (login CSRF)', async ({ page }) => {
  const attacker = uniqueEmail('atacante-csrf');
  const own = await fetch(`${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent('http://localhost:3100/auth/confirm?next=/de/account')}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: attacker, password: PASSWORD }),
  });
  expect(own.ok).toBe(true);
  const attackerLink = (await waitForMail(attacker, 'ReservaFácil')).links.find((href) => href.includes('/auth/confirm')) ?? '';
  expect(attackerLink).toBeTruthy();

  // La víctima, sin sesión, abre el enlace que le mandó el atacante: la cuenta del atacante queda confirmada pero la víctima no entra.
  await page.goto(attackerLink);
  await expect(page).toHaveURL(/\/de\/login\?confirmed=1/);
  await page.goto('/de/account');
  await expect(page).toHaveURL(/\/de\/login/);
  await page.goto('/de/dashboard');
  await expect(page).toHaveURL(/\/de\/login/);
});

test('A-07: «mis reservas» de un owner no lista las reservas de los clientes del salón', async ({ page }) => {
  const email = uniqueEmail('owner-cuenta');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId);
  await createBookingWithToken(company.id);
  await login(page, email, PASSWORD);
  await page.goto('/de/account');
  await expect(page.getByText('noch keine Reservierungen')).toBeVisible();
  await expect(page.locator('main').getByText('Corte')).toHaveCount(0);
});

test('A-04: registrar dos veces seguidas el mismo email da la misma respuesta (el límite de frecuencia no delata la cuenta)', async ({ page }) => {
  const email = uniqueEmail('doble');
  const answers: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    await page.goto('/de/signup');
    await page.getByLabel('E-Mail').fill(email);
    await page.getByLabel('Passwort').fill(PASSWORD);
    await page.getByRole('button', { name: 'Konto erstellen' }).click();
    await page.waitForURL(/status=/);
    answers.push(page.url().split('status=')[1] ?? '');
  }
  expect(answers).toEqual(['check', 'check']);
});

test('A-12: un fallo del registro que no depende de la cuenta no dice «revisa tu correo»', async ({ page }) => {
  await page.goto('/de/signup');
  await page.getByLabel('E-Mail').fill(uniqueEmail('larga'));
  await page.getByLabel('Passwort').evaluate((input: HTMLInputElement) => {
    if (input.form) input.form.noValidate = true;
  });
  // GoTrue rechaza las contraseñas de más de 72 bytes: no es un éxito.
  await page.getByLabel('Passwort').fill('x'.repeat(80));
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await page.waitForURL(/status=/);
  expect(page.url()).not.toContain('status=check');
});
