import { addDays, isValidDateString, isoWeekday } from './zurich';

// Calendario mensual de días libres (REQ-034). La rejilla empieza en lunes. Un día solo se puede elegir si el servidor dijo
// que tiene huecos Y está dentro de [hoy, límite del horizonte]: la rejilla no se fía de la lista para los días fuera de rango.

export type DayState = 'available' | 'unavailable' | 'past' | 'beyond';
export interface Cell {
  /** Fecha local AAAA-MM-DD, o null en los huecos de antes del día 1 y después del último día. */
  date: string | null;
  state: DayState | null;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

function parseMonth(month: string): { year: number; month: number } {
  const match = MONTH.exec(month);
  if (!match) throw new Error('Mes inválido');
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function monthOf(date: string): string {
  if (!isValidDateString(date)) throw new Error('Fecha inválida');
  return date.slice(0, 7);
}

export function monthBounds(month: string): { first: string; last: string } {
  const { year, month: m } = parseMonth(month);
  const first = `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { first, last: `${first.slice(0, 8)}${String(lastDay).padStart(2, '0')}` };
}

export function shiftMonth(month: string, delta: number): string {
  const { year, month: m } = parseMonth(month);
  const index = year * 12 + (m - 1) + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Semanas (lunes a domingo) del mes. today y lastBookable son fechas locales: límites inclusivos de lo que se puede elegir. */
export function buildMonth(month: string, available: ReadonlySet<string>, today: string, lastBookable: string): Cell[][] {
  const { first, last } = monthBounds(month);
  const cells: Cell[] = [];
  for (let i = 1; i < isoWeekday(first); i += 1) cells.push({ date: null, state: null });
  for (let date = first; date <= last; date = addDays(date, 1)) {
    let state: DayState;
    if (date < today) state = 'past';
    else if (date > lastBookable) state = 'beyond';
    else state = available.has(date) ? 'available' : 'unavailable';
    cells.push({ date, state });
  }
  while (cells.length % 7 !== 0) cells.push({ date: null, state: null });
  const weeks: Cell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
