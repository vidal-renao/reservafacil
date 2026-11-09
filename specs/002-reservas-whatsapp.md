# SPEC-002: Reservas por WhatsApp

**Estado:** Approved por el propietario el 2026-11-07 («aprobado todo»), con las decisiones de la sección 4 tal como se recomendaron. No forma parte de SPEC-001 ni del plan de la fase 2: es un cambio de alcance con su propio calendario (sección 7).
**Aplazada (2026-11-07):** el propietario decidió que el MVP va por la vía gratuita y no activa servicios de pago de terceros todavía. Los niveles B y C (WhatsApp Business API, que cobra por mensaje) y todas sus fases quedan **después del MVP**. En el MVP solo entra el nivel A, el enlace `wa.me`, que no usa la API ni cuesta nada.
**Límite de la aprobación:** no autoriza el proveedor real, gastos ni despliegue. La fase 3 sigue exigiendo autorización expresa (constitución 9) y revisión legal.
**Plan (2026-11-09):** aprobado por el propietario el 2026-11-09 (`docs/plan/002-whatsapp-plan.md`). Nivel A (T-11) implementado; F1 y F2 (T-12 y T-13) con proveedor simulado; la F3 sigue sin autorizar. Las tarifas oficiales de Meta (consultadas el 2026-11-09) corrigen la sección 2: los mensajes de servicio tienen 1.000 gratis al mes por número desde el 1-oct-2026 y las plantillas de utilidad son de pago.
**Fecha:** 2026-11-07
**Origen:** petición del propietario en chat el 2026-11-07: «implementamos por WhatsApp para hacer la reserva».
**Autor:** coordinator. Sin revisión independiente.

## 1. Objetivo

Que un cliente pueda reservar, ver, modificar y cancelar su reserva desde WhatsApp, con las mismas reglas que la web: sin dobles reservas, límite de 12 h, huecos de 15 minutos, aislamiento por empresa y horizonte de 60 días.

## 2. Qué dicen las fuentes externas y qué no está verificado

Resumen de una búsqueda web del 2026-11-07. Las cifras de terceros discrepan; hay que confirmarlo en la documentación oficial de Meta antes de decidir el proveedor.

- Meta cobra por mensaje desde el 1 de julio de 2025. El precio depende de la categoría (marketing, utilidad, autenticación, servicio) y del prefijo del país del destinatario ([tarifas de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)).
- Fuera de las 24 h posteriores al último mensaje del cliente, la empresa solo puede escribir con plantillas aprobadas por Meta, y exige consentimiento previo ([guía de 360dialog](https://docs.360dialog.com/docs/messaging/overview/opt-in)).
- **Unknown:** si los mensajes de servicio dentro de las 24 h son gratis. Una guía dice que sí y otra que se cobrarán desde octubre de 2026; no lo he podido confirmar en Meta.
- **Unknown:** plazos de verificación de empresa y de aprobación de plantillas (las guías de terceros dan de 24–48 h a una semana).
- **Unknown:** encaje con la nDSG suiza. Requiere revisión legal (sección 8 de SPEC-001).

## 3. Qué significa «reservar por WhatsApp»: tres niveles

| Nivel | Qué es | Coste | Recomendación |
|---|---|---|---|
| **A. Enlace** | Botón «Reservar por WhatsApp» en el perfil público que abre `wa.me` con el salón, y la reserva se sigue haciendo en la web | Ninguno, no usa la API | Útil como primer paso, pero **no es lo que has pedido** |
| **B. Canal de avisos** | WhatsApp en lugar de SMS para confirmación, recordatorio y cancelación | Plantillas de utilidad, por mensaje | Va con T-08 si el proveedor lo permite |
| **C. Reserva conversacional** | El cliente escribe al número del salón o de la plataforma y reserva en un chat guiado | Mensajes de la API, cuenta de empresa verificada y proveedor | **Es lo que pides.** Se propone en fases (sección 7) |

## 4. Decisiones abiertas

| ID | Decisión | Recomendación |
|---|---|---|
| D-W1 | ¿Un número de WhatsApp para toda la plataforma o uno por peluquería? | **Aprobada:** uno de la plataforma al principio. Evita que cada salón tenga que verificar su empresa en Meta. La empresa se elige en el chat o con un enlace `wa.me/...?text=slug`. |
| D-W2 | ¿Quién paga los mensajes? | **Aprobada como propuesta:** coste de la plataforma, con límites estrictos. El importe real se confirma en F0 con tarifas oficiales. Hay que decidirlo antes de construir. Mientras no haya pagos (SPEC-001), cualquier coste es de la plataforma. Propuesta: solo plantillas imprescindibles y límites estrictos por teléfono y empresa. |
| D-W3 | ¿Proveedor? | **Pendiente a propósito:** se decide en la fase 0 con tarifas oficiales de Meta y de los proveedores. Por defecto, proveedor simulado en local, igual que los SMS. |
| D-W4 | ¿Chat guiado con botones y listas o lenguaje libre? | **Aprobada:** guiado con botones y listas. Es determinista, se puede probar y no depende de un modelo de lenguaje. El lenguaje libre queda fuera. |
| D-W5 | ¿El teléfono de WhatsApp sustituye a la verificación de email? | **Aprobada:** parcialmente: Meta verifica el número, por lo que es un identificador más fuerte que un email sin verificar y reduce el riesgo aceptado en T-03. No sustituye a la cuenta de email para ver reservas en la web. |

## 5. Requisitos propuestos

**REQ-W01 Entrada.** WHEN un cliente escribe al número de WhatsApp de la plataforma, THE system SHALL identificar la empresa por el enlace de entrada o pedirle que elija una, y responder en su idioma (DE, EN, ES; DE por defecto).
- Casos límite: una empresa inexistente o sin servicios activos no inicia reserva; un idioma no soportado usa DE.
- Validación: integración con proveedor simulado.

**REQ-W02 Reservar en chat.** WHEN el cliente elige servicio, empleado o «cualquier empleado», día y hueco en el chat, THE system SHALL crear la reserva con `book_public`, la misma función de la web.
- Criterios: servicios, días y huecos salen de `available_slots` y `available_days`; el chat no construye horas propias; el servidor revalida todo. Se muestra solo un número limitado de días y huecos por mensaje, con «más».
- Casos límite: el hueco se ocupa entre la oferta y la confirmación → se ofrecen otros; un mensaje fuera de orden o repetido no duplica la reserva (clave de idempotencia por mensaje).
- Seguridad: el chat no escribe en tablas; usa solo funciones de servidor acotadas por empresa.
- Validación: integración y concurrencia contra PostgreSQL real.

**REQ-W03 Ver, modificar y cancelar.** WHEN el cliente pide ver, modificar (REQ-033) o cancelar su reserva desde WhatsApp, THE system SHALL aplicar las mismas reglas que la web, incluido el límite de 12 h.
- Criterios: solo se ofrecen las reservas vinculadas al teléfono que escribe. Cancelar y modificar piden confirmación explícita en el chat.
- Casos límite: a menos de 12 h se rechaza y se da el contacto del salón (REQ-015).
- Validación: integración.

**REQ-W04 Identidad.** THE system SHALL tratar el teléfono de origen de WhatsApp como identificador de la conversación, y vincularlo a una ficha de cliente de esa empresa.
- Criterios: una reserva hecha por WhatsApp guarda `source = whatsapp` y consentimiento de WhatsApp registrado con fecha. Un teléfono solo ve las reservas de su ficha. Los números de remitente no se aceptan desde el cuerpo del mensaje, solo del campo firmado del proveedor.
- Seguridad: la firma del webhook se verifica antes de procesar nada; sin firma válida, 401 y nada se guarda.
- Validación: integración y prueba de petición forzada.

**REQ-W05 Consentimiento (ampliación de REQ-021).** WHERE un cliente escribe por primera vez, THE system SHALL pedir consentimiento específico para recibir avisos por WhatsApp fuera de la ventana de 24 h, y permitir retirarlo con una palabra clave.
- Criterios: sin consentimiento solo se responde dentro de la ventana de 24 h; la reserva sigue siendo válida. «STOP» (o su equivalente en cada idioma) retira el consentimiento.
- Validación: integración.

**REQ-W06 Límites (ampliación de REQ-028).** IF se supera un límite, THEN THE system SHALL rechazar la petición temporalmente.
- Criterios propuestos, ajustables por configuración: 30 mensajes entrantes por teléfono y hora, 3 reservas activas por teléfono y empresa (el de REQ-028), 5 mensajes salientes por teléfono y día fuera de la ventana de 24 h y 300 por empresa y día.
- Validación: integración.

**REQ-W07 Proveedor simulado (ampliación de REQ-019).** WHILE `WHATSAPP_PROVIDER=simulated`, THE system SHALL guardar los mensajes localmente sin llamar a ninguna red ni generar coste.
- Criterios: el proveedor real exige `WHATSAPP_REAL_ENABLED=true`, que solo configura el propietario. Ninguna empresa puede activarlo. Sin esa variable nunca se contacta con Meta ni con un proveedor.
- Validación: unitaria y prueba que bloquea la red.

**REQ-W08 Fallo del canal.** IF el envío por WhatsApp falla, THEN THE system SHALL registrarlo, no anular la reserva y usar el canal de respaldo del cliente (email o SMS) si lo tiene.
- Validación: integración.

**REQ-W09 Auditoría y datos (ampliación de REQ-027 y REQ-029).** THE system SHALL registrar las reservas hechas, modificadas y canceladas por WhatsApp en la auditoría, sin guardar el texto de los mensajes, y SHALL incluir el teléfono y el consentimiento de WhatsApp al exportar y anonimizar los datos de un cliente.
- Validación: integración.

## 6. Fuera de alcance

Pagos, lenguaje libre o modelos de lenguaje en el chat, mensajes de marketing, grupos, llamadas, envío de imágenes y un número propio por peluquería (D-W1).

## 7. Fases propuestas

**Todas las fases quedan después del MVP** (decisión del 2026-11-07: sin pagos de terceros por ahora). Solo el nivel A entra en el MVP.

| Fase | Contenido | Depende de |
|---|---|---|
| **F0 Decisiones** | Aprobar esta especificación, resolver D-W1 a D-W3 con tarifas oficiales de Meta y de los proveedores | Tu aprobación |
| **F1 Núcleo** | Webhook firmado, máquina de estados del chat, REQ-W01, W02, W04 y W07 con proveedor simulado | T-08 (canal de avisos y proveedor simulado) |
| **F2 Gestión** | REQ-W03, W05, W06, W08 y W09 | F1 |
| **F3 Proveedor real** | Conexión, plantillas aprobadas y prueba con un número de pruebas. Requiere autorización expresa (constitución 9) | F2 y revisión legal |

Estimación de tareas: unas tres. No se planifican hasta que apruebes la especificación. Si apruebas, F1 va después de T-08 y antes de T-10 para que la verificación final cubra WhatsApp.

## 8. Riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| W-1 | Coste de mensajes y cambios de tarifas | Proveedor simulado por defecto, límites estrictos, tarifas confirmadas en Meta antes de F3 |
| W-2 | Falsificación del remitente o del webhook | Firma verificada, sin confiar en el cuerpo, pruebas de petición forzada |
| W-3 | Suplantación por número ajeno | Solo se muestran las reservas de la ficha del teléfono; cancelar y modificar piden confirmación |
| W-4 | Plantillas rechazadas o retrasos de Meta | Texto mínimo, plantillas de utilidad, fase 3 separada |
| W-5 | Datos personales fuera de Suiza | Revisión legal y proveedor con región documentada antes de producción |
| W-6 | Duplicados por reintentos del webhook | Clave de idempotencia por identificador de mensaje |
| W-7 | La conversación en chat se vuelve sobreingeniería | Solo botones y listas; sin lenguaje libre (D-W4) |

## 9. Aprobación (2026-11-07)

1. Especificación aprobada, con el nivel C y el chat guiado.
2. D-W1 y D-W2 aprobadas como se propusieron. D-W3 se resuelve en F0.
3. Nivel A (enlace `wa.me` en el perfil público): incluido como mejora pequeña. **Pending:** implementarlo con el flujo público (T-07) o justo después; no necesita proveedor ni coste.

De esta aprobación queda **Pending**: tarifas y proveedor (F0), y la revisión legal y la autorización expresa antes de F3.

© VIDAL ECOSYSTEM
