# Propuesta 004 — Fiabilidad de recorridos y preparación de release

**Estado:** Proposed, pendiente de aprobación de especificación y plan por el propietario. Redactada el 2026-11-21 a petición expresa. **Nada de este documento se implementa en T-17 A.**

## Alcance y límites

Responde a H-02, H-06, H-07, H-08, H-09 y H-10 de la auditoría del 2026-11-21. No modifica las piezas B/C/D/E ni reabre la dirección visual. No autoriza producción, mensajes reales, cambios de Auth compartido, esquemas ajenos ni operaciones destructivas. La inspección remota de configuración será solo lectura y omitirá secretos y datos personales en la evidencia.

## Especificación EARS

| ID | Requisito | Criterios de aceptación / prueba |
|---|---|---|
| F-01 | WHEN la consulta de membresía falle, THE system SHALL distinguir fallo de carga de ausencia real de membresía, denegar operaciones protegidas y ofrecer reintento. | Error de red, error SQL/API, respuesta inválida, cero filas y membresía válida producen estados distintos. No filtra errores internos. Pruebas unitarias y E2E con fallo controlado. |
| F-02 | WHEN falle la validación de una reserva, THE system SHALL conservar los campos introducidos y asociar cada error a su campo sin incluir datos personales en la URL. | Nombre/email/teléfono/consentimiento y selección válida se mantienen; `aria-invalid`, `aria-describedby`, resumen y foco accesibles; nueva validación servidor; concurrencia revalida hueco. No se confía en hidden inputs ni se persisten datos sensibles en almacenamiento del navegador. |
| F-03 | WHEN una acción encole una notificación, THE system SHALL mostrar su estado real como pendiente, enviada, fallida o simulada según el canal, sin afirmar entrega al destinatario solo por aceptación SMTP. | Estados vinculados a outbox, aislamiento por empresa/rol, fallos y reintentos; sin exponer direcciones o cuerpos a quien no tiene permiso. Enviado significa aceptado por transporte; entrega final queda Unknown sin recibo del proveedor. |
| F-04 | WHEN un destinatario alcance el límite aprobado, THE system SHALL impedir nuevos envíos que excedan su cupo mediante una decisión atómica compartida entre workers, con huella HMAC y sin registrar el email en logs. | Concurrencia, reintentos, fallos de transporte, confirmaciones/cambios/cancelaciones, límites temporales y contadores; ningún camino de correo de aplicación evita el control. No cancela la reserva. Política de aplazar/descartar y cupos requieren aprobación previa. Auth SMTP tiene controles propios: inspección separada, sin cambiar configuración compartida. |
| F-05 | BEFORE declarar cerrado el bloqueo de Auth, THE system SHALL contar con evidencia vigente de confirmación de email requerida, esquema expuesto, rutas permitidas y límites efectivos, sin modificar configuración compartida. | Inspección remota solo lectura; simulación de ataques y autorización en entorno local aislado equivalente. La equivalencia local no certifica por sí sola el servicio real. Si una prueba concluyente requiere registrar usuarios o enviar correo remoto, queda Pending hasta autorización específica. |
| F-06 | BEFORE aceptar un release, THE system SHALL verificar que el esquema transformado conserva permisos, RLS y reglas de reserva y registrar evidencias operativas de proxy, scheduler y recuperación. | Pruebas de catálogo/pgTAP/concurrencia en esquema local transformado; guardia de destinos; comparación remota solo lectura; evidencia del proxy de confianza, estado cron/outbox sin activar envíos; simulacro de restauración exclusivamente local desde datos sintéticos. |

## Decisiones propuestas que requieren aprobación

- F-02: estado de formulario efímero por petición; no añadir persistencia en localStorage ni datos personales a query strings. Conservar entradas no convierte datos inválidos en válidos.
- F-03: definir «enviada» como aceptación del transporte, separar «simulada» y no prometer entrega. Reutilizar la outbox; contrastar antes con el trabajo T-15 ya existente en otra rama para no duplicarlo.
- F-04: cupo configurable global por destinatario y cupo por empresa; propuesta inicial para evaluar: 10 mensajes/día por destinatario y empresa, 30/día global. **No son límites aprobados ni recomendación legal.** Definir si cancelaciones tienen reserva de cupo y si el exceso se aplaza hasta la siguiente ventana (con caducidad) o se descarta. Reintentos técnicos no deben multiplicar consumo; envío SMTP con resultado incierto necesita política explícita.
- F-04: el secreto HMAC vive únicamente en servidor; concretar rotación y retención de huellas antes de migrar. No prometer anonimato de esas huellas.
- F-05/F-06: evidencias de operación real pueden permanecer Unknown cuando solo se autoriza lectura; cualquier prueba remota con efectos necesita autorización adicional.

## QA de la propuesta

Los requisitos distinguen errores de transporte y de negocio, aceptación SMTP y entrega, presencia de controles y configuración real. Incluyen permisos y privacidad como criterios, no solo apariencia. Las decisiones abiertas de F-04 bloquean su implementación; no bloquean la revisión de las demás fases. No hay estimación de cumplimiento nDSG ni autorización de proveedores.

## Plan por fases

### Fase 1 — Recorridos y mensajes (6 tareas)

| Tarea | Alcance | Verificación |
|---|---|---|
| P1-1 | Concretar contrato de errores de membresía y comportamiento de reintento | Revisión F-01 y mapa de consumidores |
| P1-2 | Escribir rojo e implementar F-01 | Unitarias + fallo controlado E2E; permisos intactos |
| P1-3 | Definir estado y accesibilidad del formulario sin PII en URL | Revisión F-02, cuenta/invitado y errores de hueco |
| P1-4 | Escribir rojo e implementar F-02 | Unitarias, teclado, lector/axe, móvil y reserva concurrente |
| P1-5 | Contrastar T-15 y especificar/implementar F-03 sin duplicar el buzón | Estados reales/simulados, permisos y pruebas de reintentos |
| P1-6 | Regresiones y autorrevisión; revisión independiente si cambia superficie de autorización | QA por requisito, documentación y aceptación |

### Fase 2 — Control de correo (5 tareas)

| Tarea | Alcance | Verificación |
|---|---|---|
| P2-1 | Aprobar cupos, ventanas, excepciones, reintentos y retención | Decisiones F-04 cerradas |
| P2-2 | Diseñar transacción, permisos y HMAC | Revisión de amenaza y ADR acotado |
| P2-3 | Escribir pruebas rojas de concurrencia y bypass | pgTAP e integración aislada, transporte simulado |
| P2-4 | Implementar migración y aplicación del control en todos los envíos de aplicación | Cupo atómico; sin correo real; pruebas negativas |
| P2-5 | Revisar seguridad independientemente y documentar | Evidencia por requisito; sin habilitar proveedor |

### Fase 3 — Auth y release (6 tareas)

| Tarea | Alcance | Verificación |
|---|---|---|
| P3-1 | Inventariar entorno y autorizaciones; verificar destinos | Sin secretos en registros; todo remoto en lectura |
| P3-2 | Inspeccionar configuración Auth y exposición de esquema | Evidencia fechada; sin cambios de configuración |
| P3-3 | Probar casos de abuso y permisos en réplica local sintética | F-05 con límites de equivalencia declarados |
| P3-4 | Ejecutar pruebas del SQL transformado en instancia aislada | Catálogo, RLS, RPC, concurrencia, diferencias explicadas |
| P3-5 | Revisar proxy, scheduler y recuperación | Lectura remota y simulacro local; Unknown explícitos |
| P3-6 | Informe de aceptación/bloqueos del release | Sin despliegue automático ni declaración de cumplimiento legal |

## Puertas y resultado esperado

El propietario aprueba esta especificación y las fases elegidas antes de implementar. Cada fase entrega trazabilidad, rojo/verde y límites reales. Fase 1 puede avanzar sin Fase 2; producción sigue bloqueada por los riesgos pendientes pertinentes. Ninguna aprobación de este plan autoriza mutaciones remotas ni despliegues por sí sola.

© VIDAL ECOSYSTEM
