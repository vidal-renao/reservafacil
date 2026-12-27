# MEMORY.md — ReservaFácil

**Estado al 2026-11-21:** T-17 A autorizada en la conversación actual; implementación en `task/T-17a-fundamentos`, desde `2943a76`. Sin merge ni despliegue autorizados. La aceptación final depende de las evidencias de [QA T-17A](docs/qa/T-17A.md).

## Índice vigente

- **Actualización posterior:** Preview READY de `c658a61`, reutilizando `reservafacil`, sin promoción. Owner solicitado ya existente; demo remota creada en salón separado y login/RLS puntual verificados. Evidencias y límites en la sección «Preview y demo» de despliegue. Staging descartado por el propietario. Compartir sin cuenta Vercel sigue bloqueado por revisión automática hasta autorización explícita del enlace temporal.

- [Preparación remota, comprobación 2026-11-21](docs/deploy/produccion.md): autorización posterior para preparar despliegue de pruebas en un proyecto gratuito existente con esquema propio. Seleccionado `upuhppsbolpdpaighzfq` por menor tamaño total. `reservafacil` y `reservafacil_private` ya existen; no recreados. Auth actualmente no autoconfirma el correo. Staging separado y nuevo despliegue siguen Pending; no se ha modificado configuración compartida ni contratado servicios. Esta autorización posterior sustituye la frase inicial «sin despliegue autorizado» únicamente para el entorno de pruebas solicitado, no para promover a producción.

- [Contrato de A](docs/plan/tareas/T-17A-contrato.md): alcance, archivos, requisitos y validación. Dirección «Agenda de citas» y tokens del prompt del propietario; incluye color PWA y actualización de caché. B/C/D/E fuera.
- [Plan T-17 recuperado](docs/plan/tareas/T-17-diseno-visual.md): fuente `35fcc69`, encontrada en `feat/t17-diseno-visual` (`d445155`). Referencia histórica: su paleta azul se sustituye para A por el contrato aprobado. Esa rama contiene B/C/D y no se ha integrado.
- [Aprobaciones](docs/qa/aprobaciones.md) y [trazabilidad](docs/qa/trazabilidad.md): el registro actual distingue implementación, evidencia histórica y comprobaciones nuevas.
- [Auditoría inicial](docs/qa/auditoria-integral-2026-11-21.md): preservada sin cambios. La ausencia del plan se refería a la copia activa; ahora se ha encontrado en otra rama.
- [Propuesta posterior](docs/plan/004-mejoras-posteriores.md): especificación EARS y fases de errores, formularios, notificaciones, límites de correo, Auth y release. **Proposed; no implementada ni aprobada.**

## Estado comprobado y límites

- **Verified:** la base auditada es `2943a76`; existía solo la auditoría sin seguimiento, preservada. Plan T-17 recuperado del historial. Rama propia creada sin limpiar ni sobrescribir trabajo ajeno.
- **Implemented:** fundamentos A y coherencia PWA en `ae90e20`; lint/tipos, 314 unitarias, build aislada y 54 comprobaciones de navegador en verde. Resultados y límites en QA; aceptación completa todavía Pending.
- **Pending:** aceptación funcional completa con Supabase aislado; Docker no respondió en la comprobación inicial. No ejecutar verify ni migraciones sobre un destino no comprobado.
- **Unknown actual:** configuración remota Auth, proxy, scheduler, entrega real, recuperación y seguridad del despliegue. No se ha comprobado remotamente en esta tarea.
- **Histórico, no verificación nueva:** la MEMORY de `feat/t17-diseno-visual` registra producción el 2026-11-12; `docs/deploy/produccion.md` mantiene un bloqueo anterior de Auth. Ya no es correcto afirmar globalmente «nada desplegado», pero tampoco inferir que el bloqueo esté cerrado. El estado remoto requiere evidencia vigente.

## Decisiones conservadas

SPEC-001 y puerta 2 aprobadas; Next.js 16.4.5 aceptado (ADR-0003). Invitación de salones, cuenta global, intervalos de 15 min, cancelación/modificación del cliente hasta 12 h, horizonte 60 días configurable 7–180, cambio de fecha/empleado sin cambio de servicio. Retención 24 meses/90 días aceptada según aprobaciones; revisión legal pendiente. T-01 a T-11 y mejoras posteriores tienen sus registros en docs/qa; no se trasladan resultados históricos a la nueva rama como verificaciones actuales.

SPEC-002 y su plan figuran aprobados en la MEMORY histórica de `2943a76`; proveedor real, gasto y configuración compartida no están autorizados por la tarea actual. Las delegaciones antiguas de otras ramas no amplían estos permisos.

© VIDAL ECOSYSTEM

- Enlace demo de siete días autorizado y creado sobre alias dedicado; acceso HTTP sin login Vercel comprobado. Caduca 2026-11-28 13:32 Europe/Vienna. Detalle en docs/deploy/produccion.md; sustituye el bloqueo anterior.
