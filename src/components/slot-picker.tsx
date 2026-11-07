import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { buildMonth, monthOf, shiftMonth } from '@/lib/calendar-grid';
import type { Locale } from '@/lib/locales';
import type { PickerState } from '@/lib/picker';

// Selector de empleado, día (calendario mensual de días libres, REQ-034) y hueco. Todo son enlaces: se genera en el servidor,
// no necesita JavaScript en el navegador y se maneja con el teclado. Los días sin huecos, pasados o fuera del horizonte no son
// enlaces: son texto con un nombre accesible que dice que no están disponibles.

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Zurich' });
export const clock = (iso: string): string => timeFormat.format(new Date(iso));

const intlLocale = (locale: Locale): string => (locale === 'de' ? 'de-CH' : locale);
export const longDate = (day: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

export interface SlotPickerProps {
  locale: Locale;
  /** Ruta sin idioma, p. ej. «/salon/book». */
  basePath: string;
  /** Parámetros que no cambian en el flujo (por ejemplo el servicio). */
  fixed: Record<string, string>;
  state: PickerState;
  staff: { id: string; name: string }[];
  allowAny: boolean;
  today: string;
  lastBookable: string;
  availableDays: ReadonlySet<string>;
  slots: string[];
  slot: string | undefined;
  /** Lo que se muestra cuando ya hay un hueco elegido (el formulario de datos o de confirmación). */
  children?: ReactNode;
}

export async function SlotPicker(props: SlotPickerProps) {
  const { locale, basePath, fixed, state, staff, allowAny, today, lastBookable, availableDays, slots, slot, children } = props;
  const t = await getTranslations({ locale, namespace: 'book' });
  const href = (patch: Record<string, string | undefined>) => {
    const query: Record<string, string> = { ...fixed, employee: state.employee, month: state.month };
    if (state.day) query.day = state.day;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete query[key];
      else query[key] = value;
    }
    return { pathname: basePath, query };
  };

  const weeks = buildMonth(state.month, availableDays, today, lastBookable);
  const hasDays = [...availableDays].some((day) => monthOf(day) === state.month);
  const monthLabel = new Intl.DateTimeFormat(intlLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${state.month}-01T12:00:00Z`));
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const date = new Date(Date.UTC(2024, 0, 1 + i, 12));
    return {
      short: new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', timeZone: 'UTC' }).format(date),
      long: new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long', timeZone: 'UTC' }).format(date),
    };
  });
  const prev = shiftMonth(state.month, -1);
  const next = shiftMonth(state.month, 1);

  return (
    <>
      {staff.length > 1 || allowAny ? (
        <nav aria-label={t('staff')} className="subnav">
          {allowAny ? (
            <Link href={href({ employee: 'any', day: undefined })} aria-current={state.employee === 'any' ? 'true' : undefined}>
              {t('anyStaff')}
            </Link>
          ) : null}
          {staff.map((member) => (
            <Link key={member.id} href={href({ employee: member.id, day: undefined })} aria-current={state.employee === member.id ? 'true' : undefined}>
              {member.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <nav aria-label={monthLabel} className="subnav month-nav">
        {prev >= monthOf(today) ? <Link href={href({ month: prev, day: undefined })}>{t('prevMonth')}</Link> : null}
        <strong>{monthLabel}</strong>
        {next <= monthOf(lastBookable) ? <Link href={href({ month: next, day: undefined })}>{t('nextMonth')}</Link> : null}
      </nav>
      {hasDays ? null : <p role="status">{t('noDays')}</p>}
      <table className="calendar">
        <caption className="sr-only">{monthLabel}</caption>
        <thead>
          <tr>
            {weekdays.map((weekday) => (
              <th key={weekday.long} scope="col" abbr={weekday.long}>
                {weekday.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={`${state.month}-${index}`}>
              {week.map((cell, column) => (
                <td key={cell.date ?? `${index}-${column}`}>
                  {cell.date === null ? null : cell.state === 'available' ? (
                    <Link href={href({ day: cell.date })} aria-label={longDate(cell.date, locale)} aria-current={cell.date === state.day ? 'date' : undefined}>
                      {Number(cell.date.slice(8))}
                    </Link>
                  ) : (
                    <span className="day-off">
                      <span aria-hidden="true">{Number(cell.date.slice(8))}</span>
                      <span className="sr-only">
                        {longDate(cell.date, locale)}, {t('unavailableDay')}
                      </span>
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {state.day ? (
        <>
          <h2>{t('slotsFor', { date: longDate(state.day, locale) })}</h2>
          {slots.length === 0 ? (
            <p role="status">{t('noSlots')}</p>
          ) : (
            <ul className="plain slots">
              {slots.map((value) => (
                <li key={value}>
                  <Link href={href({ slot: value })} aria-current={value === slot ? 'true' : undefined}>
                    {clock(value)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {slot ? children : null}
    </>
  );
}
