import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { cancelCustomerAction, changeCustomerAction, withdrawSmsConsentAction, type CustomerCtx } from '@/app/[locale]/public-actions';
import { SlotPicker } from '@/components/slot-picker';
import { SubmitButton } from '@/components/submit-button';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/auth';
import { canCustomerChange } from '@/lib/booking-rules';
import { monthBounds } from '@/lib/calendar-grid';
import type { Locale } from '@/lib/locales';
import { first, formatDateTime, type SearchParams } from '@/lib/page';
import { resolvePicker } from '@/lib/picker';
import { serviceRpc } from '@/lib/rpc';
import { addDays, todayLocal } from '@/lib/zurich';

// «Mi reserva»: la misma vista para quien llega con su enlace personal y para quien entra con su cuenta. Los botones solo se
// ofrecen si faltan 12 h o más, pero quien decide es el servidor al enviar (REQ-014, REQ-015).

const ERRORS = ['tooLate', 'notModifiable', 'notFound', 'slotTaken', 'invalid', 'unavailable'] as const;

async function load(locale: Locale, ctx: CustomerCtx) {
  let token: string | null = null;
  let userId: string | null = null;
  let bookingId: string | null = null;
  if (ctx.kind === 'token') {
    token = ctx.token;
  } else {
    const user = await getCurrentUser();
    if (!user) return redirect({ href: { pathname: '/login', query: { next: `/${locale}/account/${ctx.bookingId}` } }, locale });
    userId = user.id;
    const parsed = z.uuid().safeParse(ctx.bookingId);
    bookingId = parsed.success ? parsed.data : null;
  }
  const result = await serviceRpc().getCustomerBooking(token, userId, bookingId);
  return { token, userId, bookingId, booking: result.ok ? (result.booking ?? null) : null, sms: result.ok ? (result.sms ?? null) : null };
}

const basePath = (ctx: CustomerCtx): string => (ctx.kind === 'token' ? `/booking/${ctx.token}` : `/account/${ctx.bookingId}`);

export async function CustomerBookingView({ locale, ctx, query }: { locale: Locale; ctx: CustomerCtx; query: Awaited<SearchParams> }) {
  const t = await getTranslations({ locale, namespace: 'booking' });
  const { booking, sms } = await load(locale, ctx);
  if (!booking) {
    return (
      <>
        <h1>{t('title')}</h1>
        <p role="alert" className="notice error">
          {t('notFound')}
        </p>
      </>
    );
  }

  const base = basePath(ctx);
  const start = new Date(booking.start);
  const active = booking.status === 'confirmed' && start.getTime() > Date.now();
  const changeable = active && canCustomerChange(start, new Date());
  const phone = booking.company.phone;
  const confirming = first(query.confirm) === 'cancel' && changeable;
  const errorParam = first(query.error);
  const error = ERRORS.find((e) => e === errorParam);

  return (
    <>
      <h1>{t('title')}</h1>
      {first(query.new) && booking.status === 'confirmed' ? (
        <p role="status" className="notice ok">
          {t('created')}
        </p>
      ) : null}
      {first(query.changed) && booking.status === 'confirmed' ? (
        <p role="status" className="notice ok">
          {t('changed')}
        </p>
      ) : null}
      {first(query.unchanged) && booking.status === 'confirmed' ? (
        <p role="status" className="notice ok">
          {t('unchanged')}
        </p>
      ) : null}
      {first(query.smsWithdrawn) ? (
        <p role="status" className="notice ok">
          {t('smsWithdrawn')}
        </p>
      ) : null}
      {first(query.cancelled) && booking.status === 'cancelled' ? (
        <p role="status" className="notice ok">
          {t('cancelled')}
        </p>
      ) : null}
      {error === 'tooLate' ? (
        <p role="alert" className="notice error">
          {phone ? t('tooLate', { phone }) : t('tooLateNoPhone')}
        </p>
      ) : null}
      {error === 'notModifiable' || error === 'invalid' || error === 'unavailable' ? (
        <p role="alert" className="notice error">
          {t(`errors.${error}`)}
        </p>
      ) : null}
      {error === 'notFound' ? (
        <p role="alert" className="notice error">
          {t('notFound')}
        </p>
      ) : null}

      <dl className="summary">
        <dt>{t('salon')}</dt>
        <dd>{booking.company.name}</dd>
        <dt>{t('service')}</dt>
        <dd>{booking.service}</dd>
        <dt>{t('employee')}</dt>
        <dd>{booking.employee}</dd>
        <dt>{t('when')}</dt>
        <dd>{formatDateTime(booking.start, locale)}</dd>
        <dt>{t('statusLabel')}</dt>
        <dd>{t(`status.${booking.status}`)}</dd>
        {phone ? (
          <>
            <dt>{t('phone')}</dt>
            <dd>{phone}</dd>
          </>
        ) : null}
      </dl>

      {booking.status === 'cancelled' ? <p>{t('cancelledNote')}</p> : null}

      {sms?.has_phone && booking.status === 'confirmed' ? (
        sms.consent ? (
          <form action={withdrawSmsConsentAction.bind(null, locale, ctx)}>
            <p>{t('smsOn')}</p>
            <SubmitButton>{t('smsWithdraw')}</SubmitButton>
          </form>
        ) : (
          <p>{t('smsOff')}</p>
        )
      ) : null}

      {active && !changeable && error !== 'tooLate' ? <p className="notice">{phone ? t('tooLate', { phone }) : t('tooLateNoPhone')}</p> : null}

      {confirming ? (
        <form action={cancelCustomerAction.bind(null, locale, ctx)}>
          <p role="alert" className="notice error">
            {t('confirmCancel')}
          </p>
          <SubmitButton>{t('confirmYes')}</SubmitButton>
          <Link href={base}>{t('confirmNo')}</Link>
        </form>
      ) : changeable ? (
        <p className="actions">
          <Link href={`${base}/change`} className="button">
            {t('reschedule')}
          </Link>
          <Link href={{ pathname: base, query: { confirm: 'cancel' } }} className="button secondary">
            {t('cancel')}
          </Link>
        </p>
      ) : null}
    </>
  );
}

export async function CustomerChangeView({ locale, ctx, query }: { locale: Locale; ctx: CustomerCtx; query: Awaited<SearchParams> }) {
  const t = await getTranslations({ locale, namespace: 'booking' });
  const b = await getTranslations({ locale, namespace: 'book' });
  const { token, userId, bookingId, booking } = await load(locale, ctx);
  const base = basePath(ctx);
  if (!booking) {
    return (
      <>
        <h1>{t('changeTitle')}</h1>
        <p role="alert" className="notice error">
          {t('notFound')}
        </p>
      </>
    );
  }
  const phone = booking.company.phone;
  const start = new Date(booking.start);
  if (booking.status !== 'confirmed' || start.getTime() <= Date.now()) {
    return (
      <>
        <h1>{t('changeTitle')}</h1>
        <p role="alert" className="notice error">
          {t('errors.notModifiable')}
        </p>
        <Link href={base}>{t('back')}</Link>
      </>
    );
  }
  if (!canCustomerChange(start, new Date())) {
    return (
      <>
        <h1>{t('changeTitle')}</h1>
        <p role="alert" className="notice error">
          {phone ? t('tooLate', { phone }) : t('tooLateNoPhone')}
        </p>
        <Link href={base}>{t('back')}</Link>
      </>
    );
  }

  const rpc = serviceRpc();
  const slug = booking.company.slug;
  const [profile, staff] = await Promise.all([rpc.getPublicProfile(slug), rpc.getServiceStaff(slug, booking.service_id)]);
  const today = todayLocal();
  const lastBookable = addDays(today, profile.horizon_days ?? 60);
  const state = resolvePicker(
    { employee: first(query.employee), month: first(query.month), day: first(query.day) },
    { today, lastBookable, allowAny: false, defaultEmployee: booking.employee_id, staffIds: staff.map((s) => s.id) },
  );
  const bounds = monthBounds(state.month);
  const from = bounds.first < today ? today : bounds.first;
  const to = bounds.last > lastBookable ? lastBookable : bounds.last;
  const availableDays =
    state.employee !== '' && from <= to ? new Set(await rpc.availableDaysForChange(token, userId, bookingId, state.employee, from, to)) : new Set<string>();
  const slots = state.day && state.employee !== '' ? await rpc.availableSlotsForChange(token, userId, bookingId, state.employee, state.day) : [];
  const requestedSlot = first(query.slot);
  const slot = requestedSlot !== undefined && slots.includes(requestedSlot) ? requestedSlot : undefined;
  const errorParam = first(query.error);
  const error = ERRORS.find((e) => e === errorParam);

  return (
    <>
      <h1>{t('changeTitle')}</h1>
      <p>
        {booking.service} · {formatDateTime(booking.start, locale)} · {booking.employee}
      </p>
      <p className="hint">{t('changeHint')}</p>
      {error === 'slotTaken' || error === 'invalid' || error === 'unavailable' ? (
        <p role="alert" className="notice error">
          {t(`errors.${error}`)}
        </p>
      ) : null}
      <SlotPicker
        locale={locale}
        basePath={`${base}/change`}
        fixed={{}}
        state={state}
        staff={staff}
        allowAny={false}
        today={today}
        lastBookable={lastBookable}
        availableDays={availableDays}
        slots={slots}
        slot={slot}
      >
        {slot ? (
          <form action={changeCustomerAction.bind(null, locale, ctx)}>
            <input type="hidden" name="employeeId" value={state.employee} />
            <input type="hidden" name="start" value={slot} />
            <input type="hidden" name="month" value={state.month} />
            <input type="hidden" name="day" value={state.day ?? ''} />
            <p>{b('selected', { when: formatDateTime(slot, locale) })}</p>
            {canCustomerChange(new Date(slot), new Date()) ? null : (
              <p className="notice error" role="note">
                {b('lateWarning')}
                {phone ? ` ${b('callSalon', { phone })}` : ''}
              </p>
            )}
            <SubmitButton>{t('changeSubmit')}</SubmitButton>
          </form>
        ) : null}
      </SlotPicker>
      <p>
        <Link href={base}>{t('back')}</Link>
      </p>
    </>
  );
}
