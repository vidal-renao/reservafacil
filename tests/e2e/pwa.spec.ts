import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// REQ-023: la aplicación se puede instalar (manifiesto válido, iconos, service worker) y sin conexión muestra una página clara
// que NO finge reservas ni guarda páginas con datos de nadie.

interface Manifest {
  name?: string;
  short_name?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  background_color?: string;
  theme_color?: string;
  lang?: string;
  icons?: { src: string; sizes: string; type: string; purpose?: string }[];
}

async function registered(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    // «ready» ya puede resolverse con el worker activándose: se espera a que termine.
    if (worker && worker.state !== 'activated') {
      await new Promise<void>((resolve) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated') resolve();
        });
      });
    }
    return `${registration.scope}|${worker?.state ?? 'sin-activar'}`;
  });
}

test('el manifiesto es válido y está enlazado desde la página', async ({ page, request }) => {
  await page.goto('/de');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const response = await request.get(href ?? '');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('json');
  const manifest = (await response.json()) as Manifest;

  expect(manifest.name).toBe('ReservaFácil');
  expect(manifest.short_name?.length ?? 0).toBeGreaterThan(0);
  expect(manifest.short_name?.length ?? 99).toBeLessThanOrEqual(12);
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/de');
  expect(manifest.scope).toBe('/');
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  const sizes = (manifest.icons ?? []).map((icon) => `${icon.sizes}:${icon.purpose ?? 'any'}`);
  expect(sizes).toContain('192x192:any');
  expect(sizes).toContain('512x512:any');
  expect(sizes).toContain('512x512:maskable');

  // Cada icono existe, es un PNG y mide lo que dice.
  for (const icon of manifest.icons ?? []) {
    expect(icon.type).toBe('image/png');
    const file = await request.get(icon.src);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toContain('image/png');
    const bytes = await file.body();
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const [width, height] = icon.sizes.split('x').map(Number);
    expect(bytes.readUInt32BE(16)).toBe(width);
    expect(bytes.readUInt32BE(20)).toBe(height);
  }
});

test('la página declara el color del tema y el icono para iOS', async ({ page }) => {
  await page.goto('/de');
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', /^#[0-9a-f]{6}$/i);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /icon/);
});

test('el service worker se registra, se activa y se sirve sin caché', async ({ page, request }) => {
  await page.goto('/de');
  const result = await registered(page);
  expect(result).toBe('http://localhost:3100/|activated');
  const response = await request.get('/sw.js');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('javascript');
  expect(response.headers()['cache-control']).toContain('no-cache');
});

test('sin conexión una navegación muestra una página clara en el idioma de la dirección y no hay formularios ni reservas', async ({ page, context }) => {
  await page.goto('/de');
  await registered(page);
  await context.setOffline(true);

  for (const [path, heading, text] of [
    ['/de/dashboard', 'Keine Internetverbindung', 'Reservierungen sind ohne Verbindung nicht möglich'],
    ['/en/some-salon/book', 'No internet connection', 'Bookings are not possible without a connection'],
    ['/es/account', 'Sin conexión a internet', 'Sin conexión no se pueden hacer reservas'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.locator('main')).toContainText(text);
    await expect(page.locator('form')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Erneut versuchen|Try again|Intentar de nuevo/ })).toBeVisible();
  }
  // Solo se muestra el idioma de la dirección.
  await page.goto('/de/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toHaveCount(0);
  await context.setOffline(false);
});

test('no se guarda ninguna página con datos: tras visitar una reserva, sin conexión sigue saliendo la página sin conexión', async ({ page, context }) => {
  await page.goto('/de');
  await registered(page);
  // Una página que existe y muestra datos (la de un enlace inexistente es suficiente para que se intente cachear algo).
  await page.goto('/de/booking/enlace-de-prueba');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await context.setOffline(true);
  await page.goto('/de/booking/enlace-de-prueba');
  await expect(page.getByRole('heading', { level: 1, name: 'Keine Internetverbindung' })).toBeVisible();
  await page.goto('/de');
  await expect(page.getByRole('heading', { level: 1, name: 'Keine Internetverbindung' })).toBeVisible();
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const entries: string[] = [];
    for (const name of names) for (const request of await (await caches.open(name)).keys()) entries.push(new URL(request.url).pathname);
    return entries;
  });
  expect(cached).toEqual(['/offline.html']);
  await context.setOffline(false);
});

test('sin conexión solo se sustituyen las navegaciones: una petición de datos falla y no recibe la página sin conexión', async ({ page, context }) => {
  await page.goto('/de');
  await registered(page);
  await context.setOffline(true);
  const outcome = await page.evaluate(() => fetch('/api/no-existe').then((response) => `status:${response.status}`, () => 'error de red'));
  expect(outcome).toBe('error de red');
  await context.setOffline(false);
});

test('el botón «Erneut versuchen» recarga y, con la conexión de vuelta, aparece la aplicación', async ({ page, context }) => {
  await page.goto('/de');
  await registered(page);
  await context.setOffline(true);
  await page.goto('/de');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'ReservaFácil' })).toBeVisible();
});

test('la página sin conexión cumple axe, cabe en 375 px y respeta el modo oscuro', async ({ page }) => {
  await page.goto('/offline.html');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).not.toBe('rgb(255, 255, 255)');
});
