import { isIP } from 'node:net';

/**
 * Dirección del cliente para el límite por IP de REQ-028. Se toma la ÚLTIMA entrada de x-forwarded-for: la que añade el proxy
 * de confianza del despliegue, no las que manda el cliente. Sin proxy, o con una cabecera que no es una IP válida, todas las
 * peticiones caen en el grupo común «unknown» (nunca se usa un texto arbitrario como clave: se podría rotar para esquivar
 * el límite). En producción la aplicación debe ir detrás de un proxy que fije esta cabecera (ADR-0006).
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  const candidate = forwarded !== null && forwarded.trim() !== '' ? forwarded.split(',').at(-1)?.trim() : headers.get('x-real-ip')?.trim();
  return candidate && candidate.length <= 45 && isIP(candidate) !== 0 ? candidate : 'unknown';
}
