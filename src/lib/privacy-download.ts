import 'server-only';

/** Respuesta de descarga del archivo JSON de una exportación de datos (REQ-029), o el error que corresponda. Nunca se cachea. */
export function downloadResponse(result: Record<string, unknown> & { ok: boolean; code?: string | null | undefined }): Response {
  if (!result.ok) {
    const status = result.code === 'forbidden' ? 403 : 404;
    return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(result, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="reservafacil-datos-${day}.json"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
