# ADR-0008: Retención y derechos sobre los datos

**Estado:** propuesto el 2026-11-08 en T-09, pendiente de confirmación del propietario. **Los plazos de retención son una propuesta tuya por confirmar** (constitución 6: datos mínimos, retención en un ADR); no los fija una norma que yo haya verificado. Revisión legal: Pending (esta especificación no certifica el cumplimiento de la nDSG).

## Contexto

REQ-029 pide poder exportar y eliminar los datos personales de un cliente de una empresa, anonimizando las reservas históricas y haciendo irresoluble el identificador de auditoría, que queda intacto. La constitución pide que la retención se fije en un ADR. Los datos personales que guarda la aplicación están en `customers` (nombre, email, teléfono, idioma, consentimiento de SMS, cuenta asociada) y, derivados, en los avisos y SMS simulados, en los enlaces personales y en la referencia opaca de actor.

## Decisiones

1. **«Persona» = las fichas de una empresa con la misma cuenta o el mismo email (sin distinguir mayúsculas).** Cada reserva de invitado crea su propia ficha (T-03), así que exportar o borrar «a una persona» debe tratar todas sus fichas a la vez. **El teléfono NO une fichas** (revisión independiente, A-01): un fijo compartido por un salón, una familia o una pareja fundiría a personas distintas y el borrado, irreversible, alcanzaría a quien no lo pidió. Quien comparta teléfono y use otro email es otra persona. La lista del owner agrupa con la misma regla. Los datos de otra empresa no se tocan: cada empresa responde de los suyos.
2. **Quién puede hacerlo.** El owner, sobre una persona de SU empresa (pantalla «Kunden»). El propio cliente con cuenta, sobre lo que cada empresa guarda de él con la cuenta o con su email **verificado** (pantalla «Meine Daten»); una cuenta sin el email verificado no ve nada. Un empleado no puede. Es una **interpretación**: la especificación no dice quién ejecuta REQ-029; se ofrecen las dos vías porque el derecho es de la persona y la empresa responde de sus ficheros.
3. **Exportar.** Un archivo JSON con las fichas, las reservas (estado, servicio, empleado, fechas), el estado de los avisos y los SMS guardados. No incluye enlaces personales, identificadores de actor ni datos de otras personas. Cada exportación queda en la auditoría (`customer.exported`), atribuida por su referencia opaca al owner o sin atribuir si la pide el propio cliente.
4. **Anonimizar.** Se borra el nombre (queda `[eliminado]`), el email, el teléfono, la cuenta asociada y el consentimiento de SMS; se borran los avisos, los SMS guardados, los enlaces personales y la referencia de actor de esas fichas (`private.actor_refs`), con lo que el identificador opaco que queda en la auditoría y en `cancelled_by_ref` **deja de poder resolverse**. Se conservan las reservas (historial anónimo) y toda la auditoría (que no guarda datos personales, REQ-027). La anonimización es irreversible y queda en la auditoría (`customer.anonymized`). La cuenta de acceso (`auth.users`) **no** se borra: sigue siendo del usuario.
5. **Condiciones.** No se anonimiza mientras haya una reserva futura confirmada (antes se cancela) ni avisos sin enviar (para que el cliente reciba la cancelación: después ya no habría adónde enviarla). La pantalla lo explica.
6. **Retención propuesta (por confirmar), automática cada día con `pg_cron` (`private.apply_retention`):**
   - **Fichas de cliente: 24 meses desde el fin de su última reserva** (o desde su creación si nunca tuvo reservas). Pasado ese plazo se anonimizan solas. Se parte de que no hay obligación de conservar los datos de contacto de una cita de peluquería más allá de un plazo razonable para atender reclamaciones y repeticiones.
   - **Avisos ya cerrados (enviados, descartados, fallidos): 90 días**; los SMS guardados se borran con ellos. Los pendientes no se purgan.
   - **Enlaces personales caducados: 1 día; intentos de límite de uso: 2 días** (ADR-0007).
   - **Auditoría: sin plazo** (solo inserción, sin datos personales).
   - **Reservas anonimizadas: sin plazo** (sin datos personales).
   Los plazos son valores de `private.settings` (`retention.customer_months`, `retention.outbox_days`): se pueden cambiar sin tocar el código.
7. **Qué NO se hace** (límites declarados): no se borra la cuenta de acceso de un cliente; no se tocan copias de seguridad de la base de datos ni los registros de infraestructura; los datos que un salón haya copiado fuera de la aplicación (por ejemplo apuntando un teléfono en papel) no están bajo control de la aplicación; la combinación de servicio, empleado y fecha de una reserva anónima podría permitir a un tercero con otra información reidentificar a alguien, por lo que el historial anónimo se mantiene dentro del acceso del propio salón.

## Alternativas descartadas

- **Borrar las reservas en lugar de anonimizarlas:** perdería el historial del salón (ocupación, estadísticas) y las reservas son datos del salón; REQ-029 pide anonimizar.
- **Anonimizar solo la ficha elegida:** dejaría las demás fichas de la misma persona (una por reserva de invitado) con su email y teléfono.
- **Retención manual:** depende de que alguien se acuerde; la automática con plazos configurables es verificable.

## Cambios tras la revisión independiente (T-09)

- Teléfono fuera de la regla de persona (A-01). Anonimizar bloquea las fichas y repite las comprobaciones tras el bloqueo; una ficha anonimizada no admite reservas nuevas (A-02). La retención aísla cada ficha, descarta avisos atascados de reservas viejas y fecha con el reloj recibido (A-04). Se borran también los intentos de límite de SMS de los avisos borrados (A-07).
- La confirmación del cliente dice que su cuenta de acceso no se elimina (A-06).

## Limitaciones conocidas

- **Plazo de 24 meses y 90 días por confirmar**, y revisión legal pendiente (base legal y plazos de respuesta de la nDSG: Pending).
- La retención no mira la actividad de la cuenta (inicios de sesión): una cuenta que no reserva en 24 meses se desliga de su ficha (A-05). Aceptado como límite hasta que el propietario decida otra cosa.
- Se conservan en la ficha anonimizada su id, la fecha de creación y el idioma (no identifican a nadie por sí solos).
- `private.rate_limit_hits` guarda una huella sin sal del teléfono (T-03); se purga a los 2 días y con los avisos, pero la sal sigue pendiente.
- Datos de empleados (nombre visible) aparecen en la exportación junto a cada reserva.
- La exportación es un GET con efecto (escribe la auditoría): un enlace externo puede generar registros falsos de exportación, sin fuga de datos. Pasarla a POST queda propuesto.
- La confirmación de borrado no lista las fichas afectadas ni mueve el foco; axe y 375 px solo se pasan en la lista y en «mis datos» (A-12, propuesto).
- Los `<input type="date">` siguen el idioma del navegador, y los correos de Auth son un solo mensaje trilingüe, no en el idioma del usuario (REQ-022, límite declarado).
- La retención automática cuenta la «última reserva» de **cada ficha**; una persona con fichas nuevas conserva las nuevas y pierde las antiguas.
- **Copias de seguridad:** no se cubren. **Unknown** hasta elegir el proveedor y su política.
- No hay registro de «derecho ejercido» visible para el cliente más allá de la auditoría del salón.

## Declarado tras la revisión de seguridad de T-10

- **R-05:** quien reserva como invitado con el email de otra persona puede, mientras la reserva esté confirmada y futura, impedir que esa persona anonimice sus datos (`has_future_bookings`); la persona puede cancelarlas desde su cuenta.
- **R-06:** la exportación propia incluye las fichas de invitado creadas por otra persona con el email verificado del usuario (con su teléfono y SMS). Aceptado: es lo que la empresa guarda bajo ese email; propuesto limitarlo a los datos de la reserva.
- **R-07:** retirar el consentimiento de SMS desde un enlace afecta a todas las fichas de la empresa con ese teléfono; solo retira (el sentido seguro).
- **R-10:** `private.rate_limit_hits` guarda SHA-256 sin sal de la IP y del teléfono (2 días); propuesto HMAC con un secreto del servidor.
