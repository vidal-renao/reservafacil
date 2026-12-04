import { formatMinutes, parseTime } from './zurich';

// Valores con los que se rellena el formulario «Arbeitszeiten» tras guardar. Llegan por la dirección, así que solo sirven para
// mostrar: la acción vuelve a validar todo lo que se envía y nunca escribe a partir de estos parámetros.

export type SchedulePrefill = { weekdays: number[]; start: string; end: string };

export const SCHEDULE_DEFAULTS: SchedulePrefill = { weekdays: [1], start: '09:00', end: '18:00' };

type Param = string | string[] | undefined;

const one = (value: Param): string | undefined => (Array.isArray(value) ? value[0] : value);

export function schedulePrefill(query: { days?: Param; start?: Param; end?: Param }): SchedulePrefill {
  const days = one(query.days);
  const weekdays =
    days !== undefined && /^[1-7](,[1-7]){0,6}$/.test(days)
      ? [...new Set(days.split(',').map(Number))].sort((a, b) => a - b)
      : SCHEDULE_DEFAULTS.weekdays;

  const start = one(query.start) ?? '';
  const end = one(query.end) ?? '';
  const startMin = parseTime(start);
  const endMin = parseTime(end);
  const timesOk = startMin !== null && endMin !== null && startMin < endMin;

  return {
    weekdays,
    start: timesOk ? start : SCHEDULE_DEFAULTS.start,
    end: timesOk ? end : SCHEDULE_DEFAULTS.end,
  };
}

/** Parámetros de vuelta para la dirección, construidos solo con datos que ya validó `scheduleSchema`. */
export function schedulePrefillParams(data: { weekdays: number[]; startMin: number; endMin: number }): Record<string, string> {
  return { days: data.weekdays.join(','), start: formatMinutes(data.startMin), end: formatMinutes(data.endMin) };
}
