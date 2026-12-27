import { expect, test } from '@playwright/test';
import { cleanup, createCompany, createUser, PASSWORD, sql, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// Alta rápida de servicios desde el catálogo de presets (sin precio, activos, sin duplicar nombres).

test.afterAll(cleanup);

test('el owner añade dos presets con un clic y aparecen en la lista; repetirlos no duplica', async ({ browser }) => {
  const email = uniqueEmail('owner');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  await page.goto('/de/dashboard/services');

  await page.getByLabel(/^Herrenschnitt/).check();
  await page.getByLabel(/^Färben/).check();
  await page.getByRole('button', { name: 'Ausgewählte hinzufügen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();

  const list = page.locator('ul.service-list');
  await expect(list.getByText('Herrenschnitt')).toBeVisible();
  await expect(list.getByText('Färben')).toBeVisible();
  const rows = await sql<{ name: string; duration_min: number; price_chf: string | null; active: boolean }[]>`
    select name, duration_min, price_chf, active from public.services where company_id = ${company.id} order by name`;
  expect(rows).toEqual([
    { name: 'Färben', duration_min: 90, price_chf: null, active: true },
    { name: 'Herrenschnitt', duration_min: 30, price_chf: null, active: true },
  ]);

  // Los ya creados desaparecen del catálogo y un envío forzado tampoco duplica.
  await expect(page.getByLabel(/^Herrenschnitt/)).toHaveCount(0);
  await page.locator('form.preset-form').evaluate((form) => {
    // Envío manipulado: un preset ya creado repetido y una clave inventada.
    for (const value of ['herrenschnitt', 'herrenschnitt', 'inventado']) {
      const input = Object.assign(document.createElement('input'), { type: 'hidden', name: 'presetKeys', value });
      form.append(input);
    }
  });
  await page.getByLabel(/^Damenschnitt/).check();
  await page.getByRole('button', { name: 'Ausgewählte hinzufügen' }).click();
  // Se espera a que la segunda alta aparezca en la lista: el aviso «Gespeichert» de la primera aún podría estar en pantalla.
  await expect(list.getByText('Damenschnitt')).toBeVisible();
  const count = await sql<{ n: number }[]>`select count(*)::int as n from public.services where company_id = ${company.id}`;
  expect(count[0]?.n).toBe(3);
});
