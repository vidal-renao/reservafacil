import { z } from 'zod';
import { isLocale } from '@/lib/locales';
import { requireMembership } from '@/lib/membership';
import { downloadResponse } from '@/lib/privacy-download';
import { userRpc } from '@/lib/rpc';

// Exportación de los datos de una persona (REQ-029), solo el owner de su empresa. Sin sesión redirige al inicio de sesión.
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ locale: string; id: string }> }): Promise<Response> {
  const { locale, id } = await context.params;
  const uuid = z.uuid().safeParse(id);
  if (!isLocale(locale) || !uuid.success) return new Response(null, { status: 404 });
  const m = await requireMembership(locale, `/dashboard/customers/${uuid.data}/export`);
  if (!m) return new Response(null, { status: 404 });
  if (!m.isOwner) return new Response(null, { status: 403 });
  const result = await userRpc(m.supabase).exportCustomerData(m.companyId, uuid.data);
  return downloadResponse(result);
}
