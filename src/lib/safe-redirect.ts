// Solo rutas internas con idioma, sin consulta ni fragmento, para evitar redirecciones abiertas.
const SAFE_PATH = /^\/(de|en|es)(\/[A-Za-z0-9_-]+)*$/;

export function safeNextPath(next: string | null | undefined, fallback: string): string {
  if (typeof next !== 'string') return fallback;
  const candidate = next.trim();
  return SAFE_PATH.test(candidate) ? candidate : fallback;
}
