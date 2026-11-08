'use server';

import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { goer } from '@/lib/go';
import type { Locale } from '@/lib/locales';
import { requireMembership } from '@/lib/membership';
import { userRpc } from '@/lib/rpc';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Derechos sobre los datos (REQ-029). Las dos acciones llaman a funciones de base de datos que vuelven a comprobar quién es
// quién: la empresa del owner es la de su sesión, y el cliente solo actúa sobre sus propias fichas.

function failure(code: string | null | undefined): 'future' | 'pending' | 'notFound' {
  if (code === 'has_future_bookings') return 'future';
  if (code === 'notifications_pending') return 'pending';
  return 'notFound';
}

export async function anonymizeCustomerAction(locale: Locale, customerId: string): Promise<void> {
  const go = goer(locale);
  const m = await requireMembership(locale, '/dashboard/customers');
  const id = z.uuid().safeParse(customerId);
  if (!m?.isOwner || !id.success) return go('/dashboard/customers', { error: 'notFound' });
  const result = await userRpc(m.supabase).anonymizeCustomer(m.companyId, id.data);
  if (result.ok) return go('/dashboard/customers', { anonymized: '1' });
  return go(`/dashboard/customers/${id.data}`, { error: failure(result.code) });
}

export async function anonymizeMyDataAction(locale: Locale, companyId: string): Promise<void> {
  const go = goer(locale);
  const user = await getCurrentUser();
  if (!user) return go('/login', { next: `/${locale}/account/data` });
  const id = z.uuid().safeParse(companyId);
  if (!id.success) return go('/account/data', { error: 'notFound' });
  const result = await userRpc(await createSupabaseServerClient()).anonymizeMyData(id.data);
  if (result.ok) return go('/account/data', { done: '1' });
  return go('/account/data', { error: failure(result.code) });
}
