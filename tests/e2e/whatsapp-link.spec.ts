import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { addEmployee, addService, assignService, cleanup, createCompany, createUser, PASSWORD, sql, uniqueEmail } from './helpers/backend';
import { login } from './helpers/ui';

// SPEC-002 nivel A (T-11): botón «Reservar por WhatsApp» en el perfil público. Enlace wa.me con un mensaje preparado; sin API ni coste.

test.afterAll(cleanup);

async function ownerSession(browser: Browser): Promise<{ page: Page; company: { id: string; slug: string; name: string } }> {
  const email = uniqueEmail('owner-wa');
  const ownerId = await createUser(email);
  const company = await createCompany(ownerId, { ownerEmployee: true });
  const employees = await sql<{ id: string }[]>`select id from public.employees where company_id = ${company.id}`;
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  await assignService(company.id, employees[0]?.id ?? '', serviceId);
  const page = await (await browser.newContext()).newPage();
  await login(page, email, PASSWORD);
  return { page, company };
}

const whatsappLink = (page: Page) => page.getByRole('link', { name: /WhatsApp/ });

test('el owner guarda el número, la página pública muestra el botón en los tres idiomas y el enlace lleva a wa.me con el mensaje', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  await page.goto('/de/dashboard/profile');
  await page.getByLabel('WhatsApp-Nummer').fill('079 123 45 67');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const rows = await sql<{ whatsapp_phone: string | null }[]>`select whatsapp_phone from public.companies where id = ${company.id}`;
  expect(rows[0]?.whatsapp_phone).toBe('+41791234567');

  const visitor = await (await browser.newContext()).newPage();
  for (const [locale, label, greeting] of [
    ['de', 'Per WhatsApp reservieren', 'Hallo, ich möchte bei'],
    ['en', 'Book via WhatsApp', 'Hello, I would like to book an appointment at'],
    ['es', 'Reservar por WhatsApp', 'Hola, quisiera reservar una cita en'],
  ] as const) {
    await visitor.goto(`/${locale}/${company.slug}`);
    const link = visitor.getByRole('link', { name: label });
    await expect(link).toBeVisible();
    const url = new URL((await link.getAttribute('href')) ?? '');
    expect(url.origin + url.pathname).toBe('https://wa.me/41791234567');
    const text = url.searchParams.get('text') ?? '';
    expect(text).toContain(greeting);
    expect(text).toContain(company.name);
    expect(text).toContain(`/${locale}/${company.slug}`);
    expect([...url.searchParams.keys()]).toEqual(['text']);
  }

  // Accesible y sin desbordamiento en el móvil.
  await visitor.goto(`/de/${company.slug}`);
  const results = await new AxeBuilder({ page: visitor }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await visitor.setViewportSize({ width: 375, height: 812 });
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('sin número no hay botón; un número inválido se rechaza sin guardar nada; quitar el número oculta el botón', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/de/${company.slug}`);
  await expect(whatsappLink(visitor)).toHaveCount(0);

  await page.goto('/de/dashboard/profile');
  await page.getByLabel('WhatsApp-Nummer').fill('wa.me/41791234567');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Bitte Eingaben prüfen' })).toBeVisible();
  let rows = await sql<{ whatsapp_phone: string | null }[]>`select whatsapp_phone from public.companies where id = ${company.id}`;
  expect(rows[0]?.whatsapp_phone).toBeNull();

  await page.goto('/de/dashboard/profile');
  await page.getByLabel('WhatsApp-Nummer').fill('+34 612 345 678');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await visitor.goto(`/de/${company.slug}`);
  await expect(whatsappLink(visitor)).toHaveAttribute('href', /^https:\/\/wa\.me\/34612345678\?text=/);

  await page.goto('/de/dashboard/profile');
  await page.getByLabel('WhatsApp-Nummer').fill('');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  rows = await sql<{ whatsapp_phone: string | null }[]>`select whatsapp_phone from public.companies where id = ${company.id}`;
  expect(rows[0]?.whatsapp_phone).toBeNull();
  await visitor.goto(`/de/${company.slug}`);
  await expect(whatsappLink(visitor)).toHaveCount(0);
});

test('el nombre del salón con caracteres especiales va codificado en el enlace y no rompe la página', async ({ browser }) => {
  const { page, company } = await ownerSession(browser);
  const name = 'Salon <b>&"Ñ #1?';
  await page.goto('/de/dashboard/profile');
  await page.getByLabel('Name des Salons').fill(name);
  await page.getByLabel('WhatsApp-Nummer').fill('+41 79 123 45 67');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/de/${company.slug}`);
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(name);
  const url = new URL((await whatsappLink(visitor).getAttribute('href')) ?? '');
  expect(url.hash).toBe('');
  expect([...url.searchParams.keys()]).toEqual(['text']);
  expect(url.searchParams.get('text')).toContain(name);
  expect(await visitor.locator('main b').count()).toBe(0);
});

test('un employee no puede cambiar el número de WhatsApp del salón', async ({ browser }) => {
  const { company } = await ownerSession(browser);
  const employeeEmail = uniqueEmail('emp-wa');
  const employeeUser = await createUser(employeeEmail);
  await sql`insert into public.memberships (company_id, user_id, role) values (${company.id}, ${employeeUser}, 'employee')`;
  await addEmployee(company.id, 'Berta', { userId: employeeUser });
  const page = await (await browser.newContext()).newPage();
  await login(page, employeeEmail, PASSWORD);
  await page.goto('/de/dashboard/profile');
  await expect(page.getByLabel('WhatsApp-Nummer')).toHaveCount(0);
  const rows = await sql<{ whatsapp_phone: string | null }[]>`select whatsapp_phone from public.companies where id = ${company.id}`;
  expect(rows[0]?.whatsapp_phone).toBeNull();
});
