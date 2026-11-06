// Rangos tstzrange de PostgreSQL tal como los devuelve PostgREST, p. ej. ["2031-06-02 07:00:00+00","2031-06-02 10:00:00+00").

function toDate(text: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})(?::?(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}T${match[2]}${match[3]}:${match[4] ?? '00'}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseRange(value: unknown): { start: Date; end: Date } | null {
  if (typeof value !== 'string') return null;
  const match = /^[[(]"?([^",]+)"?,"?([^",)\]]+)"?[)\]]$/.exec(value.trim());
  if (!match) return null;
  const start = toDate(match[1] ?? '');
  const end = toDate(match[2] ?? '');
  return start && end ? { start, end } : null;
}

/** Literal semiabierto [inicio, fin) en UTC para filtros de PostgREST (por ejemplo .overlaps('period', …)). */
export function rangeLiteral(start: Date, end: Date): string {
  return `[${start.toISOString()},${end.toISOString()})`;
}
