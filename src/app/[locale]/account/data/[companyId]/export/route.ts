import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { goer } from '@/lib/go';
import { isLocale } from '@/lib/locales';
import { downloadResponse } from '@/lib/privacy-download';
import { userRpc } from '@/lib/rpc';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Exportación de los datos propios en una empresa (REQ-029). Sin sesión redirige al inicio de sesión; una cuenta sin fichas
// (o con el email sin verificar) recibe «no encontrado».
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ locale: string; companyId: string }> }): Promise<Response> {
  const { locale, companyId } = await context.params;
  const uuid = z.uuid().safeParse(companyId);
  if (!isLocale(locale) || !uuid.success) return new Response(null, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return goer(locale)('/login', { next: `/${locale}/account/data` });
  const result = await userRpc(await createSupabaseServerClient()).exportMyData(uuid.data);
  return downloadResponse(result);
}
