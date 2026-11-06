import 'server-only';
import { z } from 'zod';
import { getCurrentUser } from './auth';
import { goer } from './go';
import type { Locale } from './locales';
import { createSupabaseServerClient, type SupabaseServerClient } from './supabase/server';

const membershipRow = z.object({
  company_id: z.uuid(),
  role: z.enum(['owner', 'employee']),
  companies: z.object({ name: z.string(), slug: z.string() }).nullable(),
});

export interface Membership {
  userId: string;
  email: string | null;
  supabase: SupabaseServerClient;
  companyId: string;
  companyName: string;
  slug: string;
  role: 'owner' | 'employee';
  isOwner: boolean;
  /** Ficha de empleado del usuario en esta empresa (null si no tiene). */
  myEmployeeId: string | null;
}

/**
 * Usuario y empresa de quien hace la petición. Se llama en cada página Y en cada acción del panel: nada que venga del
 * formulario (empresa, empleado) se da por bueno. Sin sesión redirige al login; sin empresa devuelve null.
 */
export async function requireMembership(locale: Locale, returnTo: string): Promise<Membership | null> {
  const user = await getCurrentUser();
  if (!user) return goer(locale)('/login', { next: `/${locale}${returnTo}` });

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('memberships')
    .select('company_id, role, companies(name, slug)')
    .eq('user_id', user.id)
    .eq('active', true)
    .order('created_at')
    .limit(1);
  const parsed = z.array(membershipRow).safeParse(data);
  const membership = parsed.success ? parsed.data[0] : undefined;
  if (!membership) return null;

  const { data: employee } = await supabase
    .from('employees')
    .select('id')
    .eq('company_id', membership.company_id)
    .eq('user_id', user.id)
    .eq('active', true)
    .maybeSingle();
  const employeeId = z.object({ id: z.uuid() }).safeParse(employee);

  return {
    userId: user.id,
    email: user.email ?? null,
    supabase,
    companyId: membership.company_id,
    companyName: membership.companies?.name ?? '',
    slug: membership.companies?.slug ?? '',
    role: membership.role,
    isOwner: membership.role === 'owner',
    myEmployeeId: employeeId.success ? employeeId.data.id : null,
  };
}
