# SPEC-001: ReservaFácil v1

**Estado:** Approved por el propietario el 2026-11-06, con los cambios de la sección 0.
**Fecha:** 2026-11-06

## 0. Cambios de la aprobación (2026-11-06)

- D-1, D-2 y D-3 aprobadas tal como estaban recomendadas.
- Aprobados los huecos de 15 minutos y los límites de REQ-028.
- La cancelación del cliente pasa de 24 h a **12 h** antes (matriz 4.1, REQ-014 y REQ-015).
- Nuevo REQ-033: el cliente modifica la fecha de su reserva en un solo paso, hasta 12 h antes.
- Aprobada D-4: horizonte de reserva de 60 días, configurable por empresa entre 7 y 180 (Puerta 2, 2026-11-06).
- Alcance aprobado de REQ-033: el cliente puede cambiar día, hora y empleado, no el servicio, y solo él (el personal no lo usa).
- Nuevo REQ-034: calendario visual que muestra solo días con huecos libres, al reservar y al modificar.
- Para una fase posterior: reglas de cancelación distintas para clientes habituales y nuevos (sección 9).

## 1. Objetivo

Permitir que varias peluquerías gestionen sus reservas en una misma plataforma, con los datos de cada una aislados, y que sus clientes reserven, modifiquen y cancelen desde el móvil o el ordenador.

## 2. Alcance

**Dentro:** login, servicios, calendario de empleados, reservas, modificación de fecha por el cliente, cancelaciones, calendario visual de días libres, SMS de confirmación y recordatorio, DE/EN/ES y PWA instalable.

**Fuera:** pagos, app nativa, notificaciones push, cambio de servicio en una reserva existente (se cancela y se reserva de nuevo), panel de administración de la plataforma y reglas por tipo de cliente (sección 9).

## 3. Glosario

- **Empresa:** una peluquería dentro de la plataforma.
- **platform_admin:** Vidal, operador de la plataforma. Actúa solo con comandos de servidor, sin interfaz.
- **owner:** propietario de una peluquería.
- **Hueco:** inicio posible para un servicio con un empleado, en pasos de 15 minutos desde el inicio de cada tramo de horario.
- **Reserva activa:** reserva en estado `confirmed`.
- **Límite de cambios:** 12 h antes del inicio de la reserva, comparado en tiempo absoluto en el servidor. Hasta ese momento el cliente puede cancelar o modificar.
- **Horizonte de reserva:** número de días hacia delante en los que se ofrecen huecos (D-4).

## 4. Decisiones

| ID | Decisión | Estado |
|---|---|---|
| D-1 | ¿Cómo se da de alta una peluquería? | **Aprobada:** por invitación de Vidal. Evita abusos y costes de SMS mientras no hay pagos. |
| D-2 | ¿La cuenta del cliente sirve para todas las peluquerías? | **Aprobada:** una cuenta global, y cada peluquería ve solo a sus propios clientes. |
| D-3 | ¿Cuándo se envía el recordatorio? | **Aprobada:** 48 h antes. Llega con margen para cancelar o modificar antes del límite de 12 h. |
| D-4 | ¿Hasta cuántos días hacia delante se puede reservar? | **Aprobada (2026-11-06):** 60 días por defecto, configurable por empresa entre 7 y 180. REQ-034 la usa para acotar el calendario. |

Los requisitos están redactados con estas decisiones. Si cambia una decisión, cambia el requisito indicado.

## 4.1 Matriz de permisos

| Acción | owner | employee | cliente con cuenta | enlace de reserva | anónimo |
|---|---|---|---|---|---|
| Ver perfil público, servicios activos y huecos | Sí | Sí | Sí | Sí | Sí |
| Crear reserva pública | Sí | Sí | Sí | Sí | Sí |
| Ver reservas | Empresa | Propias | Propias | Solo la suya | No |
| Crear reserva interna | Cualquier empleado | Para sí | No | No | No |
| Cancelar con 12 h o más | Sí | Propias | Propias | Solo la suya | No |
| Cancelar con menos de 12 h | Sí | Propias | No | No | No |
| Modificar fecha con 12 h o más (REQ-033) | No en v1 | No en v1 | Propias | Solo la suya | No |
| Modificar fecha con menos de 12 h | No | No | No | No | No |
| Gestionar servicios y empleados | Sí | No | No | No | No |
| Gestionar horarios y ausencias | Todos | Los suyos | No | No | No |
| Ver datos de clientes | Empresa | Sus citas | Los suyos | Los de su reserva | No |

Cliente, enlace y anónimo nunca escriben directamente en las tablas de reservas. Usan funciones de servidor acotadas que devuelven solo huecos libres, sin datos de otras reservas ni ausencias, y aplican las reglas de negocio en el servidor. Una función con privilegios elevados debe validar empresa, token y permisos antes de actuar.

En la v1 el personal no usa la modificación de REQ-033: cancela (REQ-016) y crea una reserva interna (REQ-013).

## 5. Requisitos funcionales

### Empresas y acceso

**REQ-001 Alta por invitación (D-1).** WHEN `platform_admin` genera una invitación con un comando de servidor, THE system SHALL permitir crear una sola empresa y su cuenta de propietario.
- Criterios: la invitación caduca a los 7 días y es de un solo uso.
- Casos límite: una invitación caducada, usada o manipulada se rechaza sin crear datos; un slug duplicado pide otro.
- Validación: integración.

**REQ-002 Invitar empleados.** WHEN un `owner` invita a un empleado, THE system SHALL vincularlo solo a esa empresa con el rol `employee`.
- Criterios: el empleado aparece en la empresa al aceptar; la invitación caduca a los 7 días.
- Casos límite: un email ya registrado se vincula al aceptar; una invitación de otra empresa no da acceso.
- Seguridad: solo el `owner` invita.
- Validación: integración y RLS.

**REQ-003 Login de personal.** WHEN un `owner` o empleado introduce credenciales válidas, THE system SHALL abrir una sesión y mostrar el calendario de su empresa.
- Criterios: credenciales inválidas muestran un error genérico que no revela si el email existe.
- Casos límite: un usuario sin empresa ve un aviso y ningún dato; una sesión caducada vuelve al login.
- Validación: E2E.

**REQ-004 Cuenta de cliente (D-2).** WHERE un cliente crea una cuenta, THE system SHALL permitirle ver, modificar (REQ-033) y cancelar sus reservas en cualquier peluquería.
- Criterios: las reservas se muestran con empresa, servicio, empleado, fecha y hora.
- Casos límite: email ya usado en una reserva con enlace; se vincula solo tras verificar el email.
- Seguridad: una empresa solo ve los datos de sus propios clientes.
- Validación: E2E y RLS.

**REQ-005 Reserva con enlace.** WHEN un cliente sin cuenta reserva, THE system SHALL enviarle por email un enlace personal para ver, modificar (REQ-033) y cancelar esa reserva.
- Criterios: el enlace da acceso solo a esa reserva y caduca cuando termina la cita. Tras una modificación, el mismo enlace pasa a apuntar a la reserva nueva y caduca cuando termina la nueva cita.
- Casos límite: enlace caducado, manipulado o reenviado tras la cita.
- Seguridad: token aleatorio de al menos 256 bits, guardado solo como hash.
- Validación: integración y E2E.

### Servicios y calendario

**REQ-006 Servicios.** THE system SHALL permitir al propietario crear, editar y desactivar servicios con nombre, duración en minutos y precio informativo en CHF.
- Criterios: un servicio desactivado no admite reservas nuevas y conserva las existentes. Editar la duración no cambia reservas existentes. El precio es opcional y no implica cobro.
- Casos límite: se rechaza una duración nula, negativa, superior a 8 h o no múltiplo de 15.
- Validación: unitaria e integración.

**REQ-007 Servicios por empleado.** THE system SHALL permitir al propietario indicar qué empleados realizan cada servicio.
- Criterios: un servicio solo muestra huecos de sus empleados asignados.
- Casos límite: un servicio sin empleados no aparece en la página pública.
- Validación: integración.

**REQ-008 Horarios y ausencias.** THE system SHALL guardar el horario semanal de cada empleado y sus ausencias.
- Criterios: el propietario gestiona los de todos; un empleado, solo los suyos.
- Casos límite: tramos solapados; los solapes se rechazan; una ausencia sobre una reserva activa avisa a quien la registra y no la cancela sola.
- Validación: integración.

**REQ-009 Disponibilidad.** WHEN un cliente elige servicio, fecha y opcionalmente empleado, THE system SHALL mostrar solo huecos en los que el servicio cabe entero.
- Criterios: se excluyen ausencias, reservas activas, horas pasadas y días fuera del horizonte de reserva (D-4). Horarios interpretados en Europe/Zurich.
- Casos límite: la hora local inexistente de marzo no ofrece huecos; la hora repetida de octubre solo se ofrece una vez, en su primera aparición; un servicio puede terminar justo al cierre; con «cualquier empleado» se muestra un hueco si hay al menos uno libre.
- Validación: unitaria con fechas fijas.

**REQ-010 Calendario interno.** THE system SHALL mostrar al propietario el calendario de todos los empleados y al empleado solo el suyo.
- Criterios: vistas de día y semana sin scroll horizontal de página a 375 px.
- Validación: E2E.

### Reservas

**REQ-011 Crear reserva.** WHEN un cliente confirma un hueco libre, THE system SHALL crear una reserva activa y mostrar su confirmación.
- Criterios: se piden nombre, email y teléfono opcional. La reserva guarda inicio y fin en UTC, calculados al crearla. Con «cualquier empleado», el servidor asigna al primero libre según un orden estable. El servidor revalida todas las reglas de REQ-009, que el servicio esté activo y que el empleado lo realice.
- Casos límite: si el hueco se ocupa entre la consulta y la confirmación, se ofrece elegir otro; una petición forzada con servicio, empleado o empresa incoherentes, en el pasado o fuera de horario se rechaza.
- Seguridad: claves foráneas compuestas con `company_id` impiden mezclar empresas.
- Validación: E2E.

**REQ-012 Sin reservas dobles.** IF dos reservas activas solapan en el mismo empleado, THEN THE system SHALL rechazar la segunda en base de datos.
- Criterios: con 20 peticiones simultáneas al mismo empleado y hueco se crea exactamente una reserva. Con «cualquier empleado», no más que empleados libres, cada una con un empleado distinto.
- Casos límite: los rangos son `[inicio, fin)`, así que las reservas contiguas se permiten; un hueco cancelado vuelve a estar libre.
- Validación: integración contra PostgreSQL real.

**REQ-013 Reserva interna.** WHEN un `owner` o empleado registra una reserva por teléfono o en persona, THE system SHALL aplicarle las mismas reglas de REQ-011 y REQ-012.
- Criterios: nombre obligatorio; email y teléfono opcionales. El consentimiento de SMS se registra como declarado por el personal, con actor y fecha. Sin email no hay enlace y la cancelación pasa por la peluquería. Un empleado solo crea reservas para sí mismo; el `owner`, para cualquiera.
- Validación: integración.

**REQ-014 Cancelación del cliente.** WHEN el cliente cancela con 12 h o más de antelación, THE system SHALL cancelar la reserva y liberar el hueco.
- Criterios: el límite se compara en tiempo absoluto en el servidor. Con exactamente 12 h se permite.
- Casos límite: cancelar una reserva ya cancelada no cambia nada y no reenvía avisos.
- Validación: unitaria con reloj fijo y E2E.

**REQ-015 Cancelación tardía.** IF faltan menos de 12 h, THEN THE system SHALL rechazar la cancelación y la modificación del cliente y mostrar el contacto de la peluquería.
- Criterios: el rechazo se aplica en el servidor aunque se fuerce la petición. Una reserva creada con menos de 12 h se permite, con un aviso previo de que no podrá cancelarse ni modificarse online.
- Validación: integración.

**REQ-016 Cancelación del salón.** WHEN un `owner` o el empleado asignado cancela una reserva, THE system SHALL cancelarla sin límite de tiempo y avisar al cliente.
- Criterios: queda registrado quién canceló. El aviso va por email y, con consentimiento, por SMS. Sin ningún canal, el salón ve que debe avisar en persona.
- Validación: integración.

### Notificaciones

**REQ-017 SMS de confirmación.** WHEN se crea una reserva con teléfono y consentimiento, THE system SHALL enviar un SMS de confirmación en el idioma del cliente.
- Criterios: el fallo del SMS no anula la reserva y queda registrado.
- Casos límite: teléfono inválido; reintento sin duplicar el envío.
- Validación: integración con proveedor simulado.

**REQ-018 SMS de recordatorio (D-3).** WHEN una tarea programada cada 15 minutos encuentra una reserva activa con teléfono, consentimiento y `ahora >= inicio - 48 h`, THE system SHALL enviar un único recordatorio.
- Criterios: una clave única por reserva impide duplicados. Una reserva creada con menos de 48 h no recibe recordatorio; una cancelada tampoco.
- Validación: integración con reloj fijo.

**REQ-019 SMS simulados.** WHILE `SMS_PROVIDER=simulated`, THE system SHALL guardar los mensajes localmente sin llamar a ninguna red ni generar coste.
- Criterios: los mensajes pueden inspeccionarse en las pruebas.
- Seguridad: el proveedor real exige `SMS_REAL_ENABLED=true`, que solo se configura con autorización de Vidal. Ningún `owner` puede activarlo. Sin esa variable, nunca se contacta con un proveedor.
- Validación: unitaria y prueba que bloquea la red.

**REQ-020 Email.** WHEN se crea, modifica o cancela una reserva, THE system SHALL enviar un email al cliente en su idioma.
- Criterios: en local se captura en el buzón de Supabase. Sin envíos reales.
- Validación: integración.

**REQ-021 Consentimiento de SMS.** WHERE el cliente facilita su teléfono, THE system SHALL pedir un consentimiento específico y permitir retirarlo.
- Criterios: sin consentimiento no se envían SMS y la reserva sigue siendo válida. El consentimiento vale por empresa y se retira desde la cuenta o desde el enlace de la reserva.
- Validación: integración.

### Idiomas y móvil

**REQ-022 Idiomas.** THE system SHALL ofrecer toda la interfaz, los emails y los SMS en DE, EN y ES, con DE por defecto.
- Criterios: las tres traducciones tienen las mismas claves. Fechas como `06.11.2026` y horas en 24 h.
- Validación: prueba de paridad de claves y E2E.

**REQ-023 PWA.** THE system SHALL poder instalarse como aplicación en móvil y escritorio.
- Criterios: manifest válido, iconos y service worker registrado. Sin conexión muestra una página clara y no finge reservas.
- Validación: E2E con Playwright.

### Gestión de personal y perfil público

**REQ-030 Baja de empleado.** WHEN un `owner` da de baja a un empleado, THE system SHALL revocar su acceso de inmediato y mantener sus reservas futuras visibles para reasignarlas o cancelarlas.
- Criterios: su sesión deja de leer datos de la empresa en la siguiente petición. Dejar de ofrecer sus huecos es inmediato. No se puede dar de baja al único `owner`.
- Validación: integración y RLS.

**REQ-031 Acceso de cliente.** THE system SHALL permitir a un cliente registrarse, verificar su email, iniciar sesión y recuperar su contraseña.
- Criterios: los mensajes no revelan si un email existe.
- Validación: E2E con el buzón local.

**REQ-032 Perfil público.** THE system SHALL mostrar en `/{locale}/{slug}` el nombre, dirección, teléfono y servicios activos de cada empresa, editables por su `owner`.
- Criterios: un slug inexistente devuelve 404. REQ-015 muestra este contacto.
- Validación: E2E.

### Modificación y calendario del cliente

**REQ-033 Modificar fecha.** WHEN un cliente con cuenta o con enlace elige un hueco nuevo para su reserva activa con 12 h o más de antelación respecto a la reserva actual, THE system SHALL moverla en un solo paso.
- Criterios: el cliente elige día (REQ-034) y hueco para el mismo servicio, con el mismo empleado o con otro que lo realice. La operación es atómica en el servidor: la reserva antigua sigue activa hasta que la nueva queda confirmada; si la nueva no se puede crear, la antigua queda exactamente como estaba. La reserva nueva cumple todas las reglas de REQ-009, REQ-011 y REQ-012. La antigua pasa al estado `rescheduled` con referencia a la nueva y su hueco se libera en la misma transacción. El hueco nuevo puede solapar con el de la propia reserva antigua. Una modificación no cuenta como reserva nueva en los límites de REQ-028. Se envía un email de modificación (REQ-020) y, con consentimiento, un SMS; el recordatorio de REQ-018 se calcula sobre la reserva nueva.
- Casos límite: si el hueco se ocupa entre la consulta y la confirmación, se ofrece elegir otro y la reserva antigua se mantiene; con menos de 12 h se rechaza y se muestra el contacto (REQ-015); una reserva cancelada o ya modificada no se puede modificar; dos modificaciones simultáneas de la misma reserva producen como mucho una reserva nueva; un hueco nuevo a menos de 12 h se permite con el aviso de REQ-015; elegir el mismo hueco no cambia nada.
- Seguridad: solo el titular de la cuenta o del enlace; se revalidan empresa, servicio y empleado en el servidor.
- Validación: unitaria con reloj fijo, integración contra PostgreSQL real (concurrencia) y E2E.

**REQ-034 Calendario de días libres.** WHEN un cliente reserva (REQ-011) o modifica (REQ-033), THE system SHALL mostrar un calendario mensual en el que solo se pueden elegir los días con al menos un hueco libre para el servicio y el empleado elegidos.
- Criterios: los días sin huecos, pasados o fuera del horizonte de reserva (D-4) aparecen deshabilitados y no se pueden elegir. La disponibilidad por día sale del mismo cálculo que REQ-009, sin exponer datos de reservas ni ausencias. Se navega por meses dentro del horizonte. Semana empezando en lunes y nombres en el idioma activo. Usable con teclado y lector de pantalla (NFR-001) y sin scroll horizontal a 375 px (NFR-002).
- Casos límite: un día que se llena tras cargar el calendario se rechaza al elegir hueco y el calendario se refresca; un mes sin días libres lo indica con un mensaje y permite pasar al siguiente; días con cambio de hora calculados en Europe/Zurich.
- Validación: unitaria del cálculo por día con fechas fijas, E2E y axe.

## 6. Seguridad y datos

**REQ-024 Aislamiento.** THE system SHALL impedir, mediante RLS, que una empresa lea o modifique datos de otra.
- Criterios: toda tabla con datos de usuario o empresa activa y fuerza RLS; cada una tiene pruebas de permitir y denegar con dos empresas.
- Validación: pruebas RLS contra PostgreSQL real.

**REQ-025 Permisos por rol.** THE system SHALL comprobar los permisos en el servidor para propietario, empleado, cliente y anónimo.
- Criterios: una prueba por cada celda de la matriz 4.1.
- Validación: integración.

**REQ-026 Validación.** IF una entrada no cumple su esquema Zod, THEN THE system SHALL rechazarla sin cambiar datos y sin exponer detalles internos.
- Validación: unitaria.

**REQ-027 Auditoría.** WHEN se crea, modifica o cancela una reserva o cambia un rol, THE system SHALL registrar un identificador opaco del actor, fecha, acción y empresa en un registro de solo inserción.
- Criterios: el registro no guarda datos personales. `REVOKE` y un trigger bloquean `UPDATE` y `DELETE`, también con service role.
- Validación: integración contra PostgreSQL real.

**REQ-028 Límites de uso.** IF se supera un límite por IP, email, teléfono o empresa, THEN THE system SHALL rechazar temporalmente la petición.
- Criterios: máximo 10 reservas por IP y hora, 3 reservas activas por email o teléfono en cada empresa, 3 SMS por teléfono y día, y 200 SMS por empresa y día. Ajustables por configuración.
- Validación: integración.

**REQ-029 Derechos sobre los datos.** THE system SHALL permitir exportar y eliminar los datos personales de un cliente de una empresa.
- Criterios: la eliminación anonimiza las reservas históricas y hace irresoluble el identificador de auditoría, que queda intacto. El plazo de retención se fija en un ADR.
- Validación: integración.

## 7. Requisitos no funcionales

**NFR-001 Accesibilidad.** Flujos de reserva y cancelación conformes con WCAG 2.1 AA, con teclado y foco visible. Validación: axe en Playwright y recorrido con teclado.

**NFR-002 Responsive.** Sin scroll horizontal desde 375 px. Validación: Playwright a 375 px.

**NFR-003 Rendimiento.** En la página pública, con Lighthouse móvil por defecto sobre la build de producción: 95 o más en Performance, Accessibility, Best Practices y SEO, LCP inferior a 2,5 s y CLS inferior a 0,05.

**NFR-004 Errores.** Toda acción fallida muestra un mensaje traducido y una forma de continuar. Validación: E2E de los fallos de reserva y cancelación.

## 8. Antes de producción

No bloquea la construcción local, pero sí el despliegue:

- Elegir proveedor real de SMS y email, con su coste y país.
- Decidir región y proyecto de Supabase y la región de Vercel. El estándar pide consentimiento explícito si los datos salen de Suiza.
- Revisión legal de textos de privacidad y consentimiento. Esta especificación no certifica el cumplimiento de la nDSG.
- Repetir y verificar en el proyecto real de Supabase la configuración de Auth que en local está en `supabase/config.toml` (ADR-0004): confirmación de email activada, longitud mínima de contraseña de 10, límites de correos y de registros **a valores de producción** (los de local están subidos para las pruebas), URLs de redirección permitidas solo para el dominio real, plantillas de correo de `supabase/templates` y proveedor SMTP.
- Comprobar en el servicio real si la API pública de Auth distingue cuentas existentes (registro, OTP y tiempo de recuperación) y si ejecutar una función sin permiso tumba el servidor, como ocurre por SQL directo en la imagen local.
- Decidir si la confirmación de cuenta y la recuperación pasan a una página intermedia con botón (los escáneres de enlaces pueden agotar el token), y añadir una CSP completa con nonces.
- Fijar `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` si hay varias instancias.
- Elegir el despliegue y su proxy de confianza y fijar `TRUSTED_PROXY_HOPS`: sin eso el límite por IP (REQ-028) no protege y todas las peticiones sin cabecera comparten un cupo (ADR-0006).
- Elegir el planificador que llame a `/api/jobs/dispatch` (por ejemplo Vercel Cron, con `CRON_SECRET` o `JOBS_SECRET`): `pg_cron` solo encola los recordatorios y, sin él, no salen solos (ADR-0007).
- Verificar el teléfono antes de enviar SMS reales (hoy cualquiera puede escribir el teléfono de otra persona y marcar la casilla) y revisión legal del texto del consentimiento. Elegir un proveedor de SMS (la integración real no existe; `SMS_REAL_ENABLED=true` solo con autorización expresa).
- Ampliar la lista de slugs reservados con las rutas nuevas (por ejemplo `offline`, `manifest`) antes de publicar la PWA (T-09).
- Confirmar los plazos de retención (24 meses para fichas de cliente, 90 días para avisos cerrados; ADR-0008) y la interpretación de REQ-029 (el owner y el propio cliente con cuenta). Revisión legal de ambos. Las copias de seguridad del proveedor no están cubiertas por la anonimización: Unknown hasta elegir proveedor.
- Decidir si la retención debe tener en cuenta la actividad de la cuenta (hoy una cuenta sin reservas en 24 meses se desliga de su ficha) y si la exportación pasa de GET a POST.
- Decidir si cancelar y reasignar piden confirmación (hoy son un clic) y comprobar con datos reales el recorte a 500 reservas del calendario.
- Seguridad (revisión independiente de T-10): añadir `Strict-Transport-Security` y una CSP completa con nonces cuando se elija el despliegue (R-11); activar `secure_password_change` de Auth o pedir la contraseña actual para cambiarla fuera de un enlace de recuperación (R-04); repetir la comprobación de que Next valida el origen de las Server Actions detrás del proxy elegido y fijar `serverActions.allowedOrigins` si hace falta (R-14).
- **Bloquea el email real:** no hay tope de emails por destinatario y día (R-03): reservar y cancelar con el email de un tercero envía correos a ese tercero al ritmo del límite por IP. Añadir el tope (con HMAC) antes de configurar un proveedor de email real.
- **Recuperación de contraseña:** abrir el enlace de recuperación de otra persona deja la sesión de esa cuenta en el navegador (login CSRF; la confirmación de cuenta ya no abre sesión). La pantalla muestra la cuenta que se va a cambiar; ligar el enlace al navegador que lo pidió (cookie de un solo uso o PKCE) queda propuesto y haría que el enlace no sirva desde otro dispositivo (R-02).
- Rendimiento: repetir Lighthouse móvil en una máquina sin carga y en el entorno elegido; en el entorno de desarrollo las medianas de Performance variaron entre 0,90 y 0,96 (NFR-003).
- Instalar la PWA en un Android y un iPhone reales y comprobar el comportamiento sin conexión (REQ-023).

## 9. Fase posterior

Fuera de la v1, apuntado para planificar después:

- Reglas de cancelación distintas para clientes habituales y nuevos, por ejemplo límites de antelación o número de cancelaciones diferentes. Requiere definir qué es un cliente habitual y revisar REQ-014, REQ-015, REQ-033 y la matriz 4.1.

© VIDAL ECOSYSTEM
