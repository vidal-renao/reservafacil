import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { generateTemporaryPasswordAction } from './actions';
import { z } from 'zod';
import { addSelfAsEmployeeAction, deactivateEmployeeAction, inviteStaffAction } from '@/app/[locale]/actions';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/auth';
import { first, formatDateTime, pageLocale, type SearchParams } from '@/lib/page';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const membershipRow = z.object({
  company_id: z.uuid(),
  role: z.enum(['owner', 'employee']),
  companies: z.object({ name: z.string(), slug: z.string() }).nullable(),
});
const employeeRow = z.object({ id: z.uuid(), display_name: z.string(), active: z.boolean(), user_id: z.uuid().nullable() });
const invitationRow = z.object({ id: z.uuid(), email: z.string(), expires_at: z.string() });

export default async function DashboardPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const temporaryPassword = (await cookies()).get('reservafacil-temporary-password')?.value;
  const t = await getTranslations({ locale, namespace: 'dashboard' });
  const c = await getTranslations({ locale, namespace: 'panel.calendar' });
  const user = await getCurrentUser();
  if (!user) return redirect({ href: { pathname: '/login', query: { next: `/${locale}/dashboard` } }, locale });

  // Todo se lee con la sesión del usuario: lo que no pueda ver según RLS, no aparece.
  const supabase = await createSupabaseServerClient();
  const { data: rawMemberships } = await supabase
    .from('memberships')
    .select('company_id, role, companies(name, slug)')
    .eq('user_id', user.id)
    .eq('active', true)
    .order('created_at');
  const memberships = z.array(membershipRow).safeParse(rawMemberships);
  const membership = memberships.success ? memberships.data[0] : undefined;

  if (!membership) {
    return (
      <>
        <h1>{t('title')}</h1>
        <p role="status" className="notice error">
          {t('noCompany')}
        </p>
      </>
    );
  }

  const isOwner = membership.role === 'owner';
  const { data: rawEmployees } = await supabase
    .from('employees')
    .select('id, display_name, active, user_id')
    .eq('company_id', membership.company_id)
    .order('sort_order')
    .order('display_name');
  const employees = z.array(employeeRow).catch([]).parse(rawEmployees);

  let invitations: z.infer<typeof invitationRow>[] = [];
  if (isOwner) {
    const { data: rawInvitations } = await supabase
      .from('staff_invitations')
      .select('id, email, expires_at')
      .eq('company_id', membership.company_id)
      .is('accepted_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    invitations = z.array(invitationRow).catch([]).parse(rawInvitations);
  }

  const invite = first(query.invite);
  const deactivated = first(query.deactivated);
  const deactivate = first(query.deactivate);
  const self = first(query.self);
  const canAddSelf = isOwner && !employees.some((employee) => employee.user_id === user.id);

  return (
    <>
      <h1>{t('title')}</h1>
      <section aria-labelledby="temporary-password">
        <h2 id="temporary-password">{t('recoveryTitle')}</h2>
        <p>{t('recoveryHint')}</p>
        {query.recovery === 'generated' && temporaryPassword ? <p role="status" className="notice ok">{t('recoveryGenerated', { email: String(query.email), password: temporaryPassword })}</p> : null}
        {query.recovery === 'notfound' ? <p role="alert" className="notice error">{t('recoveryNotFound')}</p> : null}
        {query.recovery === 'error' ? <p role="alert" className="notice error">{t('recoveryError')}</p> : null}
        <form action={generateTemporaryPasswordAction.bind(null, locale)}>
          <label>{t('recoveryEmail')}<input type="email" name="email" autoComplete="off" required /></label>
          <button type="submit">{t('recoverySubmit')}</button>
        </form>
      </section>
      <dl>
        <dt>{t('company')}</dt>
        <dd>{membership.companies?.name}</dd>
        <dt>{t('role')}</dt>
        <dd>{isOwner ? t('roleOwner') : t('roleEmployee')}</dd>
      </dl>

      {deactivated !== undefined ? (
        <p role="status" className="notice ok">
          {t('deactivated', { count: Number(deactivated) || 0 })}
        </p>
      ) : null}
      {deactivate === 'lastOwner' ? (
        <p role="alert" className="notice error">
          {t('lastOwner')}
        </p>
      ) : null}
      {deactivate === 'error' ? (
        <p role="alert" className="notice error">
          {t('inviteError')}
        </p>
      ) : null}

      {self === 'added' ? (
        <p role="status" className="notice ok">
          {t('selfAdded')}
        </p>
      ) : null}
      {self === 'error' ? (
        <p role="alert" className="notice error">
          {t('selfError')}
        </p>
      ) : null}

      <h2>{t('team')}</h2>
      <ul className="plain">
        {employees.map((employee) => (
          <li key={employee.id}>
            <span>
              {employee.display_name} · {employee.active ? t('active') : t('inactive')}
            </span>
            {isOwner && !employee.active ? (
              <Link href={{ pathname: '/dashboard/calendar', query: { view: 'upcoming', employee: employee.id } }}>{c('viewBookings')}</Link>
            ) : null}
            {isOwner && employee.active ? (
              <form action={deactivateEmployeeAction.bind(null, locale, employee.id)}>
                <button type="submit" className="secondary">
                  {t('deactivate')} <span className="sr-only">{employee.display_name}</span>
                </button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>

      {canAddSelf ? (
        <form action={addSelfAsEmployeeAction.bind(null, locale, membership.company_id)}>
          <label>
            {t('selfName')}
            <input name="displayName" required maxLength={80} autoComplete="name" />
          </label>
          <span className="hint">{t('selfHint')}</span>
          <button type="submit">{t('selfSubmit')}</button>
        </form>
      ) : null}

      {isOwner ? (
        <>
          <h2>{t('invite')}</h2>
          {invite === 'sent' ? (
            <p role="status" className="notice ok">
              {t('inviteSent')}
            </p>
          ) : null}
          {invite === 'error' ? (
            <p role="alert" className="notice error">
              {t('inviteError')}
            </p>
          ) : null}
          <form action={inviteStaffAction.bind(null, locale, membership.company_id)}>
            <label>
              {t('inviteEmail')}
              <input type="email" name="email" autoComplete="off" required />
            </label>
            <button type="submit">{t('inviteSubmit')}</button>
          </form>

          <h2>{t('pendingInvitations')}</h2>
          {invitations.length === 0 ? (
            <p>{t('noPending')}</p>
          ) : (
            <ul className="plain">
              {invitations.map((invitation) => (
                <li key={invitation.id}>
                  <span>{invitation.email}</span>
                  <span className="hint">{t('expires', { date: formatDateTime(invitation.expires_at, locale) })}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </>
  );
}
