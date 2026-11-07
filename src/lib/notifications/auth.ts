import { createHash, timingSafeEqual } from 'node:crypto';

/** Un secreto más corto que esto no se acepta: el despachador por HTTP queda desactivado en lugar de protegido con poco. */
export const MIN_SECRET_LENGTH = 32;

export type JobAuth = 'disabled' | 'unauthorized' | 'ok';

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/**
 * Autorización del despachador periódico: «Authorization: Bearer <secreto>» con JOBS_SECRET o, si el planificador es Vercel Cron,
 * CRON_SECRET. Sin ningún secreto válido (de al menos 32 caracteres) está desactivado. La comparación es de tiempo constante
 * (sobre el hash SHA-256, que además iguala las longitudes).
 */
export function authorizeJob(authorization: string | null, secrets: readonly (string | undefined)[]): JobAuth {
  const valid = secrets.filter((secret): secret is string => typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH);
  if (valid.length === 0) return 'disabled';
  const given = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
  const givenDigest = digest(given);
  // Se comparan todos (sin cortar al primero) para no depender de cuál coincide.
  const matches = valid.map((secret) => timingSafeEqual(givenDigest, digest(secret)));
  return matches.some(Boolean) ? 'ok' : 'unauthorized';
}
