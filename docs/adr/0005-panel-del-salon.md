# ADR-0005: Panel del salón

**Estado:** aceptado por el propietario el 2026-11-07, con un cambio pendiente: confirmación al cancelar y reasignar (ver docs/qa/aprobaciones.md).

## Contexto

T-06 añade las pantallas con las que el salón trabaja cada día: servicios, horarios y ausencias, calendario, reserva por teléfono, cancelación, reasignación de reservas y perfil público. La base de datos ya imponía las reglas (T-02 a T-04); aquí se decide cómo las usa la aplicación y qué falta en la base.

## Decisiones

1. **Escrituras directas bajo RLS donde ya hay política; función solo donde hace falta.** Servicios, asignaciones, horarios, ausencias y perfil se escriben con la sesión del usuario sobre las tablas (RLS decide quién). Reservas y auditoría siguen sin escritura directa: cancelar, reservar y reasignar pasan por funciones.
2. **Un UPDATE o DELETE bloqueado por RLS no da error: da 0 filas.** Cada escritura pide las filas afectadas (`.select('id')`) y trata «ninguna» como «no encontrado». Nunca se muestra «guardado» sin comprobarlo. Las pruebas E2E fuerzan identificadores ajenos y miran la base de datos.
3. **Nada del formulario se da por bueno.** `requireMembership` se llama en cada página y en cada acción; la empresa es la de la sesión, no la del formulario. Un empleado solo gestiona su ficha; el calendario del empleado filtra por su `employee_id` de forma explícita (la política de lectura también deja ver como cliente las reservas propias en el mismo salón, y no deben salir en el calendario de trabajo).
4. **Reasignar una reserva encadena, no actualiza en sitio** (`reassign_booking`, solo owner). Un trigger de T-03 hace inmutables el empleado y la hora de una reserva. Se hace como la modificación del cliente: la antigua pasa a `rescheduled`, nace una nueva con el mismo cliente, servicio, hora y origen, y el enlace del cliente pasa a la nueva. Se valida con las mismas reglas que una reserva nueva, pero con la **duración real de la reserva** y **sin exigir que el servicio siga activo** (REQ-006: las reservas existentes se conservan). Una reserva ya empezada, cancelada o pasada no se reasigna. Se serializa por empleado con el mismo bloqueo que las reservas nuevas y un deadlock devuelve `slot_taken`.
5. **Horas de Zúrich sin librería externa** (`src/lib/zurich.ts`, con `Intl`). La hora que no existe en marzo se rechaza y la repetida de octubre se interpreta como su primera aparición, igual que el servidor. Un día dura 23 o 25 horas en los cambios de hora; las semanas se calculan con medianoches locales. Nunca se convierte hora local a UTC en el navegador.
6. **La reserva por teléfono elige un hueco que ofrece el servidor** (`available_slots`); la pantalla no construye una hora propia, y al confirmar el servidor lo revalida todo. Un empleado solo reserva para sí.
7. **Perfil público por servidor** (`get_public_profile`, solo `service_role`, como el resto de lo público: la aplicación no entrega la clave anónima al navegador). Devuelve nombre, dirección, teléfono y los servicios activos que alguien puede realizar. Ningún identificador de empresa o empleado sale en el HTML. La página se genera en cada petición (`force-dynamic`).
8. **El horizonte de reserva no se edita desde la aplicación** (D-4: 60 días). La acción solo actualiza nombre, dirección y teléfono.
9. **El calendario son listas por día** (día, semana, próximas), no una cuadrícula: así no hay desbordamiento horizontal a 375 px. Se ordena en el servidor y se recorta a 500 reservas con un aviso explícito; los clientes se piden en trozos de 100.
10. **Un fallo de lectura se dice.** Si una consulta falla, la pantalla avisa en lugar de mostrar «no hay reservas»; si falla la comprobación de reservas afectadas por una ausencia, se avisa de que no se pudo comprobar.
11. **Al iniciar sesión, el personal llega al calendario** (REQ-003).

## Alternativas descartadas

- **Actualizar `employee_id` en sitio al reasignar:** exigiría relajar el trigger de inmutabilidad, que protege todas las demás vías.
- **Una librería de zonas horarias:** una dependencia más para una sola zona; el servidor ya impone las reglas y las pruebas cubren los dos cambios de hora de 2026 y 2031.
- **Cuadrícula semanal de siete columnas:** desborda a 375 px.

## Limitaciones conocidas

- **Avisar al cliente (REQ-016, y el enlace de REQ-013) no está hecho:** no se envía nada hasta T-08. La pantalla de cancelación pide al salón avisar en persona y muestra el contacto del cliente. Una reserva interna con email crea su enlace, pero nadie lo envía todavía.
- La auditoría de `booking.reassigned` apunta a la reserva nueva; el empleado de origen y de destino se deducen de la cadena (`rescheduled_from_id`), no se guardan en la auditoría.
- Cancelar y reasignar son un solo clic, sin paso de confirmación.
- Un usuario con dos empresas solo ve la primera (la más antigua); elegir empresa queda para otra tarea.
- La lista de slugs reservados es estática: antes de T-09 (PWA) hay que ampliarla con las rutas que se añadan (`offline`, `manifest`…).
