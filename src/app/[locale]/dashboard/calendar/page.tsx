import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { cancelBookingAction, reassignBookingAction } from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { longDate } from '@/lib/format';
import { SubmitButton } from '@/components/submit-button';
import { Link } from '@/i18n/navigation';
import { requireMembership } from '@/lib/membership';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { parseRange, rangeLiteral } from '@/lib/ranges';
import { addDays, dayRangeUtc, isValidDateString, localDateOf, mondayOf, todayLocal } from '@/lib/zurich';

const bookingRow = z.object({
  id: z.uuid(),
  period: z.string(),
  employee_id: z.uuid(),
  service_id: z.uuid(),
  customer_id: z.uuid(),
});
const employeeRow = z.object({ id: z.uuid(), display_name: z.string(), active: z.boolean() });
const serviceRow = z.object({ id: z.uuid(), name: z.string() });
const customerRow = z.object({ id: z.uuid(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable(), sms_consent: z.boolean(), anonymized_at: z.string().nullable() });
const assignmentRow = z.object({ employee_id: z.uuid(), service_id: z.uuid() });

type View = 'day' | 'week' | 'upcoming';
const VIEWS: View[] = ['day', 'week', 'upcoming'];
const MAX_BOOKINGS = 500;

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Zurich' });
const clock = (date: Date): string => timeFormat.format(date);

const dayHeading = longDate;

export default async function CalendarPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/calendar');

  if (!m) {
    return (
      <p role="status" className="notice error">
        {d('noCompany')}
      </p>
    );
  }

  const requestedView = first(query.view);
  const view: View = VIEWS.find((v) => v === requestedView) ?? 'day';
  const requestedDate = first(query.date);
  const date = requestedDate && isValidDateString(requestedDate) ? requestedDate : todayLocal();

  // Empleados de la empresa (el owner también ve a los dados de baja: sus reservas futuras siguen ahí hasta reasignarlas).
  const [employeesResult, servicesResult] = await Promise.all([
    m.supabase.from('employees').select('id, display_name, active').eq('company_id', m.companyId).order('sort_order').order('display_name'),
    m.supabase.from('services').select('id, name').eq('company_id', m.companyId),
  ]);
  const employees = z.array(employeeRow).catch([]).parse(employeesResult.data);
  const services = new Map(z.array(serviceRow).catch([]).parse(servicesResult.data).map((s) => [s.id, s.name]));

  // El empleado solo ve las suyas: el filtro por empleado es explícito y no depende de RLS (que también deja ver como
  // cliente las reservas propias en el mismo salón). El owner puede filtrar por un empleado o ver a todos.
  let scope: string | null;
  if (m.isOwner) {
    const requested = z.uuid().safeParse(first(query.employee));
    scope = requested.success && employees.some((e) => e.id === requested.data) ? requested.data : null;
  } else {
    scope = m.myEmployeeId;
    if (!scope) {
      return (
        <>
          <h1>{t('calendar.title')}</h1>
          <p role="status" className="notice error">
            {t('calendar.noEmployee')}
          </p>
        </>
      );
    }
  }

  let from: Date;
  let to: Date;
  if (view === 'day') {
    ({ start: from, end: to } = dayRangeUtc(date));
  } else if (view === 'week') {
    const monday = mondayOf(date);
    from = dayRangeUtc(monday).start;
    to = dayRangeUtc(addDays(monday, 6)).end;
  } else {
    from = new Date();
    to = new Date(from.getTime() + 366 * 86_400_000);
  }

  let bookingsQuery = m.supabase
    .from('bookings')
    .select('id, period, employee_id, service_id, customer_id')
    .eq('company_id', m.companyId)
    .eq('status', 'confirmed')
    .overlaps('period', rangeLiteral(from, to))
    .order('period')
    .limit(MAX_BOOKINGS + 1);
  if (scope) bookingsQuery = bookingsQuery.eq('employee_id', scope);
  const { data: rawBookings, error: bookingsError } = await bookingsQuery;
  const parsedBookings = z
    .array(bookingRow)
    .catch([])
    .parse(rawBookings)
    .flatMap((row) => {
      const range = parseRange(row.period);
      return range ? [{ ...row, range }] : [];
    })
    .sort((a, b) => a.range.start.getTime() - b.range.start.getTime());
  // Se pide una fila de más para saber si hay recorte: se ordena en el servidor, así que lo que se muestra son las primeras.
  const truncated = parsedBookings.length > MAX_BOOKINGS;
  const bookings = truncated ? parsedBookings.slice(0, MAX_BOOKINGS) : parsedBookings;

  const customerIds = [...new Set(bookings.map((b) => b.customer_id))];
  const customers = new Map<string, z.infer<typeof customerRow>>();
  let customersFailed = false;
  // En trozos: la lista de identificadores va en la dirección de la petición y una lista larga la superaría.
  for (let i = 0; i < customerIds.length; i += 100) {
    const { data, error } = await m.supabase.from('customers').select('id, name, email, phone, sms_consent, anonymized_at').in('id', customerIds.slice(i, i + 100));
    if (error) customersFailed = true;
    for (const customer of z.array(customerRow).catch([]).parse(data)) customers.set(customer.id, customer);
  }
  // Si algo no se pudo leer, se dice: un calendario vacío por un fallo no debe pasar por «no hay reservas».
  const loadFailed = Boolean(bookingsError) || customersFailed || Boolean(employeesResult.error) || Boolean(servicesResult.error);

  // Quién puede asumir cada servicio (para reasignar): empleados activos que lo realizan.
  const canServe = new Map<string, Set<string>>();
  if (m.isOwner && bookings.length > 0) {
    const { data } = await m.supabase.from('employee_services').select('employee_id, service_id').eq('company_id', m.companyId);
    for (const row of z.array(assignmentRow).catch([]).parse(data)) {
      const set = canServe.get(row.service_id) ?? new Set<string>();
      set.add(row.employee_id);
      canServe.set(row.service_id, set);
    }
  }

  // Aviso tras cancelar: el nombre y el contacto se leen de la base de datos, no de la dirección.
  let cancelledNotice: { name: string; contact: string; channels: string[] } | null = null;
  const cancelledId = z.uuid().safeParse(first(query.cancelled));
  if (cancelledId.success) {
    const { data: cancelled } = await m.supabase.from('bookings').select('customer_id').eq('id', cancelledId.data).eq('status', 'cancelled').maybeSingle();
    const parsed = z.object({ customer_id: z.uuid() }).safeParse(cancelled);
    if (parsed.success) {
      const { data } = await m.supabase.from('customers').select('id, name, email, phone, sms_consent, anonymized_at').eq('id', parsed.data.customer_id).maybeSingle();
      const customer = customerRow.safeParse(data);
      if (customer.success) {
        const contact = [customer.data.phone, customer.data.email].filter(Boolean).join(' · ');
        // Los mismos canales que usa la cola de avisos: email si lo hay; SMS solo con teléfono Y consentimiento (REQ-016).
        const channels = [...(customer.data.email ? [t('calendar.channelEmail')] : []), ...(customer.data.phone && customer.data.sms_consent ? [t('calendar.channelSms')] : [])];
        cancelledNotice = { name: customer.data.name, contact, channels };
      }
    }
  }

  const byDay = new Map<string, typeof bookings>();
  for (const booking of bookings) {
    const day = localDateOf(booking.range.start);
    byDay.set(day, [...(byDay.get(day) ?? []), booking]);
  }

  const employeeName = new Map(employees.map((e) => [e.id, e.display_name]));
  const step = view === 'week' ? 7 : 1;
  const link = (patch: Record<string, string>) => ({
    pathname: '/dashboard/calendar',
    query: { view, date, ...(scope && m.isOwner ? { employee: scope } : {}), ...patch },
  });
  const hidden = (
    <>
      <input type="hidden" name="view" value={view} />
      <input type="hidden" name="date" value={date} />
      {scope && m.isOwner ? <input type="hidden" name="employee" value={scope} /> : null}
    </>
  );

  const reassign = first(query.reassign);

  // Pasos de confirmación (cancelar y reasignar no se deshacen y avisan al cliente): se piden por GET y solo para reservas que
  // esta pantalla muestra; un identificador ajeno o manipulado no abre nada.
  const confirmCancelId = z.uuid().safeParse(first(query.confirmCancel));
  const confirmCancel = confirmCancelId.success ? bookings.find((b) => b.id === confirmCancelId.data) : undefined;
  const confirmReassignId = z.uuid().safeParse(first(query.confirmReassign));
  const confirmReassignTo = z.uuid().safeParse(first(query.to));
  const confirmReassign = m.isOwner && confirmReassignId.success && confirmReassignTo.success ? bookings.find((b) => b.id === confirmReassignId.data) : undefined;
  const reassignTarget =
    confirmReassign && confirmReassignTo.success
      ? employees.find((e) => e.active && e.id === confirmReassignTo.data && e.id !== confirmReassign.employee_id && canServe.get(confirmReassign.service_id)?.has(e.id))
      : undefined;
  const rangeLabel = view === 'week' ? `${dayHeading(mondayOf(date), locale)} – ${dayHeading(addDays(mondayOf(date), 6), locale)}` : view === 'day' ? dayHeading(date, locale) : '';

  return (
    <>
      <h1>{t('calendar.title')}</h1>
      <Flash locale={locale} saved={undefined} error={first(query.error)} />
      {first(query.error) === 'notModifiable' ? (
        <p role="alert" className="notice error">
          {t('calendar.notModifiable')}
        </p>
      ) : null}
      {loadFailed ? (
        <p role="alert" className="notice error">
          {t('loadError')}
        </p>
      ) : null}
      {truncated ? (
        <p role="status" className="notice error">
          {t('calendar.truncated', { count: MAX_BOOKINGS })}
        </p>
      ) : null}
      {first(query.booked) ? (
        <p role="status" className="notice ok">
          {t('calendar.booked')}
        </p>
      ) : null}
      {first(query.reassigned) ? (
        <p role="status" className="notice ok">
          {t('calendar.reassigned')}
        </p>
      ) : null}
      {reassign ? (
        <p role="alert" className="notice error">
          {reassign === 'slotTaken' ? t('calendar.slotTaken') : reassign === 'absent' ? t('calendar.absent') : t('calendar.cannotReassign')}
        </p>
      ) : null}
      {cancelledNotice ? (
        <p role="status" className="notice ok">
          {cancelledNotice.channels.length > 0
            ? t('calendar.cancelledNotified', { name: cancelledNotice.name, channels: cancelledNotice.channels.join(' + ') })
            : t('calendar.cancelledNobody', { name: cancelledNotice.name })}{' '}
          {cancelledNotice.channels.length === 0 ? (cancelledNotice.contact ? t('calendar.contact', { contact: cancelledNotice.contact }) : t('calendar.noContact')) : null}
        </p>
      ) : null}

      {confirmCancel ? (
        <form action={cancelBookingAction.bind(null, locale)}>
          <input type="hidden" name="bookingId" value={confirmCancel.id} />
          {hidden}
          <p role="alert" className="notice error">
            {t('calendar.confirmCancel', { name: customers.get(confirmCancel.customer_id)?.name ?? t('calendar.customer'), when: `${clock(confirmCancel.range.start)}–${clock(confirmCancel.range.end)}` })}
          </p>
          <div className="actions">
            <SubmitButton variant="danger">{t('calendar.confirmYes')}</SubmitButton>
            <Link href={link({})}>{t('calendar.confirmNo')}</Link>
          </div>
        </form>
      ) : null}
      {confirmReassign && reassignTarget ? (
        <form action={reassignBookingAction.bind(null, locale)}>
          <input type="hidden" name="bookingId" value={confirmReassign.id} />
          <input type="hidden" name="newEmployeeId" value={reassignTarget.id} />
          {hidden}
          <p role="alert" className="notice error">
            {t('calendar.confirmReassign', {
              name: customers.get(confirmReassign.customer_id)?.name ?? t('calendar.customer'),
              when: `${clock(confirmReassign.range.start)}–${clock(confirmReassign.range.end)}`,
              employee: reassignTarget.display_name,
            })}
          </p>
          <div className="actions">
            <SubmitButton>{t('calendar.confirmReassignYes')}</SubmitButton>
            <Link href={link({})}>{t('calendar.confirmNo')}</Link>
          </div>
        </form>
      ) : null}

      <nav aria-label={t('calendar.views')} className="tabs">
        {VIEWS.map((v) => (
          <Link key={v} href={{ pathname: '/dashboard/calendar', query: { view: v, date, ...(scope && m.isOwner ? { employee: scope } : {}) } }} aria-current={v === view ? 'page' : undefined}>
            {t(`calendar.${v}`)}
          </Link>
        ))}
        <Link href="/dashboard/calendar/new">{t('calendar.newBooking')}</Link>
      </nav>

      <form method="get" action={`/${locale}/dashboard/calendar`} className="toolbar">
        <input type="hidden" name="view" value={view} />
        {m.isOwner ? (
          <label>
            {t('calendar.employee')}
            <select name="employee" defaultValue={scope ?? ''}>
              <option value="">{t('calendar.all')}</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.active ? employee.display_name : `${employee.display_name} ${t('calendar.inactive')}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {view !== 'upcoming' ? (
          <label>
            {t('calendar.date')}
            <input type="date" name="date" defaultValue={date} required />
          </label>
        ) : null}
        <button type="submit" className="secondary">
          {t('calendar.show')}
        </button>
      </form>

      {view !== 'upcoming' ? (
        <p className="pager">
          <Link href={link({ date: addDays(date, -step) })}>{t('calendar.prev')}</Link>
          <Link href={link({ date: todayLocal() })}>{t('calendar.today')}</Link>
          <Link href={link({ date: addDays(date, step) })}>{t('calendar.next')}</Link>
          <span>{rangeLabel}</span>
        </p>
      ) : null}

      {bookings.length === 0 && !loadFailed ? <p>{t('calendar.empty')}</p> : null}
      <ul className="plain stack" aria-label={t('calendar.list')}>
        {[...byDay.entries()].flatMap(([day, items]) =>
          items.map((booking, index) => {
            const customer = customers.get(booking.customer_id);
            const others = employees.filter((e) => e.active && e.id !== booking.employee_id && canServe.get(booking.service_id)?.has(e.id));
            const label = `${clock(booking.range.start)}–${clock(booking.range.end)}`;
            return (
              <li key={booking.id}>
                {index === 0 ? <h2>{dayHeading(day, locale)}</h2> : null}
                <p>
                  <strong>{label}</strong> · {services.get(booking.service_id) ?? ''} · {employeeName.get(booking.employee_id) ?? ''} · {customer?.anonymized_at ? t('calendar.deletedCustomer') : (customer?.name ?? t('calendar.customer'))}
                </p>
                {customer && (customer.phone || customer.email) ? <p className="hint">{[customer.phone, customer.email].filter(Boolean).join(' · ')}</p> : null}
                <p>
                  <Link href={link({ confirmCancel: booking.id })} className="button secondary" aria-label={`${t('calendar.cancel')} ${label}`}>
                    {t('calendar.cancel')}
                  </Link>
                </p>
                {m.isOwner && others.length > 0 && booking.range.start.getTime() > Date.now() ? (
                  <form method="get" action={`/${locale}/dashboard/calendar`}>
                    <input type="hidden" name="confirmReassign" value={booking.id} />
                    {hidden}
                    <label>
                      {t('calendar.reassignTo')}
                      <select name="to">
                        {others.map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.display_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" className="secondary" aria-label={`${t('calendar.reassign')} ${label}`}>
                      {t('calendar.reassign')}
                    </button>
                  </form>
                ) : null}
              </li>
            );
          }),
        )}
      </ul>
    </>
  );
}
