# T-15: Buzón de avisos (SPEC-003 BZ-01 a BZ-08)

**Autor:** planner · **Fecha:** 2026-11-12 · **Revisión independiente:** SÍ (RLS, funciones SECURITY DEFINER, datos personales, tokens).
Decisiones ya tomadas (SPEC-003 sección 4): buzón para salón y cliente; sin copia del texto (se redacta de nuevo con `src/lib/notifications/compose.ts`); aviso de reserva nueva al salón con contador de no leídos; sin correo al salón. El color (decisión 4) es de T-16.

## 0. Lo comprobado en el código (base del diseño)

- `public.notification_outbox` (`20261107150000_notifications.sql`): `channel` email|sms, `kind` confirmation|reminder|cancellation|rescheduled, `status` pending|sending|sent|failed|skipped, `last_error` (código corto: `email_error`, `sms_error`, `timeout`, `no_contact`, `no_consent`, `rate_limited`, `obsolete`, `invalid_kind`, y los de `InvalidPhoneError`/`SmsBlockedError`). **No tiene `employee_id` ni texto.**
- RLS actual de la cola: `select` solo para `private.is_owner(company_id)`. Un empleado hoy no ve nada (BZ-03 exige ver los de sus reservas). El cliente no tiene ninguna vía.
- El enlace de gestión nace en `claim_notifications` (token nuevo por envío, solo se guarda el hash). El texto que se ve en el buzón **no puede llevar enlace**: hay que llamar a `composeEmail`/`composeSms` con `link_token = null` (ya soportado: la cancelación no lleva enlace). BZ-05.
- Anonimizar (`private.anonymize_customers`, ADR-0008) **borra** las filas de `notification_outbox` de esa persona; la retención las borra a los 90 días (`retention.outbox_days`). Por eso BZ-07 queda cubierto para los avisos de correo/SMS sin trabajo extra, pero el historial del buzón dura como mucho 90 días: debe decirse en pantalla.
- `bookings` tiene `source` ('public'|'internal'), `employee_id`, `customer_id`. RLS de `bookings` y `customers` ya limita a owner / empleado propio / cliente propio.
- «Mi reserva» es un componente compartido: `src/components/customer-booking.tsx` (`CustomerBookingView`), usado por `booking/[token]/page.tsx` y `account/[bookingId]/page.tsx`. Un solo cambio cubre las dos vías de BZ-04. El cliente accede por RPC con `service_role` (`get_customer_booking(p_token,p_user,p_booking)` resuelta con `private.resolve_customer_booking`).
- Producción: `scripts/build-schema-sql.mjs` traduce `public.`→`reservafacil.` y `private.`→`reservafacil_private.` y prefija los `cron.schedule`. Reglas para las migraciones nuevas: nombres siempre calificados, `set search_path = ''`, `grant` explícito (en producción solo `select` va por defecto a `service_role`), sin cambios globales de privilegios.

## 1. Diseño recomendado (resumen)

1. **Avisos al cliente y al salón sobre sus mensajes** = filas existentes de `notification_outbox`, expuestas **solo por funciones** (no se amplía el `select` directo: daría a un empleado `idempotency_key` y filas sin filtrar).
2. **Aviso de reserva nueva al salón** = tabla nueva `public.salon_notices` (no se mezcla con la cola: el despachador reclama todo lo que está en `outbox`).
3. **No leídos** = `public.inbox_reads (user_id, company_id, read_at)`, por usuario; no leído = aviso de reserva nueva con `created_at > read_at` visible para ese usuario.
4. **Contenido** (BZ-02) = se redacta en el servidor (Next) con `compose.ts` en modo «vista previa» sin enlace, a partir de los datos de la reserva que devuelve una función; no se guarda nada.

## 2. Criterios de aceptación

Prueba: **U** = unitaria (Vitest), **P** = pgTAP, **E** = E2E (Playwright, incl. axe y 375 px).

| # | Criterio | Prueba |
|---|---|---|
| 1 | Existe `public.salon_notices` (id, company_id, booking_id, employee_id, kind='new_booking', created_at) con FK `(company_id, booking_id)` a `bookings` `on delete cascade`, RLS activada y forzada, `revoke all` a todos los roles de la API. | P (catálogo `00_rls_catalog` sigue verde + prueba propia) |
| 2 | Al crear una reserva `confirmed` con `source='public'` y `rescheduled_from_id is null` se inserta un aviso `new_booking` en la **misma transacción** (ampliando `private.bookings_notify`). No se inserta para reservas `internal` (el propio salón), ni para cambios de hora, ni para cancelaciones. Un fallo del aviso no puede deshacer la reserva ni al revés (misma transacción, sin envío de red). | P |
| 3 | `list_inbox(p_company, p_limit, p_before)` (authenticated, SECURITY DEFINER, `search_path=''`) devuelve avisos de reserva nueva y avisos enviados al cliente (outbox) de esa empresa. Owner: todos. Empleado: solo los de reservas con `employee_id = private.my_employee_id(company)`. Un usuario de otra empresa, un cliente y anon: vacío o error uniforme, sin distinguir «no existe» de «no es tuyo». Paginado, tope de filas por llamada (≤ 50). | P (dos empresas, owner, empleado A, empleado B, cliente, anon) |
| 4 | Cada fila de `list_inbox` trae solo: fecha, tipo, canal, estado normalizado (`sent`, `pending`, `failed`, `skipped`), código de motivo cerrado, `booking_id` (solo para abrir el detalle), nombre de cliente leído de `customers` en el momento. **Nunca** `idempotency_key`, `last_error` crudo, tokens ni `to`/email/teléfono. Los estados `sending`→`pending`; `skipped` se muestra como «no enviado» con su motivo. | P (comprueba las claves del jsonb) + U (mapa de motivos) |
| 5 | `get_inbox_item(p_company, p_kind, p_id)` devuelve los datos para redactar el aviso (servicio, empleado, inicio, fin, idioma del cliente, empresa nombre/teléfono) con la misma autorización que el criterio 3; sin email, teléfono ni token. Sobre un cliente anonimizado devuelve datos sin personales (o `gone`). | P |
| 6 | `composeInboxPreview(kind, channel, data)` en `src/lib/notifications/` reutiliza `composeEmail`/`composeSms` con `link_token: null`; la salida **no contiene** `/booking/` ni ningún token; el HTML sigue escapado. El idioma es el del cliente (como lo recibió). | U (Vitest: sin enlace en los 4 tipos × 3 idiomas; XSS en nombre de salón y servicio) |
| 7 | Pantalla `dashboard/inbox` («Buzón»): lista paginada con fecha, cliente, tipo, canal y estado; el detalle muestra el aviso redactado (BZ-02). Entrada «Buzón» en la subnavegación del panel con contador de no leídos. Sin nuevo texto fuera de `messages/{de,en,es}.json`. | E |
| 8 | Contador de no leídos: `inbox_unread_count(p_company)` y `mark_inbox_read(p_company)`. Abrir el buzón marca como leído **solo para ese usuario**; otro usuario sigue con su contador. El contador de un empleado solo cuenta sus reservas. Nunca negativo, nunca de otra empresa. | P + E (reserva pública → contador 1 → abrir → 0) |
| 9 | BZ-03: un empleado no ve avisos de reservas de otro empleado; el owner sí ve todos; con dos empresas ninguno ve los de la otra. Un owner que es también empleado ve todo (rama owner). | P y E (una vez) |
| 10 | BZ-04 cliente por token: `list_customer_notices(p_token, p_user, p_booking)` (solo `service_role`, igual que `get_customer_booking`) usa `private.resolve_customer_booking`; devuelve los avisos de **esa** reserva (kind, canal, estado, fecha). Token caducado/falso/de otra reserva: respuesta idéntica a «sin resultados». `CustomerBookingView` los muestra con su texto redactado, tanto en `booking/[token]` como en `account/[bookingId]`. | P (token válido, caducado, ajeno; cuenta propia y ajena) + E |
| 11 | BZ-05: ni la respuesta de ninguna función nueva ni el HTML de ninguna página de buzón contiene `link_token`, hash, `idempotency_key` ni `/booking/<token>`. Ojo: la página del cliente por token ya lleva el token en la URL; el buzón no añade ninguno. | P (claves) + E (el HTML del buzón del salón y del cliente no contiene `/booking/` con token) |
| 12 | BZ-06: un aviso `failed` o `skipped` se ve como tal con un motivo legible traducido (`email_error`/`sms_error`/`timeout`→«no se pudo enviar», `no_contact`, `no_consent`, `rate_limited`, `invalid_phone`…; cualquier código desconocido → «no se pudo enviar»). El texto del error del servidor de correo no llega ni al HTML. | U (mapa completo, desconocido → genérico) + E (fila fallida sembrada) |
| 13 | BZ-07: al anonimizar a un cliente (`anonymize_customer` y `anonymize_my_data`) sus avisos de outbox desaparecen del buzón del salón y de «Mi cuenta» (ya se borran) y los `salon_notices` de sus reservas siguen existiendo pero muestran `[eliminado]` y ningún dato de contacto. Ningún aviso de un cliente anonimizado se redacta. | P (ampliar `18_privacy`) + E |
| 14 | Retención: `apply_retention` borra también `salon_notices` con más de `retention.outbox_days` (90) días y `inbox_reads` huérfanos no hace falta (1 fila por usuario y empresa). La pantalla indica «se conservan 90 días». Se actualiza ADR-0008 (una línea, vía docs-keeper). | P (reloj inyectado, como `apply_retention(p_now)`) |
| 15 | La migración se traduce con `node scripts/build-schema-sql.mjs` sin errores y las pruebas pgTAP traducidas pasan contra el esquema `reservafacil` en local; ninguna referencia sin calificar; `grant` explícitos; `00_rls_catalog` y `19_permissions_matrix` actualizados para las tablas y funciones nuevas. | P + comando documentado en `docs/qa/` |
| 16 | BZ-08: pantalla y bloque del cliente en de, en y es sin claves faltantes (el test de i18n existente lo detecta); axe sin violaciones; 375 px sin desbordamiento (el contador tiene texto accesible, p. ej. «Buzón, 3 sin leer», no solo un número; la lista es `ul`; estados con texto, no solo color). | E (`a11y-sweep.spec.ts` ampliado, `i18n.spec.ts`) |
| 17 | Un fallo del buzón no rompe nada: si `list_inbox` falla, el resto del panel carga (el contador del menú degrada a «sin cifra»). El despachador y `claim_notifications` no cambian de comportamiento (las pruebas 17 siguen verdes sin tocarlas). | E + P (17_notifications intacta) |

## 3. Archivos y tablas afectados

### 3.1 Base de datos (db-architect)

- **Nueva migración única** `supabase/migrations/2026111xxxxxxx_inbox.sql` (fecha posterior a `20261109110000`): tablas `public.salon_notices`, `public.inbox_reads`; funciones `public.list_inbox`, `public.get_inbox_item`, `public.inbox_unread_count`, `public.mark_inbox_read` (authenticated) y `public.list_customer_notices` (service_role); `create or replace` de `private.bookings_notify` (partir de la definición vigente en `20261107150000_notifications.sql`, no tocar nada más) y de `private.apply_retention` (partir de la definición **vigente** en `20261108110000_privacy_review.sql`; comprobar cuál es la última antes de copiar).
- **No se editan** migraciones ya aplicadas ni `claim_notifications`/`complete_notification`/`anonymize_customers`.
- Pruebas: nuevo `supabase/tests/22_inbox.test.sql`; ampliaciones mínimas en `18_privacy.test.sql`, `19_permissions_matrix.test.sql`, `00_rls_catalog.test.sql`.
- Tablas leídas, no modificadas: `notification_outbox`, `bookings`, `customers`, `employees`, `memberships`, `services`, `companies`.
- `deploy/supabase/` se regenera con el script; no se edita a mano.

### 3.2 Pantallas y código (implementer, tras la migración; frontend-designer para el diseño)

- `src/lib/rpc.ts`: métodos `listInbox`, `getInboxItem`, `inboxUnreadCount`, `markInboxRead` (userRpc) y `listCustomerNotices` (serviceRpc). Solo este archivo toca ambos.
- `src/lib/notifications/inbox.ts` (nuevo): mapa estado/motivo y `composeInboxPreview`; `compose.ts` solo si hace falta exportar un helper (cambio mínimo, sin tocar el comportamiento de envío).
- `src/app/[locale]/dashboard/inbox/page.tsx` (+ detalle `inbox/[kind]/[id]/page.tsx`, y su acción de marcar leído).
- `src/app/[locale]/dashboard/layout.tsx`: entrada «Buzón» y contador. **Conflicto potencial con T-17** (también toca el panel): el coordinador debe asignar `layout.tsx` a un solo agente.
- `src/components/customer-booking.tsx`: bloque «Avisos de esta reserva» (afecta a `booking/[token]` y `account/[bookingId]`, sin editar esas páginas).
- `messages/de.json`, `en.json`, `es.json`: claves nuevas `panel.nav.inbox`, `inbox.*`. **Conflicto potencial con T-16/T-17**: añadir solo claves nuevas, sin reordenar.
- `tests/e2e/inbox.spec.ts` (nuevo), `tests/e2e/a11y-sweep.spec.ts` (una entrada), `src/lib/notifications/*.test.ts` (nuevo test de la vista previa).
- Evidencia: `docs/qa/T-15-buzon.md` (docs-keeper).

## 4. Riesgos de seguridad y datos personales

| Riesgo | Mitigación / comprobación |
|---|---|
| Fuga entre empresas o entre empleados (RLS nuevo, funciones SECURITY DEFINER) | Autorización **dentro** de cada función con `private.is_owner` / `private.my_employee_id` y `company_id` del parámetro cotejado con la fila; pruebas con dos empresas y dos empleados. Revisión independiente obligatoria. |
| Token de la reserva en el buzón (BZ-05) | Redactar con `link_token: null`; nunca leer `private.booking_tokens` desde las funciones nuevas; test de ausencia. |
| Exponer `last_error` o `to` | Devolver solo código mapeado y estado; test de claves del jsonb. |
| Enumeración por la función del cliente | `list_customer_notices` con la misma resolución y respuesta uniforme que `get_customer_booking`; `service_role` únicamente. |
| Datos personales nuevos | `salon_notices` no guarda nombre, email ni teléfono: el cliente se lee de `customers` al mostrar (así la anonimización lo oculta). Sin copia del texto (decisión 2). |
| XSS | El detalle se renderiza como texto React (no `dangerouslySetInnerHTML`); si se enseña el HTML del correo, solo escapado y sin enlace. Preferible mostrar el texto plano. |
| Cambio de nombre del salón reescribe avisos antiguos | Aceptado en la decisión 2; se anota en la pantalla de ayuda o en la documentación. |
| Historial limitado a 90 días | Aceptado; visible en pantalla. |
| Carga: contador en cada página del panel | Función barata con índice `(company_id, created_at)` en `salon_notices`; degradar si falla. |
| Producción compartida | Migración solo aditiva (sin `drop`), esquemas propios; aplicar el SQL traducido por el coordinador. |

## 5. Fuera de alcance

- Correo al salón por cada reserva nueva (decisión 3: solo buzón).
- Avisos al salón por cancelación o cambio hecho por el cliente (propuesta para T-18 o después).
- Responder, marcar por aviso individual, borrar o archivar avisos, búsqueda y filtros avanzados (basta paginación; un filtro por estado «fallidos» es opcional y no bloquea).
- Guardar copia del texto enviado; leer correos entrantes.
- Notificaciones push/PWA y en tiempo real (el contador se refresca al cargar la página).
- Logo, color y plantilla HTML del correo (T-16); dominio de Resend.
- Buzón global del cliente en `/account` (lista de todos sus avisos de todas sus reservas): se muestra por reserva, que es lo que pide BZ-04.
- Rediseño visual del panel (T-17).

## 6. Decisiones

Ninguna está en la sección 3 del plan 003: **no hay decisión del propietario pendiente**. Recomendaciones del planner, reversibles:

1. **Tabla propia `salon_notices` en lugar de un canal `inbox` en la cola.** Motivo: `claim_notifications` reclamaría esas filas y habría que modificar el despachador (riesgo en una pieza ya revisada).
2. **Leídos por usuario (`inbox_reads` con `read_at`), no por aviso.** Motivo: simple, barato y suficiente para el contador; owner y empleado no se pisan.
3. **Acceso por funciones, no ampliando la política `select` de `notification_outbox`.** Motivo: la tabla tiene columnas internas y el empleado no podría filtrar por reserva sin subconsulta; mantiene la política actual intacta.
4. **Reserva nueva = solo `source='public'` confirmada, sin reprogramaciones.** Motivo: es lo que pide la decisión 3; el propio salón no necesita aviso de lo que crea.
5. **El detalle muestra el texto plano redactado** (no el HTML del correo). Motivo: menor superficie de XSS; el HTML con identidad llega con T-16.
6. **El buzón del cliente va en la vista de la reserva** (token y cuenta) y no en una lista global. Motivo: BZ-04 lo cubre con un único componente.
7. **Orden con T-17 y T-16:** T-15 puede ir en paralelo con T-17 si el coordinador reparte `dashboard/layout.tsx` y `messages/*.json` (ver 3.2); T-16 debería esperar a T-15 si va a cambiar `compose.ts`.

## 7. Reparto sugerido

1. db-architect: migración + `22_inbox.test.sql` (criterios 1-5, 8, 9, 13-15, 17). Sale primero; el coordinador hace `supabase db reset` y pgTAP.
2. implementer: `rpc.ts`, `inbox.ts`, pantallas y componente (criterios 6, 7, 10-12, 16) cuando la migración esté integrada.
3. frontend-designer: maqueta y textos de/en/es del buzón y del contador (puede trabajar en paralelo con db-architect; no toca SQL).
4. reviewer fresco: criterios 3, 5, 10, 11, 13 y la migración traducida.
