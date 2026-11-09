# ADR-0007: Avisos por cola (email y SMS)

**Estado:** propuesto el 2026-11-08 en T-08, pendiente de confirmación del propietario.

## Contexto

T-08 envía los avisos de la reserva (REQ-017 a REQ-021, REQ-016): confirmación, cambio, cancelación y recordatorio de 48 h, por email y por SMS. La constitución exige que no haya costes ni envíos reales sin autorización (principio 9), y una reserva nunca debe fallar o deshacerse por un fallo de envío.

## Decisiones

1. **Cola en la misma transacción.** Un trigger sobre `bookings` escribe el aviso en `notification_outbox` con la reserva: confirmación al crear, «cambio» al crear una reserva encadenada (modificar o reasignar), cancelación al cancelar. Una reserva confirmada nunca pierde su aviso y un fallo de envío nunca la deshace. La clave de idempotencia (`tipo:reserva:canal`, `reminder:reserva`) impide duplicados.
2. **Canales.** Email si el cliente tiene; SMS solo con teléfono **y** consentimiento. Sin ningún canal no se encola nada y el panel dice que hay que avisar en persona (REQ-016). El recordatorio es solo por SMS. Un cliente anonimizado no recibe nada.
3. **Todo se vuelve a comprobar al enviar** (`claim_notifications`): reserva todavía vigente y del estado que corresponde al tipo de aviso, cita sin terminar, contacto actual, consentimiento actual y límites de SMS. Si ya no procede, el aviso se marca `skipped` con su motivo; no se envía «por si acaso».
4. **El despachador es la aplicación.** Reclama los avisos (bloqueo único, `for update skip locked`), los envía y marca el resultado (`complete_notification`). Un fallo se reintenta con espera creciente (5 minutos por intento) hasta 5 intentos; un teléfono inválido o un proveedor bloqueado falla a la primera. Un aviso reclamado que no se completa vuelve a estar disponible a los 10 minutos; pasados 5 intentos queda fallido. La entrega es «al menos una vez». Solo se guarda un código como motivo del fallo, nunca el mensaje del servidor (podría llevar datos personales).
5. **Quién llama al despachador.** Tras cada acción que encola avisos se pide un envío inmediato (`after()` de Next: se ejecuta después de responder y nunca falla). Además, `/api/jobs/dispatch` (GET o POST con `Authorization: Bearer <secreto>`, `JOBS_SECRET` o `CRON_SECRET` de al menos 32 caracteres; sin ellos, 404) lo ejecuta periódicamente. `pg_cron` solo **encola** los recordatorios cada 15 minutos (`private.enqueue_reminders`) y purga cada día los intentos de límite y los enlaces caducados; no envía nada. **Hace falta un planificador externo que llame al despachador** (por ejemplo Vercel Cron): sin él, los recordatorios no salen solos. Es **Unknown** hasta elegir el despliegue y bloquea la puerta 3.
6. **SMS simulados (REQ-019).** El único proveedor es `simulated`: guarda el mensaje en `private.sms_simulated`, sin red ni coste. Un proveedor real exige `SMS_REAL_ENABLED=true` (solo con autorización expresa de Vidal) y, además, una integración que hoy **no existe**: con la variable activada sigue bloqueado. Ningún propietario puede activarlo (es una variable de entorno del servidor). El email sigue la guardia de T-05 (servidor local, o `EMAIL_REAL_ENABLED=true`).
7. **Un enlace personal por mensaje.** De los enlaces solo se guarda el hash, así que el despachador pide uno **nuevo** al enviar cada email de una reserva vigente (la cancelación no lleva enlace; el SMS tampoco). `booking_tokens` admite varios enlaces por reserva y todos pasan a la reserva nueva al modificar o reasignar. Un aviso cuya cita ya ha terminado no se envía.
8. **Consentimiento (REQ-021).** Se pide con una casilla específica que menciona confirmación, cambios, cancelación y recordatorio. Es **de un teléfono**: si una cuenta cambia de teléfono, el consentimiento del anterior no pasa al nuevo. Se retira desde el enlace de la reserva o desde la cuenta, vale por empresa (esa ficha y las demás de la misma empresa con el mismo teléfono) y los SMS ya encolados se descartan al enviar.
9. **Límites de SMS (REQ-028).** 3 por teléfono y día y 200 por empresa y día (ajustables). Un envío que falla devuelve su cupo; una **cancelación no se descarta por el límite** (avisa de un cambio en una reserva que ya existe), pero sí cuenta.
10. **Confirmación al cancelar y reasignar en el panel** (decisión del propietario del 2026-11-07, ADR-0005): ambas piden un paso de confirmación (por GET, solo para reservas que la pantalla muestra) y la pantalla dice por qué canales se avisa al cliente.

## Alternativas descartadas

- **Guardar el enlace en la cola:** rompe la decisión de guardar solo el hash.
- **Que `pg_cron` envíe (con `pg_net`):** acopla la base de datos a la URL de la aplicación y a la red; hoy el envío es una responsabilidad de la aplicación.
- **Enviar dentro de la acción de reservar:** un fallo del correo o del SMS afectaría a la reserva.

## Limitaciones conocidas

- **El consentimiento no se verifica** (A-03 de la revisión): cualquiera puede escribir el teléfono de otra persona y marcar la casilla, y esa persona recibiría SMS (hoy simulados) y gastaría su cupo de 3 al día. Antes de activar SMS reales hay que verificar el teléfono (código por SMS o doble confirmación). **Bloquea la puerta 3.**
- **No hay lista de bajas** (A-08): retirar el consentimiento apaga las fichas actuales, pero un salón puede declarar el consentimiento «de palabra» en una reserva nueva con el mismo teléfono. Proposed: guardar la baja por (empresa, teléfono) y comprobarla al encolar y al enviar.
- **Hash del teléfono sin sal** en los intentos de límite (A-09); solo la lee la base de datos. Proposed: HMAC con un secreto del servidor.
- **Retención y anonimización (REQ-029, T-09):** `private.sms_simulated`, `notification_outbox` y `booking_tokens` guardan teléfono, texto o enlaces y deberán cubrirse. El plan decía «sin políticas» para la cola; el propietario puede leer los avisos de su salón (solo lectura, sin datos personales en el código de error).
- El mensaje del panel («se avisa por correo + SMS») se calcula con el estado actual del cliente, no con lo encolado.
- Un SMS se corta a 320 caracteres.
- **Revisión legal del texto del consentimiento: Pending** (la especificación no certifica el cumplimiento de la nDSG).

## Cambios tras la revisión de seguridad de T-10

- **R-01:** las cancelaciones están exentas del tope de SMS (decisión 9) porque avisan de un cambio en una reserva que ya existe y se suponía que cancela el salón. Reservando con el teléfono de un tercero y cancelando con el enlace se podían enviar SMS sin tope. Ahora **una cancelación hecha por el propio cliente no envía SMS** (ya lo ve en pantalla); la del salón sí, sin tope. El email de cancelación se mantiene (REQ-020).
- **R-03 (declarado, bloquea el email real):** no hay tope de emails por destinatario y día. Hoy los correos van al buzón local; antes de un proveedor real hay que añadirlo.
