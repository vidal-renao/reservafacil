# MEMORY.md — ReservaFácil

**Situación (2026-11-12):** **en producción** en https://reservafacil-sigma.vercel.app (Vercel, equipo `vidal-renaos-projects`) con Supabase compartido `upuhppsbolpdpaighzfq` (schemas `reservafacil` y `reservafacil_private`), repositorio `vidal-renao/reservafacil`. Primer salón `peluqueria-vidal`. Reserva pública, correo de confirmación (Resend en pruebas: solo entrega a `htcpacoxo31@gmail.com`) y cancelación del panel comprobados en producción; modificar y cancelar desde el enlace, pendiente de la aceptación final. El 2026-11-12 se corrigió `APP_URL`, que apuntaba a una web ajena. Mejora del horario con varios días publicada. **Ejecución delegada en el coordinador:** `docs/plan/003-orquestacion-mvp.md`.

**Histórico — Puerta actual (antes de producción):** 3 (despliegue) aún no alcanzada; T-01 a T-10 aprobadas. Puerta 2 aprobada el 2026-11-06; construcción en curso (actualizado el 2026-11-07). T-01 a T-08 implementadas y con revisión independiente; **T-07 aprobada; T-08 aprobada y cerrada**. T-01 a T-06 **aprobadas por el propietario el 2026-11-07**, con condiciones: ver `docs/qa/aprobaciones.md`.

## Estado

- **Verified (2026-11-06):** puerta 1 superada. SPEC-001 aprobada con cambios (ver sección 0 de la especificación y ADR-0001).
- **Verified:** entorno local: Node 24.15.0, npm 11.12.1, Docker 29.9.2, Supabase CLI 2.95.4 con Supabase local en marcha (PostgreSQL 17).
- **Implemented:** estructura del repositorio y especificación v1 aprobada en la rama `spec/001-aprobacion`, sin merge a `main`.
- **Implemented:** fase 2 en la rama `plan/001-fase2` (plan, ADR-0002, CI y `scripts/verify.ps1`), aprobada por el propietario.
- **Pending:** CI. `.github/workflows/ci.yml` está escrito pero no probado; no cuenta como verificado hasta que el repositorio esté en GitHub y la CI pase allí.
- **Verified (T-01):** `scripts/verify.ps1 -CI` completo en verde, exit 0, ocho etapas PASS. Evidencia en `docs/qa/T-01.md`.
- **Implemented:** harness en la rama `task/T-01-harness`. Ramas apiladas, ninguna fusionada con `main`: main → spec/001-aprobacion → plan/001-fase2 → task/T-01-harness.
- **Implemented (T-02):** esquema base y RLS en la rama `task/T-02-esquema-rls`, 142 pruebas pgTAP. Revisión independiente hecha (otro agente de la misma sesión): S-01, S-02, S-03, S-05 y S-06 resueltos. Evidencia en `docs/qa/T-02.md`.
- **Implemented (T-03):** núcleo de reservas en la rama `task/T-03-nucleo-reservas`: 410 pruebas pgTAP, 14 de integración (12 de concurrencia real), 24 mutaciones detectadas, revisión independiente aplicada. Detalle y decisiones por confirmar en `docs/qa/T-03.md`.
- **Implemented (T-04):** disponibilidad en la rama `task/T-04-disponibilidad`: `available_slots` y `available_days` públicas (solo horas y fechas), 471 pruebas pgTAP, 21 mutaciones (17 detectadas, 4 redundancias), revisión independiente aplicada. 62 días en 31 ms (típico) y 34 ms (peor caso medido como `anon`). Detalle en `docs/qa/T-04.md`.
- **Implemented (T-05):** acceso y cuentas en la rama `task/T-05-acceso-cuentas`: login, registro y recuperación con verificación por email, alta de salón por invitación, invitación y baja de empleados, reserva con enlace, Next.js 16 con proxy único, DE/EN/ES, 586 pruebas pgTAP, 54 E2E con Mailpit, 31 de 32 mutaciones detectadas, revisión independiente aplicada (incluida una fijación de sesión reproducida y corregida). Detalle en `docs/qa/T-05.md` y ADR-0004.
- **Implemented (T-06):** panel del salón en la rama `task/T-06-panel-salon`: servicios, asignación de empleados, horarios y ausencias, calendario día/semana/próximas, reserva por teléfono, cancelación, reasignación de reservas (encadenada, conserva el enlace) y perfil público; 633 pruebas pgTAP, 146 unitarias, 31 de integración, 88 E2E, 15 de 16 mutaciones detectadas, revisión independiente aplicada. **Pending (T-08): avisar al cliente al cancelar y enviar el enlace de una reserva interna.** Detalle en `docs/qa/T-06.md` y ADR-0005.
- **Implemented (T-07):** flujo público en la rama `task/T-07-flujo-publico`: reservar con calendario de días libres, ver, modificar y cancelar con enlace o cuenta, aviso de 12 h, límite por IP; 686 pruebas pgTAP, 179 unitarias, 31 de integración, 114 E2E, 20 de 20 mutaciones detectadas, revisión independiente aplicada. **Pending (T-08): enviar el enlace por email.** **Unknown (bloquea la puerta 3): el proxy del despliegue para el límite por IP.** Detalle en `docs/qa/T-07.md` y ADR-0006.
- **Implemented (T-08):** avisos por cola en la rama `task/T-08-notificaciones` (aprobada por el propietario el 2026-11-08): confirmación, cambio, cancelación y recordatorio de 48 h por email y SMS simulado, consentimiento de SMS, confirmación al cancelar y reasignar en el panel; 795 pruebas pgTAP, 234 unitarias, 39 de integración, 121 E2E, 19 de 20 mutaciones detectadas (la otra es equivalente), revisión independiente aplicada. **Unknown (bloquea la puerta 3): el planificador del despachador.** **Pending (bloquea SMS reales): verificar el teléfono, proveedor real y revisión legal.** Detalle en `docs/qa/T-08.md` y ADR-0007.
- **Implemented (T-09):** idiomas, PWA y derechos sobre los datos en la rama `task/T-09-idiomas-pwa-derechos` (**aprobada por el propietario el 2026-11-08**): fechas `06.11.2026` y 24 h, manifiesto + service worker de navegaciones + página sin conexión, exportar y anonimizar (owner y cliente), retención automática; 889 pruebas pgTAP, 240 unitarias, 39 de integración, 140 E2E, 35 de 39 mutaciones detectadas (3 equivalentes, 1 pendiente), revisión independiente aplicada (A-01 teléfono ya no une personas); verify limpio EXIT 0. Plazos de retención 24 meses / 90 días e interpretación de REQ-029 aceptados; **Pending:** revisión legal. Siguiente: T-10, que no se abre sin orden expresa. Detalle en `docs/qa/T-09.md` y ADR-0008.
- **Implemented (T-10, aprobada por el propietario el 2026-11-09):** verificación final en la rama `task/T-10-verificacion-final`: matriz de permisos 4.1 (55 celdas + 13 de «propias»), barrido axe y 375 px de todas las pantallas en tres idiomas, página 404 traducida, revisión de seguridad independiente aplicada (login CSRF de la confirmación de cuenta, SMS de cancelación del cliente, `service_role` sin escritura, idioma validado), 966 pruebas pgTAP, 240 unitarias, 39 de integración, 144 E2E, 11 de 11 mutaciones de permisos; verify limpio EXIT 0. **NFR-003 casi cumplido, no fiable:** Lighthouse Performance 0,94 a 0,96 en la mediana (la página de entrar 0,94; resto de categorías y LCP bien); repetir en entorno limpio. **Bloquea email real:** tope de emails por destinatario (R-03). Detalle en `docs/qa/T-10.md`.
- **Unknown (importante antes de la puerta 3):** el PostgreSQL local se cae con un segfault al ejecutar una función sin EXECUTE por SQL directo con SET ROLE. Por la API HTTP (PostgREST) no ocurre: 21 llamadas anónimas dieron 401 y la base siguió viva. Falta comprobar el servicio real.
- **Unknown:** la API pública de Auth distingue cuentas existentes (signup, otp, tiempo de recover); mitigado no entregando la clave anónima ni la URL al navegador. Falta comprobar el servicio real.
- **Decisión:** la baja de un empleado es `memberships.active`; T-05/T-06 cambiarán también `employees.active` en la misma función.
- **Decisión (ADR-0003):** Next.js 16.4.5 aceptado por el propietario. Sin verificar: posible cambio de middleware/proxy en T-05 y T-09.
- **Verified:** revisión independiente de T-01 (otro agente de la misma sesión); R-01, R-02, R-04 y R-05 corregidos. R-06 y R-08 aplazados.
- **Decisión técnica:** TypeScript fijado en 6.0.3 porque typescript-eslint 8.72.1 no soporta la 7.

## Decisiones aprobadas

- D-1 invitación, D-2 cuenta global, D-3 recordatorio 48 h.
- Huecos de 15 minutos y límites de REQ-028.
- Cancelación y modificación del cliente hasta 12 h antes.
- Modificación de fecha en un paso (REQ-033) y calendario de días libres (REQ-034).
- D-4: horizonte de 60 días, configurable por empresa entre 7 y 180.
- REQ-033: el cliente cambia día, hora y empleado, no el servicio, y solo él.
- Plan de la fase 2 aprobado (puerta 2). Orden: T-01 a T-10; parar tras T-01 para revisión.

## Decisiones abiertas

- D-W3 (proveedor de WhatsApp): se decide en la fase 0 de SPEC-002 con tarifas oficiales.
- Interpretación por confirmar: página intermedia con botón en los enlaces de confirmación (T-05), sin coste de proveedor.

## Aceptado el 2026-11-07

- **Alcance del MVP (2026-11-07): vía gratuita, sin pagos de terceros.** SMS simulados, email en Mailpit y WhatsApp solo con el enlace `wa.me`. Los niveles B y C de SPEC-002 y cualquier proveedor de pago quedan después del MVP. Orden de commits en `docs/qa/aprobaciones.md`.
- **SPEC-002 (reserva por WhatsApp) aprobada, aplazada salvo el nivel A**, con D-W1, D-W2, D-W4 y D-W5 como recomendadas. Fases: F0 decisiones, F1 núcleo después de T-08, F2 gestión, F3 proveedor real (exige autorización expresa y revisión legal; nada de gasto ni despliegue hasta entonces). Pending: enlace `wa.me` del nivel A, junto a T-07.

- Riesgo de agotar el límite de reservas por email sin verificarlo (T-03).
- Pending: confirmación al cancelar y reasignar en el panel (ADR-0005), junto con T-08.

## Fase posterior

- Reglas de cancelación distintas para clientes habituales y nuevos.

Ver `docs/adr/` y `specs/001-reservafacil-v1.md`.
- **Plan de SPEC-002 aprobado por el propietario el 2026-11-09** (`docs/plan/002-whatsapp-plan.md`): T-11 enlace `wa.me`, T-12 núcleo del chat, T-13 gestión, T-14 verificación, todo con proveedor simulado y sin coste; F3 (proveedor real) fuera. F0: las tarifas oficiales de Meta cambian D-W2 (mensajes de servicio: 1.000 gratis al mes desde el 1-oct-2026; plantillas de utilidad de pago); importe para Suiza Unknown.
- **Implemented (T-11, aprobada por el propietario el 2026-11-09):** botón «Reservar por WhatsApp» (enlace `wa.me`) en el perfil público con el número propio del salón, que edita el owner; pgTAP 21 (10), 5 unitarias, 4 E2E, 11 de 11 mutaciones; autorrevisión (no independiente: no hay superficie nueva). Detalle en `docs/qa/T-11.md`.
