# ADR-0001: Decisiones iniciales de producto

**Estado:** aceptado por el propietario el 2026-11-06.

## Decisiones

- Propietario y empleado usan cuenta.
- El cliente puede crear cuenta o reservar con un enlace por email.
- Zona horaria Europe/Zurich.
- Cancelación hasta 24 h antes.
- Sin reservas dobles, garantizado también en base de datos.
- SMS simulados en desarrollo. El proveedor real requiere autorización.
- PWA instalable en la v1. La app nativa queda para una segunda fase.
- Los pagos quedan fuera de la v1.

## Consecuencias

Una sola base de código cubre web y móvil. Las notificaciones de la v1 dependen de SMS y email, no de push.
