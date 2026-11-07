import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { dispatchPending } from '@/lib/notifications/dispatch';

// Despachador periódico de avisos. Lo llama un planificador externo (por ejemplo Vercel Cron) con
// «Authorization: Bearer <JOBS_SECRET>». Sin JOBS_SECRET configurado queda desactivado (404). La comparación del secreto es de
// tiempo constante. No devuelve datos de avisos, solo contadores.
export const dynamic = 'force-dynamic';

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

async function handle(request: Request): Promise<Response> {
  const secret = getEnv().JOBS_SECRET;
  if (!secret) return new NextResponse(null, { status: 404 });
  const header = request.headers.get('authorization') ?? '';
  const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (!timingSafeEqual(digest(given), digest(secret))) return new NextResponse(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const result = await dispatchPending(50);
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
