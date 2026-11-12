'use server';

import { redirect as nextRedirect } from 'next/navigation';
import { z } from 'zod';
import { goer } from '@/lib/go';
import { getCurrentUser, isEmailVerified } from '@/lib/auth';
import { sendEmail } from '@/lib/email';
import { staffInvitationEmail } from '@/lib/email/templates';
import { getEnv } from '@/lib/env';
import { asLocale, type Locale } from '@/lib/locales';
import { serviceRpc, userRpc } from '@/lib/rpc';
import { safeNextPath } from '@/lib/safe-redirect';
import {
  acceptCompanySchema,
  acceptStaffSchema,
  deactivateEmployeeSchema,
  forgotSchema,
  inviteStaffSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
} from '@/lib/schemas';
import { selfEmployeeSchema } from '@/lib/panel-schemas';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};


// --- Acceso ------------------------------------------------------------------------------------------------------

export async function loginAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const next = safeNextPath(field(form, 'next'), '');
  const parsed = loginSchema.safeParse({ email: field(form, 'email'), password: field(form, 'password') });
  // Un formulario mal formado y unas credenciales incorrectas dan EXACTAMENTE la misma respuesta (REQ-003).
  if (!parsed.success) return go('/login', { error: '1' });
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return go('/login', { error: '1' });
  if (next) return nextRedirect(next);
  const { data } = await supabase.from('memberships').select('company_id').eq('active', true).limit(1);
  // El personal llega al calendario (REQ-003); quien solo es cliente, a su cuenta.
  return go(Array.isArray(data) && data.length > 0 ? '/dashboard/calendar' : '/account');
}

export async function logoutAction(locale: Locale): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  return goer(locale)('/login');
}

export async function signupAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const next = safeNextPath(field(form, 'next'), `/${locale}/account`);
  const parsed = signupSchema.safeParse({
    email: field(form, 'email'),
    password: field(form, 'password'),
    name: field(form, 'name'),
    locale,
  });
  if (!parsed.success) return go('/signup', { status: 'invalid' });
  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: `${getEnv().APP_URL}/auth/confirm?next=${encodeURIComponent(next)}`,
      data: { locale: input.locale, name: input.name },
    },
  });
  // Con la confirmación de email activada, registrar un email que ya existe no da error: la respuesta es la misma
  // (REQ-031). Solo se distinguen los fallos que no dependen de la cuenta.
  if (error?.code === 'weak_password') return go('/signup', { status: 'invalid' });
  // El límite de frecuencia de correos (429) solo salta si ya se envió uno a ese email: tratarlo como error delataría que
  // la cuenta existe y no está confirmada, así que da la misma respuesta que un registro normal. Cualquier otro fallo que
  // no dependa de la cuenta no debe decir «revisa tu correo».
  // GoTrue responde 422 user_already_exists a un email ya registrado y confirmado: en pantalla es igual que un alta normal.
  const sameAsSuccess = error?.code === 'over_email_send_rate_limit' || error?.code === 'user_already_exists' || error?.status === 429;
  if (error && !sameAsSuccess) return go('/signup', { status: 'error' });
  return go('/signup', { status: 'check' });
}

export async function forgotPasswordAction(locale: Locale, form: FormData): Promise<void> {
  const parsed = forgotSchema.safeParse({ email: field(form, 'email'), locale });
  if (parsed.success) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${getEnv().APP_URL}/auth/confirm?next=${encodeURIComponent(`/${asLocale(locale)}/reset-password`)}`,
    });
  }
  // Siempre la misma respuesta, exista o no la cuenta.
  return goer(locale)('/forgot-password', { status: 'sent' });
}

export async function resetPasswordAction(locale: Locale, form: FormData): Promise<void> {
  const go = goer(locale);
  const user = await getCurrentUser();
  if (!user) return go('/reset-password', { status: 'needLink' });
  const parsed = resetPasswordSchema.safeParse({ password: field(form, 'password') });
  if (!parsed.success) return go('/reset-password', { status: 'invalid' });
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return go('/reset-password', { status: 'invalid' });
  // Cambiar la contraseña cierra las demás sesiones de la cuenta (un dispositivo ajeno no se queda dentro).
  await supabase.auth.signOut({ scope: 'others' });
  return go('/reset-password', { status: 'done' });
}

// --- Alta de peluquería (REQ-001) ----------------------------------------------------------------------------------

const ONBOARDING_ERRORS: Record<string, string> = {
  invalid_invitation: 'invalidInvitation',
  invalid_slug: 'invalidSlug',
  slug_taken: 'slugTaken',
  invalid_input: 'invalidInput',
  email_not_verified: 'needVerify',
};

export async function acceptCompanyAction(locale: Locale, token: string, form: FormData): Promise<void> {
  const go = goer(locale);
  const here = (error: string): never => go(`/onboarding/${token}`, { error });
  const user = await getCurrentUser();
  if (!user) return here('needAccount');
  if (!isEmailVerified(user)) return here('needVerify');
  const parsed = acceptCompanySchema.safeParse({ token, slug: field(form, 'slug'), name: field(form, 'name') });
  if (!parsed.success) {
    const slugIssue = parsed.error.issues.some((issue) => issue.path[0] === 'slug');
    return here(slugIssue ? 'invalidSlug' : 'invalidInput');
  }
  const res = await serviceRpc().acceptCompanyInvitation(parsed.data.token, user.id, parsed.data.slug, parsed.data.name);
  if (!res.ok) return here(ONBOARDING_ERRORS[res.code ?? ''] ?? 'invalidInvitation');
  return go('/dashboard');
}

// --- Invitar y dar de baja empleados (REQ-002, REQ-030) ---------------------------------------------------------------

export async function acceptStaffAction(locale: Locale, token: string, form: FormData): Promise<void> {
  const go = goer(locale);
  const here = (error: string): never => go(`/staff-invite/${token}`, { error });
  const user = await getCurrentUser();
  if (!user) return here('needAccount');
  if (!isEmailVerified(user)) return here('needVerify');
  const parsed = acceptStaffSchema.safeParse({ token, displayName: field(form, 'displayName') });
  if (!parsed.success) return here('invalid');
  const res = await serviceRpc().acceptStaffInvitation(parsed.data.token, user.id, parsed.data.displayName);
  if (!res.ok) return here(res.code === 'email_not_verified' ? 'needVerify' : 'invalid');
  return go('/dashboard');
}

export async function inviteStaffAction(locale: Locale, companyId: string, form: FormData): Promise<void> {
  const go = goer(locale);
  const back = (invite: string): never => go('/dashboard', { invite });
  const user = await getCurrentUser();
  if (!user) return go('/login');
  const parsed = inviteStaffSchema.safeParse({ email: field(form, 'email') });
  if (!parsed.success || !z.uuid().safeParse(companyId).success) return back('error');
  const supabase = await createSupabaseServerClient();
  const res = await userRpc(supabase).createStaffInvitation(companyId, parsed.data.email);
  if (!res.ok || !res.token) return back('error');
  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle();
  const companyName = z.object({ name: z.string() }).safeParse(company);
  try {
    await sendEmail(
      staffInvitationEmail(locale, {
        to: parsed.data.email,
        company: companyName.success ? companyName.data.name : '',
        link: `${getEnv().APP_URL}/${asLocale(locale)}/staff-invite/${res.token}`,
      }),
    );
  } catch {
    return back('error');
  }
  return back('sent');
}

export async function addSelfAsEmployeeAction(locale: Locale, companyId: string, form: FormData): Promise<void> {
  const go = goer(locale);
  const user = await getCurrentUser();
  if (!user) return go('/login');
  const parsed = selfEmployeeSchema.safeParse({ displayName: field(form, 'displayName') });
  if (!parsed.success || !z.uuid().safeParse(companyId).success) return go('/dashboard', { self: 'error' });
  // La cuenta sale de la sesión, no del formulario; RLS (employees_insert) exige que sea owner de esa empresa.
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from('employees').insert({ company_id: companyId, user_id: user.id, display_name: parsed.data.displayName });
  // 23505: ya tiene ficha (doble envío). No se duplica ni se cambia: la pantalla ya muestra la que existe.
  if (error?.code === '23505') return go('/dashboard');
  if (error) return go('/dashboard', { self: 'error' });
  return go('/dashboard', { self: 'added' });
}

export async function deactivateEmployeeAction(locale: Locale, employeeId: string): Promise<void> {
  const go = goer(locale);
  const user = await getCurrentUser();
  if (!user) return go('/login');
  const parsed = deactivateEmployeeSchema.safeParse({ employeeId });
  if (!parsed.success) return go('/dashboard', { deactivate: 'error' });
  const supabase = await createSupabaseServerClient();
  const res = await userRpc(supabase).deactivateEmployee(parsed.data.employeeId);
  if (res.ok) return go('/dashboard', { deactivated: String(res.future_bookings ?? 0) });
  return go('/dashboard', { deactivate: res.code === 'last_owner' ? 'lastOwner' : 'error' });
}
