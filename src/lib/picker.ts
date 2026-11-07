import { monthOf } from './calendar-grid';
import { monthParamSchema } from './public-schemas';
import { isValidDateString } from './zurich';
import { z } from 'zod';

// Estado del selector de huecos (empleado, mes, día) a partir de la dirección. Todo lo que llega de la dirección se valida y
// se acota: un valor inválido o fuera de rango cae en uno por defecto, nunca en un error.

export interface PickerInput {
  employee?: string | undefined;
  month?: string | undefined;
  day?: string | undefined;
}

export interface PickerOptions {
  today: string;
  lastBookable: string;
  /** Al reservar se puede elegir «cualquiera»; al modificar, no. */
  allowAny: boolean;
  defaultEmployee: string | null;
  staffIds: string[];
}

export interface PickerState {
  employee: string;
  month: string;
  day: string | undefined;
}

export function resolvePicker(input: PickerInput, options: PickerOptions): PickerState {
  const requestedEmployee = z.uuid().safeParse(input.employee);
  let employee: string;
  if (requestedEmployee.success && options.staffIds.includes(requestedEmployee.data)) employee = requestedEmployee.data;
  else if (options.allowAny) employee = 'any';
  else employee = options.defaultEmployee && options.staffIds.includes(options.defaultEmployee) ? options.defaultEmployee : (options.staffIds[0] ?? '');

  const first = monthOf(options.today);
  const last = monthOf(options.lastBookable);
  const requestedDay = input.day !== undefined && isValidDateString(input.day) ? input.day : undefined;
  const requestedMonth = monthParamSchema.safeParse(input.month);
  let month = requestedMonth.success ? requestedMonth.data : requestedDay ? monthOf(requestedDay) : first;
  if (month < first) month = first;
  if (month > last) month = last;

  const day = requestedDay && monthOf(requestedDay) === month && requestedDay >= options.today && requestedDay <= options.lastBookable ? requestedDay : undefined;
  return { employee, month, day };
}
