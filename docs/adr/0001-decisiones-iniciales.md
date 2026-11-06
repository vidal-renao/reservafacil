# ADR-0001: Decisiones iniciales de producto

**Estado:** aceptado por el propietario el 2026-11-06.

## Decisiones

- Propietario y empleado usan cuenta.
- El cliente puede crear cuenta o reservar con un enlace por email.
- Zona horaria Europe/Zurich.
- ~~Cancelación hasta 24 h antes.~~ Sustituida el 2026-11-06: el cliente cancela o modifica hasta **12 h** antes.
- Sin reservas dobles, garantizado también en base de datos.
- SMS simulados en desarrollo. El proveedor real requiere autorización.
- PWA instalable en la v1. La app nativa queda para una segunda fase.
- Los pagos quedan fuera de la v1.

## Actualización 2026-11-06: aprobación de SPEC-001

Aprobado por el propietario junto con la especificación:

- D-1: alta de peluquerías solo por invitación de Vidal.
- D-2: cuenta de cliente global; cada peluquería ve solo a sus clientes.
- D-3: recordatorio por SMS 48 h antes.
- Huecos de 15 minutos y límites de uso de REQ-028.
- Límite de cancelación del cliente: 12 h antes, en lugar de 24 h.
- El cliente modifica la fecha de su reserva en un solo paso, hasta 12 h antes. La reserva antigua se mantiene hasta que la nueva queda confirmada, con las mismas reglas de solape (REQ-033).
- Calendario visual con solo los días que tienen huecos libres, al reservar y al modificar (REQ-034).
- Fase posterior: reglas de cancelación distintas para clientes habituales y nuevos.

## Actualización 2026-11-06 (puerta 2): aprobación del plan de la fase 2

- D-4: horizonte de reserva de 60 días, configurable por empresa entre 7 y 180.
- Alcance de REQ-033: el cliente puede modificar día, hora y empleado, no el servicio, y solo él. El personal cancela y crea una reserva interna.

## Consecuencias

Una sola base de código cubre web y móvil. Las notificaciones de la v1 dependen de SMS y email, no de push. La modificación de fecha exige una operación atómica en base de datos y un estado `rescheduled` en las reservas. El calendario de días libres exige acotar el horizonte de reserva (D-4, abierta).
