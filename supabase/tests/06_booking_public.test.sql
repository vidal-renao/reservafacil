-- T-03 etapa 3: public.book_public (REQ-011, REQ-012, REQ-028). Se ejecuta como postgres; los permisos de ejecución se
-- comprueban en 07. Los huecos se calculan desde now() (constante dentro de la transacción) a 3 días vista a las 12:00 UTC,
-- lejos de cualquier cambio de hora.
begin;
select plan(46);

create schema tap_h;
create sequence tap_h.seq;
create function tap_h.u(n text) returns uuid language sql immutable as $$ select md5(n)::uuid $$;
create function tap_h.slot(n int) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') + interval '3 days 12 hours' + n * interval '15 minutes'
$$;
-- Envoltorio: cada llamada usa por defecto una IP y un email nuevos para que los límites no interfieran.
create function tap_h.bp(
  p_start timestamptz, p_email text default null, p_emp uuid default null, p_ip text default null,
  p_svc uuid default tap_h.u('sA'), p_name text default 'Cliente', p_phone text default null,
  p_user uuid default null, p_company uuid default tap_h.u('cA'), p_consent boolean default false
) returns jsonb language sql as $$
  select public.book_public(
    p_company, p_svc, p_emp, p_start, p_name,
    coalesce(p_email, 'u' || nextval('tap_h.seq') || '@test.local'),
    p_phone, 'de', p_consent, p_user,
    coalesce(p_ip, 'ip-' || nextval('tap_h.seq')))
$$;

insert into auth.users (id, email) values
  (tap_h.u('uO'), 'o@test.local'), (tap_h.u('uE'), 'e@test.local'), (tap_h.u('uC'), 'c@test.local');
insert into public.companies (id, slug, name) values (tap_h.u('cA'), 'salon-a', 'Salon A'), (tap_h.u('cB'), 'salon-b', 'Salon B');
insert into public.memberships (company_id, user_id, role) values
  (tap_h.u('cA'), tap_h.u('uO'), 'owner'), (tap_h.u('cA'), tap_h.u('uE'), 'employee');
insert into public.employees (id, company_id, user_id, display_name, sort_order) values
  (tap_h.u('eA1'), tap_h.u('cA'), tap_h.u('uO'), 'Ana', 0),
  (tap_h.u('eA2'), tap_h.u('cA'), tap_h.u('uE'), 'Eva', 1),
  (tap_h.u('eB1'), tap_h.u('cB'), null, 'Bea', 0);
insert into public.services (id, company_id, name, duration_min) values
  (tap_h.u('sA'), tap_h.u('cA'), 'Corte', 30), (tap_h.u('sB'), tap_h.u('cB'), 'Corte B', 30);
insert into public.employee_services (company_id, employee_id, service_id) values
  (tap_h.u('cA'), tap_h.u('eA1'), tap_h.u('sA')), (tap_h.u('cA'), tap_h.u('eA2'), tap_h.u('sA')),
  (tap_h.u('cB'), tap_h.u('eB1'), tap_h.u('sB'));
insert into public.weekly_schedules (company_id, employee_id, weekday, start_min, end_min)
select e.c, e.e, d, 0, 1440
from (values (tap_h.u('cA'), tap_h.u('eA1')), (tap_h.u('cA'), tap_h.u('eA2')), (tap_h.u('cB'), tap_h.u('eB1'))) e (c, e),
     generate_series(1, 7) d;

create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- Reserva correcta -----------------------------------------------------------
insert into r values ('ok1', tap_h.bp(tap_h.slot(0), p_email => 'ana@test.local', p_emp => tap_h.u('eA1'), p_name => 'Ana García', p_phone => '+41 79 123 45 67', p_consent => true));
select is(
  (select v->>'ok' from r where k = 'ok1'), 'true', 'se crea una reserva en un hueco libre');
select is(
  (select count(*)::int from public.bookings b where b.id = (select (v->>'booking_id')::uuid from r where k = 'ok1')
     and b.status = 'confirmed' and b.source = 'public' and b.employee_id = tap_h.u('eA1')
     and b.period = tstzrange(tap_h.slot(0), tap_h.slot(2), '[)')),
  1, 'la reserva es confirmed, pública, del empleado pedido y dura lo que el servicio');
select is(
  (select count(*)::int from public.customers where company_id = tap_h.u('cA') and email = 'ana@test.local' and user_id is null
     and name = 'Ana García' and sms_consent and sms_consent_source = 'customer' and sms_consent_at is not null),
  1, 'se crea el cliente invitado con el consentimiento de SMS declarado por el cliente');
select is(
  (select count(*)::int from private.booking_tokens t
    where t.booking_id = (select (v->>'booking_id')::uuid from r where k = 'ok1')
      and t.token_hash = sha256(convert_to((select v->>'token' from r where k = 'ok1'), 'UTF8'))
      and t.expires_at = tap_h.slot(2)),
  1, 'se guarda solo el hash del token y caduca al terminar la cita');
select is((select length(v->>'token') from r where k = 'ok1'), 43, 'el token tiene 256 bits (43 caracteres en base64url)');
select is(
  (select count(*)::int from public.audit_log where action = 'booking.created' and entity_id = (select (v->>'booking_id')::uuid from r where k = 'ok1') and actor_ref is not null),
  1, 'REQ-027: la creación queda auditada');

-- Huecos ocupados -----------------------------------------------------------
select is(tap_h.bp(tap_h.slot(0), p_emp => tap_h.u('eA1'))->>'code', 'slot_taken', 'el mismo hueco con el mismo empleado se rechaza');
select is(tap_h.bp(tap_h.slot(1), p_emp => tap_h.u('eA1'))->>'code', 'slot_taken', 'un hueco solapado se rechaza');
select is(tap_h.bp(tap_h.slot(2), p_emp => tap_h.u('eA1'))->>'ok', 'true', 'un hueco contiguo se admite');
select is(tap_h.bp(tap_h.slot(0), p_emp => tap_h.u('eA2'))->>'ok', 'true', 'el mismo hueco con otro empleado se admite');

-- Cualquier empleado: el servidor asigna al primero libre en orden estable
select is(tap_h.bp(tap_h.slot(8))->>'employee_id', tap_h.u('eA1')::text, 'cualquier empleado: se asigna al primero (sort_order 0)');
select is(tap_h.bp(tap_h.slot(8))->>'employee_id', tap_h.u('eA2')::text, 'cualquier empleado: el siguiente hueco igual va al segundo');
select is(tap_h.bp(tap_h.slot(8))->>'code', 'slot_taken', 'cualquier empleado: sin empleados libres se rechaza');

-- Entradas inválidas y reglas de hueco
select is(tap_h.bp(tap_h.slot(20), p_name => '   ')->>'code', 'invalid_input', 'nombre vacío');
select is(tap_h.bp(tap_h.slot(20), p_email => 'no-es-un-email')->>'code', 'invalid_input', 'email inválido');
select is(tap_h.bp(tap_h.slot(20), p_phone => 'abc')->>'code', 'invalid_input', 'teléfono inválido');
select is(public.book_public(tap_h.u('cA'), tap_h.u('sA'), null, tap_h.slot(20), 'X', 'x@test.local', null, 'fr', false, null, 'ip-x')->>'code', 'invalid_input', 'idioma no soportado');
select is(public.book_public(tap_h.u('cA'), tap_h.u('sA'), null, tap_h.slot(20), 'X', 'x@test.local', null, 'de', false, null, '')->>'code', 'invalid_input', 'sin IP no se reserva');
select is(tap_h.bp(tap_h.slot(20), p_svc => tap_h.u('sB'))->>'code', 'service_unavailable', 'servicio de otra empresa');
select is(tap_h.bp(tap_h.slot(20) + interval '7 minutes')->>'code', 'outside_schedule', 'hueco no alineado');
select is(tap_h.bp(now() - interval '1 hour')->>'code', 'in_past', 'hueco pasado');
select is(tap_h.bp(tap_h.slot(20), p_emp => tap_h.u('eB1'))->>'code', 'employee_unavailable', 'empleado de otra empresa');
select is(tap_h.bp(tap_h.slot(20) + interval '90 days')->>'code', 'beyond_horizon', 'fuera del horizonte de reserva');

-- REQ-028: límite por IP (10 reservas por hora). Cada intento cuenta, también los fallidos.
select tap_h.bp(tap_h.slot(100 + g), p_ip => 'ip-fija') from generate_series(1, 9) g;
select is(tap_h.bp(tap_h.slot(110), p_ip => 'ip-fija')->>'ok', 'true', 'décima reserva desde la misma IP');
select is(tap_h.bp(tap_h.slot(111), p_ip => 'ip-fija')->>'code', 'rate_limited', 'undécima reserva desde la misma IP en una hora se rechaza');
select is(tap_h.bp(tap_h.slot(111), p_ip => 'ip-otra')->>'ok', 'true', 'otra IP no está limitada');
select is(
  (select count(*)::int from private.rate_limit_hits where scope = 'ip' and key_hash = sha256(convert_to('ip-fija', 'UTF8'))),
  10, 'solo se guarda el hash de la IP y el intento rechazado no suma');
-- un intento fallido (hueco ocupado) también cuenta y persiste: la función devuelve un código, no lanza excepción
select tap_h.bp(tap_h.slot(0), p_emp => tap_h.u('eA1'), p_ip => 'ip-fallos');
select is(
  (select count(*)::int from private.rate_limit_hits where scope = 'ip' and key_hash = sha256(convert_to('ip-fallos', 'UTF8'))),
  1, 'un intento fallido deja su marca (no se deshace con el error)');
update private.rate_limit_hits set created_at = now() - interval '2 hours' where key_hash = sha256(convert_to('ip-fija', 'UTF8'));
select is(tap_h.bp(tap_h.slot(112), p_ip => 'ip-fija')->>'ok', 'true', 'pasada la hora, la IP vuelve a poder reservar');

-- REQ-028: 3 reservas activas por email y por teléfono en cada empresa
select is(tap_h.bp(tap_h.slot(200), p_email => 'tres@test.local')->>'ok', 'true', 'primera reserva del email');
select is(tap_h.bp(tap_h.slot(201), p_email => 'tres@test.local')->>'ok', 'true', 'segunda reserva del email');
select is(tap_h.bp(tap_h.slot(202), p_email => 'tres@test.local')->>'ok', 'true', 'tercera reserva del email');
select is(tap_h.bp(tap_h.slot(203), p_email => 'tres@test.local')->>'code', 'too_many_active', 'cuarta reserva activa del mismo email se rechaza');
select is(tap_h.bp(tap_h.slot(203), p_email => 'TRES@test.local')->>'code', 'too_many_active', 'el límite no distingue mayúsculas');
select is(tap_h.bp(tap_h.slot(203), p_email => 'tres@test.local', p_company => tap_h.u('cB'), p_svc => tap_h.u('sB'), p_emp => tap_h.u('eB1'))->>'ok', 'true', 'el límite es por empresa');
update public.bookings set period = tstzrange(now() - interval '3 hours', now() - interval '2 hours')
  where customer_id = (select id from public.customers where company_id = tap_h.u('cA') and email = 'tres@test.local') and lower(period) = tap_h.slot(200);
select is(tap_h.bp(tap_h.slot(203), p_email => 'tres@test.local')->>'ok', 'true', 'una cita ya pasada no cuenta como activa');
select is(tap_h.bp(tap_h.slot(210), p_phone => '+41791111111')->>'ok', 'true', 'primera reserva del teléfono');
select tap_h.bp(tap_h.slot(211), p_phone => '+41791111111');
select tap_h.bp(tap_h.slot(212), p_phone => '+41791111111');
select is(tap_h.bp(tap_h.slot(213), p_phone => '+41791111111')->>'code', 'too_many_active', 'cuarta reserva activa del mismo teléfono se rechaza');

-- Clientes: no se sobrescriben datos de un invitado y no se enlaza por email (REQ-004)
insert into r values ('g1', tap_h.bp(tap_h.slot(300), p_email => 'invitado@test.local', p_name => 'Original', p_phone => '+41792222222', p_consent => true));
insert into r values ('g2', tap_h.bp(tap_h.slot(301), p_email => 'invitado@test.local', p_name => 'Suplantador', p_phone => '+41793333333', p_consent => false));
select is(
  (select v->>'ok' from r where k = 'g2'), 'true', 'un segundo uso del email reserva con la ficha existente');
select is(
  (select count(*)::int from public.customers where company_id = tap_h.u('cA') and email = 'invitado@test.local' and name = 'Original' and phone = '+41792222222' and sms_consent),
  1, 'los datos y el consentimiento del invitado existente no se sobrescriben');
select is(
  (select count(distinct customer_id)::int from public.bookings where id in (select (v->>'booking_id')::uuid from r where k in ('g1', 'g2'))),
  1, 'las dos reservas apuntan a la misma ficha');

insert into r values ('acc1', tap_h.bp(tap_h.slot(310), p_email => 'invitado@test.local', p_user => tap_h.u('uC'), p_name => 'Cuenta'));
select is(
  (select count(*)::int from public.customers where company_id = tap_h.u('cA') and email = 'invitado@test.local'), 2,
  'una reserva con cuenta crea su propia ficha: no se enlaza al invitado por el email');
select is(
  (select count(*)::int from public.customers where company_id = tap_h.u('cA') and user_id = tap_h.u('uC') and name = 'Cuenta'), 1,
  'la ficha con cuenta queda vinculada al usuario');
select is(tap_h.bp(tap_h.slot(311), p_email => 'otro@test.local', p_user => tap_h.u('uC'), p_name => 'Cuenta 2')->>'ok', 'true', 'segunda reserva con cuenta');
select is(
  (select count(*)::int from public.customers where company_id = tap_h.u('cA') and user_id = tap_h.u('uC')), 1,
  'la cuenta reutiliza su ficha de cliente');

-- SMS: el consentimiento exige teléfono
select tap_h.bp(tap_h.slot(320), p_email => 'sinfono@test.local', p_consent => true);
select is(
  (select sms_consent from public.customers where company_id = tap_h.u('cA') and email = 'sinfono@test.local'), false,
  'sin teléfono no se registra consentimiento de SMS');

select * from finish();
rollback;
