# Plan de SPEC-002: reservas por WhatsApp

**Estado:** propuesto el 2026-11-09, **pendiente de tu aprobación (puerta 2 de SPEC-002)**. No se construye nada hasta entonces. Rama: `plan/002-whatsapp`, a partir de `task/T-10-verificacion-final`.
**Alcance de este plan:** el nivel A (enlace `wa.me`) y las fases F0 a F2 de la especificación, **siempre con proveedor simulado y sin coste**. La **F3 (proveedor real) queda fuera**: exige tu autorización expresa, una cuenta de empresa verificada en Meta, revisión legal y las tarifas confirmadas (constitución 9). Este plan no la autoriza ni la prepara más allá de la interfaz del proveedor.

## 1. F0: decisiones y lo que dicen las tarifas oficiales

Consultado el 2026-11-09 en la página de precios de Meta para desarrolladores (`developers.facebook.com/docs/whatsapp/pricing`):

- Meta **no cobra los mensajes del usuario a la empresa**.
- **Mensajes de servicio** (respuestas dentro de las 24 h posteriores al último mensaje del cliente): gratis hasta el 30 de septiembre de 2026; **desde el 1 de octubre de 2026, 1.000 gratis al mes por número de empresa, y de ahí en adelante se cobran**. Esto corrige lo que dice SPEC-002 (que daba por posible que fueran gratis siempre).
- **Plantillas de utilidad** (confirmación, recordatorio, cancelación fuera de la ventana de 24 h): **de pago** desde el 1 de octubre de 2026, incluso dentro de la ventana.
- Suiza no es un mercado propio: entra en «Resto de Europa occidental». **Unknown:** el importe por mensaje; está en un CSV de tarifas (no lo obtuve) y en `business.whatsapp.com/products/platform-pricing#rates`. Con tarifas en euros y descuentos por volumen solo para utilidad y autenticación.
- Una empresa sin método de pago registrado puede perder la entrega de mensajes de servicio.

**Consecuencia para las decisiones:** D-W2 (coste de la plataforma) pasa de «probablemente poco» a «cuesta desde el primer mensaje de plantilla y tras el mensajes 1.000 de servicio». Sigue siendo irrelevante mientras el proveedor sea simulado; **hay que decidirlo antes de F3**, con el importe real. D-W3 (proveedor) se mantiene **abierta a propósito**: no hace falta para construir F1 y F2.

## 2. Principios de diseño

1. **El chat es otra puerta a las mismas funciones.** Servicios, días y huecos salen de `get_public_profile`, `available_days` y `available_slots`; reservar, cancelar y modificar usan las funciones que ya existen (`book_public`, `cancel_as_customer`, `reschedule_as_customer`). Ninguna regla de negocio se copia al chat (REQ-W02).
2. **Máquina de estados determinista en el servidor** (TypeScript puro, probada sin red): estado y contexto elegido (empresa, servicio, empleado, día) en una tabla; botones y listas, sin lenguaje libre (D-W4).
3. **El proveedor es una interfaz.** `simulated` guarda los mensajes en la base de datos y no abre ningún socket; el real queda bloqueado aunque `WHATSAPP_REAL_ENABLED=true` en esta fase, como los SMS (REQ-W07).
4. **Nada de confiar en el cuerpo.** El teléfono sale del campo firmado del proveedor; la firma (HMAC-SHA256 con `WHATSAPP_APP_SECRET`) se verifica sobre el cuerpo en crudo y en tiempo constante antes de leer nada (REQ-W04).
5. **Datos mínimos.** No se guarda el texto de los mensajes (REQ-W09): solo el estado, el contexto elegido y los identificadores. Retención de conversaciones inactivas: **30 días** (propuesta, ADR por escribir en T-12).
6. **Idempotencia.** Cada mensaje entrante se registra por su identificador (`wamid`) con clave única; un reintento del webhook no duplica nada (W-6).

## 3. Datos

Migraciones nuevas (solo `service_role` mediante funciones `SECURITY DEFINER`, RLS forzada y sin escritura directa de ningún rol):

- `private.whatsapp_conversations` (teléfono normalizado, empresa elegida, idioma, estado, contexto `jsonb` acotado, consentimiento de WhatsApp con fecha, `last_inbound_at`, `updated_at`), una fila por teléfono, bloqueada con `FOR UPDATE` al procesar un mensaje (dos mensajes seguidos del mismo teléfono se serializan).
- `private.whatsapp_processed` (`wamid` único, marca de tiempo) para la idempotencia.
- `private.whatsapp_simulated` (mensajes salientes de prueba, como `sms_simulated`).
- `bookings.source` admite `'whatsapp'` (hoy `public`/`internal`); una función `book_whatsapp` envuelve a `book_public` fijando el origen y el consentimiento de WhatsApp, sin duplicar sus reglas.
- Límites en `private.settings` (REQ-W06: 30 entrantes por teléfono y hora, 3 activas por teléfono y empresa, 5 salientes fuera de ventana por teléfono y día, 300 por empresa y día) usando `private.rate_limit_hits`.

## 4. Tareas

Cada una en su rama, con TDD, `scripts/verify.ps1 -CI` en verde, revisión independiente cuando toque seguridad y evidencia en `docs/qa/`. **Paro tras cada tarea hasta tu aprobación**, como hasta ahora.

| Tarea | Rol | Requisitos | Contenido | Hecho cuando |
|---|---|---|---|---|
| **T-11 Enlace `wa.me` (nivel A)** | implementer + frontend-designer | (mejora de REQ-032) | Interruptor del owner «Mostrar botón de WhatsApp» y un número de WhatsApp en el perfil; botón «Reservar por WhatsApp» en el perfil público que abre `https://wa.me/<número>?text=…` con un texto en el idioma de la página. Sin API, sin coste | E2E del botón (visible solo si está activado y con número válido, enlace correcto en DE/EN/ES, escapado), axe y 375 px, pgTAP de la columna y su RLS |
| **T-12 Núcleo del chat (F1)** | db-architect + implementer | REQ-W01, W02, W04, W07 | Tablas y funciones de la sección 3, webhook (`GET` de verificación con token, `POST` firmado), proveedor simulado, máquina de estados: entrada por `wa.me/…?text=slug` o elección de empresa, idioma, servicio, empleado, día, hueco, confirmación y reserva con `book_whatsapp`; ADR de retención y de seguridad del webhook | pgTAP de permisos/RLS/idempotencia; unitarias de la máquina de estados y de la firma; integración de conversaciones completas contra PostgreSQL con el proveedor simulado y concurrencia (mismo `wamid` 20 veces, dos mensajes a la vez); petición forzada sin firma o con firma errónea; prueba que bloquea la red; mutaciones |
| **T-13 Gestión del chat (F2)** | implementer | REQ-W03, W05, W06, W08, W09 | Ver, modificar y cancelar con confirmación y regla de 12 h; consentimiento de WhatsApp y palabra clave de baja en tres idiomas; los límites; canal de respaldo (email o SMS) si falla el envío; auditoría sin texto de mensajes; el teléfono y el consentimiento de WhatsApp en exportar y anonimizar (REQ-029) y en la retención (ADR-0008) | integración por requisito; pgTAP de privacidad ampliada; mutaciones; revisión independiente |
| **T-14 Verificación de WhatsApp** | reviewer + docs-keeper | REQ-W01 a W09 | Una prueba por celda de la matriz 4.1 aplicada al canal, revisión de seguridad independiente del webhook y del chat, trazabilidad completa, informe | `verify.ps1 -CI` limpio y informe en `docs/qa/` |

T-12 es la grande. T-11 es independiente y pequeña; puede ir primera o a la vez. La **F3** (conexión real, plantillas aprobadas, número de pruebas) **no se planifica aquí**.

## 5. Riesgos y mitigaciones

| # | Riesgo | Mitigación |
|---|---|---|
| W-2 | Webhook falsificado o remitente suplantado en el cuerpo | HMAC sobre el cuerpo en crudo en tiempo constante antes de leer; teléfono solo del campo firmado; pruebas de petición forzada |
| W-3 | Quien conozca un teléfono ve sus reservas | Solo se ofrecen las reservas de la ficha de ese teléfono; cancelar y modificar piden confirmación; Meta verifica el número de origen |
| W-6 | Reintentos del webhook duplican reservas | `wamid` único; reserva dentro de la misma transacción que el registro del mensaje |
| W-8 | Carreras entre dos mensajes del mismo teléfono | Bloqueo de la fila de la conversación; el segundo mensaje espera y ve el estado nuevo |
| W-9 | Inundación de mensajes (coste y recursos) | Límites por teléfono y hora, tope de reservas activas, respuesta mínima fuera de límite, firma antes de cualquier consulta |
| W-10 | El chat se hace enorme | Solo botones y listas, 4 estados de reserva y 3 de gestión; sin lenguaje libre; sin conversación entre personas |
| W-11 | Coste real de los mensajes (sección 1) | Proveedor simulado por defecto; el real bloqueado y fuera de este plan |
| W-12 | Datos personales fuera de Suiza | Revisión legal y proveedor con región documentada antes de F3 |

## 6. Lo que necesito de ti para aprobar

1. **Aprobar este plan** (puerta 2): las cuatro tareas, el orden T-11, T-12, T-13, T-14 y que la F3 queda fuera.
2. **Nivel A (T-11):** el botón usa un **número de WhatsApp propio del salón** (campo nuevo, activable por el owner) en lugar del teléfono general del perfil. Alternativa: usar el teléfono del perfil si es un móvil válido. Recomiendo el campo propio: un fijo no tiene WhatsApp.
3. **Retención de conversaciones inactivas: 30 días** (propuesta, a confirmar como las de ADR-0008).

© VIDAL ECOSYSTEM
