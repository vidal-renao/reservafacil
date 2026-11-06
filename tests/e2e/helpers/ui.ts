import type { Page } from '@playwright/test';

/** Inicia sesión y espera a que la acción del servidor termine (la URL cambia, sea a la cuenta o al error genérico). */
export async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/de/login');
  const loginUrl = page.url();
  await page.getByLabel('E-Mail').fill(email);
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.waitForURL((url) => url.href !== loginUrl);
}
