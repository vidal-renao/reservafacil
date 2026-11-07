import { isIP } from 'node:net';

/** Número de proxies de confianza delante de la aplicación (TRUSTED_PROXY_HOPS, por defecto 1). Ver ADR-0006. */
export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.TRUSTED_PROXY_HOPS ?? '1');
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 1;
}

/**
 * Dirección del cliente para el límite por IP de REQ-028. Se cuenta desde el FINAL de x-forwarded-for tantas entradas como
 * proxies de confianza haya (por defecto uno): esa entrada la añade el proxy del despliegue, no el cliente. Si la cabecera
 * trae menos entradas que proxies, o no es una IP válida (una IPv6 con zona «%» tampoco: no es una dirección real y se podría
 * rotar), todas las peticiones caen en el grupo común «unknown»: nunca se usa un texto arbitrario como clave. Sin proxy de
 * confianza esa cabecera la fija el cliente y el límite por IP no protege (ADR-0006).
 */
export function clientIp(headers: Headers, hops: number = trustedProxyHops()): string {
  const forwarded = headers.get('x-forwarded-for');
  let candidate: string | undefined;
  if (forwarded !== null && forwarded.trim() !== '') {
    const entries = forwarded.split(',').map((entry) => entry.trim());
    candidate = entries.length >= hops ? entries.at(-hops) : undefined;
  } else {
    candidate = headers.get('x-real-ip')?.trim();
  }
  return candidate && candidate.length <= 45 && !candidate.includes('%') && isIP(candidate) !== 0 ? candidate : 'unknown';
}
