import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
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
  PASSWORD,
  sql,
  uniqueEmail,
} from './helpers/backend';
import { login } from './helpers/ui';

// REQ-011 (reservar), REQ-012 (sin reservas dobles), REQ-015 (aviso de menos de 12 h), REQ-034 (calendario de días libres),
// REQ-028 (límites), REQ-004 (reserva con cuenta), NFR-001/002/004. Las comprobaciones miran la base de datos.

test.afterAll(cleanup);

// Las direcciones son distintas en cada ejecución: los intentos por IP (REQ-028) se guardan en la base de datos durante una hora.
const runId = Math.floor(Math.random() * 65_000);
let ipCounter = 0;
const nextIp = (): string => `10.${runId >> 8}.${runId & 255}.${(ipCounter += 1)}`;

interface Salon {
  company: { id: string; slug: string; name: string };
  serviceId: string;
  ana: string;
  berta: string;
}

/** Salón con dos empleadas que trabajan los lunes de 09:00 a 12:00 y un servicio de 30 minutos. */
async function salon(): Promise<Salon> {
  const ownerId = await createUser(uniqueEmail('owner'));
  const company = await createCompany(ownerId);
  const serviceId = await addService(company.id, 'Corte', { duration: 30, price: 40 });
  const ana = await addEmployee(company.id, 'Ana');
  const berta = await addEmployee(company.id, 'Berta');
  for (const id of [ana, berta]) {
    await assignService(company.id, id, serviceId);
    await addSchedule(company.id, id, 1, 540, 720);
  }
  return { company, serviceId, ana, berta };
}

async function visitor(browser: Browser, ip: string = nextIp()): Promise<Page> {
  return (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } })).newPage();
}

/** Lunes dentro del horizonte (a partir de la semana próxima) como AAAA-MM-DD. */
function nextMonday(weeksAhead = 1): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7 * weeksAhead);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const bookUrl = (s: Salon, day: string, extra = ''): string =>
  `/de/${s.company.slug}/book?service=${s.serviceId}&employee=any&month=${day.slice(0, 7)}&day=${day}${extra}`;

async function pickSlot(page: Page, time: string): Promise<void> {
  await page.getByRole('link', { name: time, exact: true }).click();
}

async function fillAndBook(page: Page, email: string, name = 'Clara Cliente'): Promise<void> {
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('E-Mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click();
}

async function axeAndNarrow(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('REQ-011/034: un cliente reserva recorriendo la página pública y llega a su reserva con enlace', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);

  await page.goto(`/de/${s.company.slug}`);
  await page.getByRole('link', { name: /Reservieren.*Corte/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Termin buchen' })).toBeVisible();
  // Calendario: solo los lunes (los únicos días con horario) se pueden elegir; el resto son texto, no enlaces.
  await expect(page.getByRole('table')).toBeVisible();
  const mondayLinks = await page.getByRole('table').getByRole('link').count();
  expect(mondayLinks).toBeGreaterThan(0);
  await page.goto(bookUrl(s, monday).replace(/&day=[^&]*/, ''));
  // El lunes elegido, no el primer día libre: el primero puede caer a menos de 12 h (domingo por la noche).
  const dayLink = page.locator(`table a[href*="day=${monday}"]`);
  await dayLink.click();

  // Con «cualquier empleado» se ofrecen los huecos de las dos (sin duplicar horas).
  await expect(page.getByRole('link', { name: '09:00', exact: true })).toHaveCount(1);
  await pickSlot(page, '09:00');
  await expect(page.getByRole('button', { name: 'Verbindlich buchen' })).toBeVisible();
  await expect(page.getByText('weniger als 12 Stunden')).toHaveCount(0);

  const email = uniqueEmail('cliente');
  await fillAndBook(page, email);
  await expect(page).toHaveURL(/\/de\/booking\/[A-Za-z0-9_-]{40,}\?new=1$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Ihre Reservierung' })).toBeVisible();
  await expect(page.locator('main').getByRole('status')).toContainText('bestätigt');
  await expect(page.getByText('Corte')).toBeVisible();

  const rows = await sql<{ status: string; employee_id: string; source: string; email: string; tokens: number }[]>`
    select b.status, b.employee_id, b.source, c.email::text as email,
           (select count(*)::int from private.booking_tokens t where t.booking_id = b.id) as tokens
    from public.bookings b join public.customers c on c.id = b.customer_id where b.company_id = ${s.company.id}`;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'confirmed', source: 'public', email });
  // Un enlace de la página de confirmación y, desde T-08, otro por cada email enviado (cada mensaje lleva el suyo).
  expect(rows[0]?.tokens).toBeGreaterThanOrEqual(1);
  expect(rows[0]?.tokens).toBeLessThanOrEqual(2);
  expect([s.ana, s.berta]).toContain(rows[0]?.employee_id);

  // La página de huecos no está en caché: el hueco reservado sigue ofreciéndose a la otra empleada, pero tras dos reservas desaparece.
  await page.goto(bookUrl(s, monday));
  await expect(page.getByRole('link', { name: '09:00', exact: true })).toHaveCount(1);
});

test('REQ-012: con «cualquier empleado» dos reservas al mismo hueco van a empleadas distintas y después el hueco desaparece', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  for (let i = 0; i < 2; i += 1) {
    const page = await visitor(browser);
    await page.goto(bookUrl(s, monday));
    await pickSlot(page, '10:00');
    await fillAndBook(page, uniqueEmail(`c${i}`));
    await expect(page).toHaveURL(/\/booking\//);
  }
  const rows = await sql<{ employee_id: string }[]>`select employee_id from public.bookings where company_id = ${s.company.id} and status = 'confirmed' order by employee_id`;
  expect(rows).toHaveLength(2);
  expect(new Set(rows.map((r) => r.employee_id)).size).toBe(2);
  // La página se genera en cada petición: con las dos ocupadas, el hueco ya no se ofrece.
  const third = await visitor(browser);
  await third.goto(bookUrl(s, monday));
  await expect(third.getByRole('link', { name: '10:30', exact: true })).toBeVisible(); // 10:15 solapa con las dos reservas de 10:00
  await expect(third.getByRole('link', { name: '10:00', exact: true })).toHaveCount(0);
});

test('REQ-011: si el hueco se ocupa entre la consulta y la confirmación se avisa, se refresca y se puede elegir otro', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);
  await page.goto(`${bookUrl(s, monday)}`);
  await pickSlot(page, '09:30');
  await page.waitForURL(/slot=/);
  await expect(page.getByRole('button', { name: 'Verbindlich buchen' })).toBeVisible();
  const slotValue = new URL(page.url()).searchParams.get('slot');
  if (!slotValue) throw new Error('El hueco no está en la dirección');
  // Mientras la persona rellena el formulario, las dos empleadas se quedan sin ese hueco.
  const customerId = await addCustomer(s.company.id, 'Llegaron antes');
  for (const employeeId of [s.ana, s.berta]) {
    await addBooking(s.company.id, { customerId, employeeId, serviceId: s.serviceId, start: slotValue, end: new Date(new Date(slotValue).getTime() + 30 * 60_000).toISOString() });
  }
  await fillAndBook(page, uniqueEmail('tarde'));
  await expect(page.locator('main').getByRole('alert')).toContainText('soeben vergeben');
  // Se puede continuar: la página muestra los huecos actuales y el ocupado ya no está.
  await expect(page.getByRole('link', { name: '09:30', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '10:00', exact: true })).toBeVisible(); // 09:45 solapa con las dos reservas de 09:30
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id} and status = 'confirmed'`)[0]?.n).toBe(2);
});

test('REQ-015: una reserva a menos de 12 h se permite con un aviso previo y después no ofrece cancelar ni modificar', async ({ browser }) => {
  const ownerId = await createUser(uniqueEmail('owner'));
  const company = await createCompany(ownerId);
  const serviceId = await addService(company.id, 'Express', { duration: 15 });
  const ana = await addEmployee(company.id, 'Ana');
  await assignService(company.id, ana, serviceId);
  for (let weekday = 1; weekday <= 7; weekday += 1) await addSchedule(company.id, ana, weekday, 0, 1440);
  const page = await visitor(browser);

  // El primer día con huecos: hoy (si queda alguno) o mañana, siempre a menos de 12 h para el primer hueco.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date());
  await page.goto(`/de/${company.slug}/book?service=${serviceId}&employee=any&month=${today.slice(0, 7)}&day=${today}`);
  const first = page.getByRole('link', { name: /^\d{2}:\d{2}$/ }).first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.locator('main').getByText('weniger als 12 Stunden')).toBeVisible();
  await fillAndBook(page, uniqueEmail('tarde'));
  await expect(page).toHaveURL(/\/booking\/.+\?new=1$/);
  // Ya no se puede cancelar ni modificar online y se muestra el contacto del salón.
  await expect(page.getByRole('link', { name: 'Verschieben' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Stornieren' })).toHaveCount(0);
  await expect(page.locator('main')).toContainText('+41 44 000 00 00');
});

test('una petición forzada (hora pasada, servicio de otra empresa, empleado ajeno) se rechaza y no crea nada', async ({ browser }) => {
  const s = await salon();
  const other = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);
  const attempts: [string, string, string][] = [
    ['start', '2020-01-06T09:00:00.000Z', 'no longer used'],
    ['serviceId', other.serviceId, 'service of another company'],
    ['employee', other.ana, 'employee of another company'],
  ];
  for (const [field, value] of attempts) {
    await page.goto(bookUrl(s, monday));
    await pickSlot(page, '09:00');
    await page.locator(`form input[name="${field}"]`).evaluate((el, v) => ((el as HTMLInputElement).value = v), value);
    await fillAndBook(page, uniqueEmail('forzada'));
    await expect(page.locator('main').getByRole('alert')).toBeVisible();
  }
  const total = await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id in (${s.company.id}, ${other.company.id})`;
  expect(total[0]?.n).toBe(0);
});

test('un hueco manipulado en la dirección (que no está en la lista) no abre el formulario', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);
  for (const slot of ['2031-01-01T03:00:00.000Z', `${monday}T03:00:00.000Z`, 'basura']) {
    await page.goto(`${bookUrl(s, monday)}&slot=${slot}`);
    await expect(page.getByRole('link', { name: '09:00', exact: true })).toBeVisible(); // la página sigue ofreciendo los huecos reales
    await expect(page.getByRole('button', { name: 'Verbindlich buchen' })).toHaveCount(0);
  }
});

test('NFR-004: datos inválidos dan un mensaje claro sin perder el sitio y no crean nada', async ({ browser }) => {
  const s = await salon();
  const page = await visitor(browser);
  await page.goto(bookUrl(s, nextMonday()));
  await pickSlot(page, '09:00');
  await page.locator('form').evaluate((el) => {
    (el as HTMLFormElement).noValidate = true;
    el.querySelectorAll('input[type="email"]').forEach((input) => ((input as HTMLInputElement).type = 'text'));
  });
  await page.getByLabel('Name', { exact: true }).fill('   ');
  await page.getByLabel('E-Mail', { exact: true }).fill('no-es-un-email');
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Bitte Eingaben prüfen');
  await expect(page.getByRole('table')).toBeVisible(); // puede continuar desde el calendario
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id}`)[0]?.n).toBe(0);
});

test('REQ-028: el límite por IP rechaza con un mensaje y la salida de llamar al salón; otra IP tiene su propio cupo', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const original = (await sql<{ int_value: number }[]>`select int_value from private.settings where key = 'rate.bookings_per_ip_per_hour'`)[0]?.int_value ?? 10;
  await sql`update private.settings set int_value = 2 where key = 'rate.bookings_per_ip_per_hour'`;
  try {
    const sameIp = nextIp();
    const slots = ['09:00', '09:15', '09:30'];
    for (const [i, time] of slots.entries()) {
      const page = await visitor(browser, sameIp);
      await page.goto(bookUrl(s, monday));
      await pickSlot(page, time);
      await fillAndBook(page, uniqueEmail(`ip${i}`));
      if (i < 2) {
        await expect(page).toHaveURL(/\/booking\//);
      } else {
        await expect(page.locator('main').getByRole('alert')).toContainText('Zu viele');
        await expect(page.locator('main')).toContainText('+41 44 000 00 00');
      }
    }
    expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id}`)[0]?.n).toBe(2);
    const fresh = await visitor(browser, nextIp());
    await fresh.goto(bookUrl(s, monday));
    await pickSlot(fresh, '10:00');
    await fillAndBook(fresh, uniqueEmail('otraip'));
    await expect(fresh).toHaveURL(/\/booking\//);
  } finally {
    await sql`update private.settings set int_value = ${original} where key = 'rate.bookings_per_ip_per_hour'`;
  }
});

test('REQ-028: más de tres reservas activas con el mismo email en un salón se rechazan con un mensaje', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const email = uniqueEmail('muchas');
  const times = ['09:00', '09:15', '09:30', '09:45'];
  for (const [i, time] of times.entries()) {
    const page = await visitor(browser);
    await page.goto(bookUrl(s, monday));
    await pickSlot(page, time);
    await fillAndBook(page, email);
    if (i < 3) await expect(page).toHaveURL(/\/booking\//);
    else await expect(page.locator('main').getByRole('alert')).toContainText('maximale Anzahl');
  }
  expect((await sql<{ n: number }[]>`select count(*)::int as n from public.bookings where company_id = ${s.company.id}`)[0]?.n).toBe(3);
});

test('REQ-004: una cuenta con sesión reserva y la ve en «mis reservas»', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const email = uniqueEmail('cuenta');
  await createUser(email);
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': nextIp() } });
  const page = await context.newPage();
  await login(page, email, PASSWORD);
  await page.goto(bookUrl(s, monday));
  await pickSlot(page, '11:00');
  await expect(page.getByLabel('E-Mail', { exact: true })).toHaveValue(email); // precargado con el de la cuenta
  // Con sesión el email es el de la cuenta y no se edita.
  await expect(page.getByLabel('E-Mail', { exact: true })).not.toBeEditable();
  await page.getByLabel('Name', { exact: true }).fill('Clara Cuenta');
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click();
  await expect(page).toHaveURL(/\/booking\//);
  const rows = await sql<{ user_id: string | null }[]>`select c.user_id from public.bookings b join public.customers c on c.id = b.customer_id where b.company_id = ${s.company.id}`;
  expect(rows[0]?.user_id).not.toBeNull();
  await page.goto('/de/account');
  await expect(page.getByRole('list').getByText('Corte')).toBeVisible();
  await expect(page.getByRole('link', { name: /Details/ })).toBeVisible();
});

test('un servicio inexistente o una empresa inexistente: 404 o vuelta a la lista de servicios, nunca un error', async ({ browser }) => {
  const s = await salon();
  const page = await visitor(browser);
  expect((await page.goto('/de/no-existe-este-salon/book'))?.status()).toBe(404);
  const response = await page.goto(`/de/${s.company.slug}/book?service=${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('link', { name: /Corte/ })).toBeVisible();
  await page.goto(`/de/${s.company.slug}/book?service=no-es-uuid&month=2026-13&day=basura&slot=basura&employee=basura`);
  await expect(page.getByRole('link', { name: /Corte/ })).toBeVisible();
});

test('un mes sin días libres lo indica y deja pasar al siguiente; no se puede ir más allá del horizonte', async ({ browser }) => {
  const s = await salon();
  const page = await visitor(browser);
  const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date()).slice(0, 7);
  await sql`delete from public.weekly_schedules where company_id = ${s.company.id}`;
  await page.goto(`/de/${s.company.slug}/book?service=${s.serviceId}&employee=any&month=${thisMonth}`);
  await expect(page.locator('main')).toContainText('keine freien Tage');
  await expect(page.getByRole('link', { name: 'Nächster Monat' })).toBeVisible();
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(0);
  // Un mes lejano fuera del horizonte (60 días): sin enlace al siguiente y ningún día elegible.
  const far = new Date();
  far.setUTCMonth(far.getUTCMonth() + 6);
  await page.goto(`/de/${s.company.slug}/book?service=${s.serviceId}&employee=any&month=${far.toISOString().slice(0, 7)}`);
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Nächster Monat' })).toHaveCount(0);
});

test('NFR-001: se completa una reserva solo con el teclado y el foco es visible', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);
  await page.goto(`/de/${s.company.slug}`);

  const activate = async (name: string | RegExp, role: 'link' | 'button' = 'link') => {
    const target = page.getByRole(role, { name });
    await target.focus();
    await expect(target).toBeFocused();
    const outline = await target.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
    await page.keyboard.press('Enter');
  };
  await activate(/Reservieren.*Corte/);
  await page.goto(bookUrl(s, monday).replace(/&day=[^&]*/, ''));
  await activate(new RegExp(`^\\d+, \\D*${monday.slice(8)}\\.${monday.slice(5, 7)}\\.${monday.slice(0, 4)}$`));
  await activate('09:00');
  await page.getByLabel('Name', { exact: true }).focus();
  await page.keyboard.type('Clara Teclado');
  await page.keyboard.press('Tab');
  await page.keyboard.type(uniqueEmail('teclado'));
  await page.keyboard.press('Tab'); // teléfono
  await page.keyboard.press('Tab'); // consentimiento SMS
  await page.keyboard.press('Tab'); // botón
  await expect(page.getByRole('button', { name: 'Verbindlich buchen' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/booking\//);
});

test('NFR-001/002: cada paso del flujo público cumple axe y cabe en 375 px', async ({ browser }) => {
  const s = await salon();
  const monday = nextMonday();
  const page = await visitor(browser);
  const steps = [
    `/de/${s.company.slug}`,
    `/de/${s.company.slug}/book`,
    `/de/${s.company.slug}/book?service=${s.serviceId}&employee=any&month=${monday.slice(0, 7)}`,
    bookUrl(s, monday),
  ];
  for (const path of steps) {
    await page.goto(path);
    await axeAndNarrow(page);
  }
  await page.goto(bookUrl(s, monday));
  await pickSlot(page, '09:00');
  await axeAndNarrow(page);
});
