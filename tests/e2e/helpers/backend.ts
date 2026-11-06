import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';

// Preparación y limpieza de datos de las pruebas E2E contra el Supabase LOCAL: usuarios (API de administración de Auth) y
// filas de base de datos (conexión directa). Solo se ejecuta contra hosts locales.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} no está definida (ver .env.local)`);
  return value;
}

const dbUrl = required('SUPABASE_DB_URL');
const apiUrl = required('NEXT_PUBLIC_SUPABASE_URL');
for (const value of [dbUrl, apiUrl]) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname)) {
    throw new Error('Las pruebas E2E solo se ejecutan contra la base local');
  }
}

export const sql = postgres(dbUrl, { max: 4, connect_timeout: 10 });
const admin = createClient(apiUrl, required('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

export const PASSWORD = 'una-clave-larga-1234';
export const hash = (token: string): Buffer => createHash('sha256').update(token, 'utf8').digest();
export const newToken = (): string => randomBytes(32).toString('base64url');

const users = new Set<string>();
const companies = new Set<string>();
const emails = new Set<string>();

export const uniqueEmail = (label: string): string => {
  const email = `t05-${label}-${randomUUID().slice(0, 8)}@test.local`;
  emails.add(email);
  return email;
};

/** Usuario ya confirmado (o sin confirmar si verified=false), creado por la API de administración. */
export async function createUser(email: string, options: { verified?: boolean; password?: string } = {}): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: options.password ?? PASSWORD,
    email_confirm: options.verified ?? true,
  });
  if (error || !data.user) throw new Error(`No se pudo crear el usuario: ${error?.message ?? 'sin datos'}`);
  users.add(data.user.id);
  return data.user.id;
}

export async function userIdByEmail(email: string): Promise<string | undefined> {
  const rows = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${email.toLowerCase()}`;
  const id = rows[0]?.id;
  if (id) users.add(id);
  return id;
}

/** Empresa con su owner (y, si se pide, una ficha de empleado para el owner). */
export async function createCompany(ownerId: string, options: { ownerEmployee?: boolean } = {}): Promise<{ id: string; slug: string; name: string }> {
  const slug = `t05-${randomUUID().slice(0, 8)}`;
  const name = `Salón ${slug}`;
  const rows = await sql<{ id: string }[]>`insert into public.companies (slug, name, phone) values (${slug}, ${name}, '+41 44 000 00 00') returning id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('No se creó la empresa');
  companies.add(id);
  await sql`insert into public.memberships (company_id, user_id, role) values (${id}, ${ownerId}, 'owner')`;
  if (options.ownerEmployee) {
    await sql`insert into public.employees (company_id, user_id, display_name) values (${id}, ${ownerId}, 'Owner')`;
  }
  return { id, slug, name };
}

export async function createCompanyInvitation(options: { expired?: boolean; used?: boolean } = {}): Promise<string> {
  const token = newToken();
  await sql`insert into private.company_invitations (token_hash, expires_at, used_at)
            values (${hash(token)}, ${options.expired ? sql`now() - interval '1 minute'` : sql`now() + interval '7 days'`}, ${options.used ? sql`now()` : null})`;
  return token;
}

export async function trackCompanyBySlug(slug: string): Promise<void> {
  const rows = await sql<{ id: string }[]>`select id from public.companies where slug = ${slug}`;
  for (const row of rows) companies.add(row.id);
}

/** Reserva con enlace: devuelve el token en claro. */
export async function createBookingWithToken(companyId: string, options: { expiredToken?: boolean } = {}): Promise<{ token: string; bookingId: string }> {
  const employee = (await sql<{ id: string }[]>`insert into public.employees (company_id, display_name) values (${companyId}, 'Ana') returning id`)[0]?.id;
  const service = (await sql<{ id: string }[]>`insert into public.services (company_id, name, duration_min) values (${companyId}, 'Corte', 30) returning id`)[0]?.id;
  const customer = (await sql<{ id: string }[]>`insert into public.customers (company_id, name, email) values (${companyId}, 'Cliente Secreto', 'secreto@test.local') returning id`)[0]?.id;
  const booking = (
    await sql<{ id: string }[]>`
      insert into public.bookings (company_id, customer_id, employee_id, service_id, period)
      values (${companyId}, ${customer ?? ''}, ${employee ?? ''}, ${service ?? ''}, tstzrange(now() + interval '3 days', now() + interval '3 days 30 minutes'))
      returning id`
  )[0]?.id;
  if (!booking) throw new Error('No se creó la reserva');
  const token = newToken();
  await sql`insert into private.booking_tokens (token_hash, booking_id, expires_at)
            values (${hash(token)}, ${booking}, ${options.expiredToken ? sql`now() - interval '1 minute'` : sql`now() + interval '3 days 30 minutes'`})`;
  return { token, bookingId: booking };
}

export async function cleanup(): Promise<void> {
  if (companies.size > 0) await sql`delete from public.companies where id = any(${[...companies]}::uuid[])`;
  // Las empresas creadas por el flujo de alta se localizan por el usuario owner.
  if (users.size > 0) {
    await sql`delete from public.companies where id in (select company_id from public.memberships where user_id = any(${[...users]}::uuid[]) and role = 'owner')`;
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }
  for (const email of emails) {
    const id = await userIdByEmail(email);
    if (id) await admin.auth.admin.deleteUser(id);
  }
  // La conexión no se cierra aquí: varios ficheros de prueba comparten el módulo dentro del mismo proceso.
}
