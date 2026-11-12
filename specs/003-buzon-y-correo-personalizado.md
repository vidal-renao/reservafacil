# SPEC-003: Buzón de avisos en la app y correo con la imagen del salón

**Estado:** Approved por delegación (2026-11-12). Las cuatro decisiones de la sección 4 las tomó el coordinador con la recomendación indicada, por la delegación del propietario («hasta no terminar o salvo algo que deba yo tomar una decisión no me preguntes»). Son reversibles. T-16 (subida de archivos) exige revisión independiente antes de desplegar.
**Fecha:** 2026-11-09
**Origen:** petición del propietario en chat el 2026-11-09, tras la primera prueba real de reserva: «que haya como un buzón, aunque los mensajes vayan al correo de Gmail, que exista la manera de verlos en la app; además, en el mail quiero el logo de la empresa, un poco personalizado».
**Autor:** coordinator. Sin revisión independiente.

## 1. Objetivo

1. Que los avisos de una reserva se puedan consultar dentro de la aplicación, sin depender del buzón de correo.
2. Que el correo que recibe el cliente lleve el logo y la identidad del salón.

## 2. Situación actual (comprobada en el código y en producción)

- Los correos se redactan en el momento de enviarlos (`src/lib/notifications/compose.ts`). **El texto no se guarda en ningún sitio**; `notification_outbox` solo guarda tipo, canal, estado, intentos y un código de error.
- Solo se avisa al cliente. El salón no recibe ningún aviso cuando entra una reserva.
- `companies` no tiene campo de logo y el proyecto de Supabase compartido no tiene ningún bucket de ReservaFácil.
- El correo actual es HTML mínimo: un párrafo, una lista y un enlace.
- Gmail no muestra las imágenes externas hasta que el destinatario lo permite (se vio en la primera prueba). El nombre del salón debe verse siempre, también sin imagen.
- **Bloqueo aparte:** sin dominio verificado en Resend, los correos solo llegan a la cuenta del propietario. Ningún cliente real recibe nada hasta resolverlo, con o sin esta especificación.

## 3. Requisitos

### Buzón

| ID | Requisito |
|---|---|
| BZ-01 | El panel del salón tiene una pantalla «Buzón» con los avisos de su empresa: fecha, cliente, tipo (confirmación, cambio, cancelación, recordatorio), canal y estado (enviado, pendiente, fallido). |
| BZ-02 | Abrir un aviso muestra su contenido, igual que lo vería el cliente. |
| BZ-03 | Un empleado ve solo los avisos de sus propias reservas; el owner, todos los de su salón. Nadie ve los de otra empresa (RLS). |
| BZ-04 | El cliente ve los avisos de su reserva en la página de esa reserva (enlace con token) y, si tiene cuenta, en «Mi cuenta». |
| BZ-05 | El buzón nunca muestra enlaces con token ni identificadores internos: el enlace de gestión es solo para el cliente. |
| BZ-06 | Los avisos fallidos se ven como tales, con un motivo legible, sin exponer el error del servidor de correo. |
| BZ-07 | Al anonimizar a un cliente, sus avisos dejan de mostrar datos personales (ADR-0008). |
| BZ-08 | De, en y es; axe sin violaciones; 375 px sin desbordamiento. |

### Correo personalizado

| ID | Requisito |
|---|---|
| CP-01 | El owner sube el logo en «Perfil del salón»: PNG, JPEG o WebP, máximo 512 KB, comprobando el contenido real del archivo. SVG no se admite (puede llevar scripts). |
| CP-02 | El logo se guarda en un bucket propio de ReservaFácil; solo el owner de ese salón puede cambiarlo o borrarlo. No se toca nada de otras aplicaciones del proyecto compartido. |
| CP-03 | El correo lleva cabecera con logo y nombre del salón, datos de la cita ordenados, botón para gestionar la reserva y pie con dirección y teléfono. |
| CP-04 | Sin logo, o con imágenes bloqueadas, se ve el nombre del salón (texto alternativo y cabecera de texto). |
| CP-05 | Todo dato del salón se escapa en el HTML y la versión de texto plano se mantiene. |
| CP-06 | El logo se muestra también en la página pública del salón. |

## 4. Decisiones que necesita el propietario

| # | Decisión | Recomendación |
|---|---|---|
| 1 | ¿Quién tiene buzón? | **Salón y cliente** (BZ-01 y BZ-04). Alternativa más rápida: primero solo el salón. |
| 2 | ¿Se guarda una copia del texto enviado? | **No**: se vuelve a redactar a partir de la reserva. No duplica datos personales y sigue la retención existente. Contrapartida: si el salón cambia de nombre, los avisos antiguos muestran el nombre nuevo. |
| 3 | ¿Avisar también al salón de cada reserva nueva? | **Sí, en el buzón**, con un contador de no leídos. Sin correo al salón por ahora. |
| 4 | ¿Color propio de cada salón en el correo? | **Sí, uno**, elegido en «Perfil del salón», con comprobación de contraste. |

## 5. Fuera de alcance

- Responder a un aviso o chatear con el cliente (eso es SPEC-002).
- Leer correos entrantes: el buzón muestra los avisos que envía la app, no el contenido de Gmail.
- Verificar el dominio de envío, que es la tarea previa para clientes reales.

## 6. Riesgos

- El bucket va en el proyecto compartido del plan gratuito: su cuota de almacenamiento se reparte con las demás aplicaciones (de ahí el límite de 512 KB).
- El logo debe ser público para que el cliente de correo lo cargue; no debe contener datos personales.
- Introduce subida de archivos: requiere revisión independiente de seguridad antes de publicar.

© VIDAL ECOSYSTEM
