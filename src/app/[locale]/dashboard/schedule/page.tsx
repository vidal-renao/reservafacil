import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import {
  addAbsenceAction,
  addScheduleAction,
  deleteAbsenceAction,
  deleteScheduleAction,
} from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { formatMinutes } from '@/lib/zurich';
import { first, formatDateTime, pageLocale, type SearchParams } from '@/lib/page';
import { requireMembership } from '@/lib/membership';
import { parseRange } from '@/lib/ranges';

const employeeRow = z.object({ id: z.uuid(), display_name: z.string() });
const scheduleRow = z.object({ id: z.uuid(), weekday: z.number().int(), start_min: z.number().int(), end_min: z.number().int() });
const absenceRow = z.object({ id: z.uuid(), period: z.string() });

export default async function SchedulePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/schedule');

  if (!m) {
    return (
      <p role="status" className="notice error">
        {d('noCompany')}
      </p>
    );
  }

  // El owner elige a cualquier empleado activo; un empleado solo ve el suyo (RLS lo exige además).
  const { data: rawEmployees } = await m.supabase
    .from('employees')
    .select('id, display_name')
    .eq('company_id', m.companyId)
    .eq('active', true)
    .order('sort_order')
    .order('display_name');
  const all = z.array(employeeRow).catch([]).parse(rawEmployees);
  const employees = m.isOwner ? all : all.filter((employee) => employee.id === m.myEmployeeId);
  const requested = z.uuid().safeParse(first(query.employee));
  const selected = employees.find((employee) => requested.success && employee.id === requested.data) ?? employees[0];

  const weekdayName = (weekday: number): string =>
    new Intl.DateTimeFormat(locale === 'de' ? 'de-CH' : locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, weekday)));

  if (!selected) {
    return (
      <>
        <h1>{t('schedule.title')}</h1>
        <p role="status" className="notice error">
          {t('schedule.noEmployee')}
        </p>
      </>
    );
  }

  const [scheduleResult, absenceResult] = await Promise.all([
    m.supabase.from('weekly_schedules').select('id, weekday, start_min, end_min').eq('employee_id', selected.id).order('weekday').order('start_min'),
    m.supabase.from('absences').select('id, period').eq('employee_id', selected.id).order('created_at', { ascending: false }).limit(200),
  ]);
  const slots = z.array(scheduleRow).catch([]).parse(scheduleResult.data);
  const now = Date.now();
  const absences = z
    .array(absenceRow)
    .catch([])
    .parse(absenceResult.data)
    .flatMap((row) => {
      const range = parseRange(row.period);
      return range && range.end.getTime() > now ? [{ id: row.id, range }] : [];
    })
    .sort((a, b) => a.range.start.getTime() - b.range.start.getTime());

  const error = first(query.error);
  const affected = Number(first(query.affected));

  return (
    <>
      <h1>{t('schedule.title')}</h1>
      {error === 'overlap' ? (
        <p role="alert" className="notice error">
          {t('schedule.overlap')}
        </p>
      ) : null}
      {error === 'check' ? (
        <p role="alert" className="notice error">
          {t('schedule.checkFailed')}
        </p>
      ) : null}
      {Number.isInteger(affected) && affected > 0 ? (
        <p role="alert" className="notice error">
          {t('schedule.affected', { count: affected })}
        </p>
      ) : null}
      <Flash locale={locale} saved={first(query.saved)} error={error === 'overlap' || error === 'check' ? undefined : error} />

      {m.isOwner ? (
        <form method="get" action={`/${locale}/dashboard/schedule`}>
          <label>
            {t('schedule.employee')}
            <select name="employee" defaultValue={selected.id}>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.display_name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="secondary">
            {t('schedule.show')}
          </button>
        </form>
      ) : (
        <p>{selected.display_name}</p>
      )}

      <h2>{t('schedule.weekly')}</h2>
      {slots.length === 0 ? <p>{t('schedule.noneWeekly')}</p> : null}
      <ul className="plain" aria-label={t('schedule.weekly')}>
        {slots.map((slot) => {
          const label = `${weekdayName(slot.weekday)} ${formatMinutes(slot.start_min)}–${formatMinutes(slot.end_min)}`;
          return (
            <li key={slot.id}>
              <span>{label}</span>
              <form action={deleteScheduleAction.bind(null, locale)}>
                <input type="hidden" name="id" value={slot.id} />
                <input type="hidden" name="employeeId" value={selected.id} />
                <button type="submit" className="secondary">
                  {t('schedule.remove')} <span className="sr-only">{label}</span>
                </button>
              </form>
            </li>
          );
        })}
      </ul>

      <form action={addScheduleAction.bind(null, locale)}>
        <input type="hidden" name="employeeId" value={selected.id} />
        <fieldset>
          <legend>{t('schedule.weekdays')}</legend>
          {[1, 2, 3, 4, 5, 6, 7].map((weekday) => (
            <label key={weekday} className="check">
              <input type="checkbox" name="weekday" value={weekday} defaultChecked={weekday === 1} />
              {weekdayName(weekday)}
            </label>
          ))}
        </fieldset>
        <label>
          {t('schedule.from')}
          <input name="start" type="time" step={300} defaultValue="09:00" required />
        </label>
        <label>
          {t('schedule.to')}
          <input name="end" type="time" step={300} defaultValue="12:00" required />
        </label>
        <button type="submit">{t('schedule.add')}</button>
      </form>

      <h2>{t('schedule.absences')}</h2>
      {absences.length === 0 ? <p>{t('schedule.noneAbsences')}</p> : null}
      <ul className="plain" aria-label={t('schedule.absences')}>
        {absences.map(({ id, range }) => {
          const label = `${formatDateTime(range.start.toISOString(), locale)} – ${formatDateTime(range.end.toISOString(), locale)}`;
          return (
            <li key={id}>
              <span>{label}</span>
              <form action={deleteAbsenceAction.bind(null, locale)}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="employeeId" value={selected.id} />
                <button type="submit" className="secondary">
                  {t('schedule.remove')} <span className="sr-only">{label}</span>
                </button>
              </form>
            </li>
          );
        })}
      </ul>

      <form action={addAbsenceAction.bind(null, locale)}>
        <input type="hidden" name="employeeId" value={selected.id} />
        <label>
          {t('schedule.fromDate')}
          <input name="fromDate" type="date" required />
        </label>
        <label>
          {t('schedule.fromTime')}
          <input name="fromTime" type="time" step={300} />
        </label>
        <label>
          {t('schedule.toDate')}
          <input name="toDate" type="date" required />
        </label>
        <label>
          {t('schedule.toTime')}
          <input name="toTime" type="time" step={300} />
        </label>
        <span className="hint">{t('schedule.absenceHint')}</span>
        <button type="submit">{t('schedule.addAbsence')}</button>
      </form>
    </>
  );
}
