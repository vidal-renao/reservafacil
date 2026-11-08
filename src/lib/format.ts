import type { Locale } from './locales';

// Fechas y horas que ve el usuario (REQ-022): «06.11.2026» y «13:00» (24 h), igual en alemán, inglés y español, en la zona de
// las peluquerías (v1: Europe/Zurich). Sin dependencias de next-intl: lo usan las pantallas, los emails y los SMS.

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Zurich',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function pieces(iso: string): { day: string; month: string; year: string; hour: string; minute: string } | null {
  const date = new Date(iso);
  if (iso === '' || Number.isNaN(date.getTime())) return null;
  const map: Record<string, string> = {};
  for (const part of parts.formatToParts(date)) if (part.type !== 'literal') map[part.type] = part.value;
  const { day, month, year, hour, minute } = map;
  if (!day || !month || !year || !hour || !minute) return null;
  // Algunas versiones de ICU dan «24» a la medianoche con h23 forzado: se normaliza.
  return { day, month, year, hour: hour === '24' ? '00' : hour, minute };
}

/** «06.11.2026 13:00». El idioma no cambia el formato (es el que pide la especificación); se conserva el parámetro por simetría. */
export function formatDateTime(iso: string, locale?: Locale): string {
  void locale;
  const p = pieces(iso);
  return p ? `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}` : '';
}

/** «06.11.2026». */
export function formatDate(iso: string): string {
  const p = pieces(iso);
  return p ? `${p.day}.${p.month}.${p.year}` : '';
}

/** «Freitag, 06.11.2026» a partir de una fecha local AAAA-MM-DD: el día de la semana en el idioma y la fecha numérica. */
export function longDate(day: string, locale: Locale): string {
  const noon = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(noon.getTime())) return '';
  const weekday = new Intl.DateTimeFormat(locale === 'de' ? 'de-CH' : locale, { weekday: 'long', timeZone: 'UTC' }).format(noon);
  return `${weekday}, ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
}
