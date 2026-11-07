import { NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { authorizeJob } from '@/lib/notifications/auth';
import { dispatchPending } from '@/lib/notifications/dispatch';

// Despachador periódico de avisos. Lo llama un planificador externo (por ejemplo Vercel Cron) con
// «Authorization: Bearer <secreto>» (JOBS_SECRET o CRON_SECRET). Sin un secreto válido configurado queda desactivado (404). No
// devuelve datos de avisos, solo contadores. Un fallo interno responde 503 sin detalles: el planificador volverá a llamar.
export const dynamic = 'force-dynamic';

async function handle(request: Request): Promise<Response> {
  const env = getEnv();
  const auth = authorizeJob(request.headers.get('authorization'), [env.JOBS_SECRET, env.CRON_SECRET]);
  if (auth === 'disabled') return new NextResponse(null, { status: 404 });
  if (auth === 'unauthorized') return new NextResponse(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  try {
    return NextResponse.json(await dispatchPending(50), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return new NextResponse(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

export const GET = handle;
export const POST = handle;
