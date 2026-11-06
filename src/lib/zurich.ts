// Fechas y horas de Europe/Zurich (la única zona de la versión 1) sin librería externa. Solo usa Intl para saber el desfase
// de la zona en un instante. Las fechas locales se representan como «AAAA-MM-DD» y las horas como «HH:MM».
// Reglas de los cambios de hora: una hora que no existe (marzo) se rechaza y una hora repetida (octubre) se interpreta como su
// primera aparición, igual que el servidor ofrece los huecos (REQ-009).

const TZ = 'Europe/Zurich';
const DAY_MS = 86_400_000;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Desfase de Zúrich respecto a UTC, en milisegundos, en un instante dado. */
function offsetAt(utcMs: number): number {
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const local = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0);
  return local - utcMs;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toUtcMidnight(value: string): number {
  if (!isValidDateString(value)) throw new Error('Fecha inválida');
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

function format(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Suma días de calendario a una fecha local. */
export function addDays(value: string, days: number): string {
  return format(toUtcMidnight(value) + days * DAY_MS);
}

/** Lunes de la semana que contiene la fecha. */
export function mondayOf(value: string): string {
  const weekday = new Date(toUtcMidnight(value)).getUTCDay(); // 0 = domingo
  return addDays(value, -((weekday + 6) % 7));
}

/** Los siete días (lunes a domingo) de la semana que contiene la fecha. */
export function weekDays(value: string): string[] {
  const monday = mondayOf(value);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** ISO 8601: 1 = lunes … 7 = domingo (como weekly_schedules.weekday). */
export function isoWeekday(value: string): number {
  const weekday = new Date(toUtcMidnight(value)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Fecha y hora local → instante UTC. null si la hora no existe (marzo) o el formato no es válido. 24:00 es el inicio del día siguiente. */
export function localToUtc(date: string, time: string): Date | null {
  if (!isValidDateString(date)) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) return null;

  const local = toUtcMidnight(date) + (hours * 60 + minutes) * 60_000;
  // Los dos desfases posibles son los de un día antes y un día después (los cambios de hora no están a menos de un día).
  const candidates = new Set<number>();
  for (const probe of [local - DAY_MS, local + DAY_MS]) {
    const offset = offsetAt(probe);
    const instant = local - offset;
    if (offsetAt(instant) === offset) candidates.add(instant);
  }
  if (candidates.size === 0) return null;
  return new Date(Math.min(...candidates));
}

/** Rango UTC [inicio, fin) de un día local. Dura 23 h en el cambio de marzo y 25 h en el de octubre. */
export function dayRangeUtc(value: string): { start: Date; end: Date } {
  const start = localToUtc(value, '00:00');
  const end = localToUtc(addDays(value, 1), '00:00');
  if (!start || !end) throw new Error('Fecha inválida');
  return { start, end };
}

/** «HH:MM» → minutos desde la medianoche, o null. 24:00 = 1440. */
export function parseTime(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) return null;
  return hours * 60 + minutes;
}

export function formatMinutes(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

/** Fecha local de hoy en Zúrich. */
export function todayLocal(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return parts;
}

/** Fecha local de un instante. */
export function localDateOf(instant: Date): string {
  return todayLocal(instant);
}
