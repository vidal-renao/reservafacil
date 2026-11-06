# PLAN-001: Fase 2 de ReservaFácil v1

**Estado:** Approved por el propietario el 2026-11-06 (puerta 2), con D-4 = 60 días y REQ-033 = día, hora y empleado, no servicio, y solo el cliente.
**Fecha:** 2026-11-06
**Base:** SPEC-001 aprobada (rama `spec/001-aprobacion`), ADR-0001 y ADR-0002 (propuesto).
**Autor:** coordinator. Sin revisión independiente todavía: el rol `reviewer` no se ha ejecutado como agente real sobre este plan.

## 1. Arquitectura

```
Navegador (PWA, DE/EN/ES)
   │  HTML + Server Actions
   ▼
Next.js App Router (Node, TypeScript strict)
   ├─ Zod en cada límite (formularios, params, RPC)
   ├─ Cliente Supabase con la sesión del usuario  → tablas con RLS
   ├─ Cliente con service role (solo servidor)    → RPC públicas de escritura
   └─ /api/jobs/dispatch (secreto compartido)     → envía la cola de avisos
   ▼
Supabase local (PostgreSQL 17, Auth, Mailpit)
   ├─ Tablas con RLS forzada
   ├─ Restricción EXCLUDE: sin solapes por empleado
   ├─ Funciones SQL: disponibilidad, reservar, cancelar, modificar
   ├─ pg_cron cada 15 min: encola recordatorios
   └─ Cola de avisos (outbox) + SMS simulados en tabla
```

| Pieza | Elección | Motivo |
|---|---|---|
| Web | Next.js App Router, Server Components y Server Actions | Una base de código para web y PWA; la lógica vive en el servidor (constitución 3). |
| Datos y auth | Supabase con `@supabase/ssr` | Auth, RLS y PostgreSQL real en local. |
| Validación | Zod | Constitución 4. |
| Idiomas | next-intl, rutas `/{locale}/...`, DE por defecto | REQ-022 y REQ-032. |
| Estilos | Tailwind CSS | Responsive a 375 px sin CSS a medida. |
| Calendario visual | Componente propio sobre una rejilla accesible (patrón grid de WAI-ARIA) | Evita dependencias grandes; controla teclado y foco (NFR-001). |
| PWA | `manifest.webmanifest` y service worker escrito a mano, solo con página offline | REQ-023 sin librerías (constitución 10). |
| Pruebas | Vitest (unitarias e integración), pgTAP con `supabase test db` (RLS y restricciones), Playwright con axe (E2E), Lighthouse CI (NFR-003) | Cada nivel que pide la especificación. |

Las versiones exactas de cada paquete se fijan en T-01, sin rangos `^`. Detalle de decisiones en ADR-0002.

### 1.1 Decisiones de diseño clave

1. **La disponibilidad se calcula en SQL, en un único sitio.** `private.free_slots()` sirve a la vista de huecos (REQ-009), al calendario de días (REQ-034) y a la revalidación al reservar o modificar (REQ-011, REQ-033). La aplicación nunca recalcula reglas por su cuenta.
2. **Las escrituras públicas pasan por el servidor.** Reservar, cancelar y modificar como cliente o con enlace son funciones `SECURITY DEFINER` con `EXECUTE` solo para `service_role`. Las llama una Server Action que valida con Zod y pasa la IP real para REQ-028. Las lecturas públicas (huecos y días) sí se conceden a `anon`.
3. **La base de datos impide la doble reserva.** `EXCLUDE USING gist (employee_id WITH =, period WITH &&) WHERE (status = 'confirmed')` sobre `tstzrange` `[inicio, fin)`.
4. **Modificar es una transacción.** Ver 2.3.
5. **Avisos por cola.** Reservar escribe en `notification_outbox` dentro de la misma transacción; un despachador los envía después. Un fallo de SMS nunca deshace la reserva (REQ-017).

## 2. Modelo de datos

Todas las tablas viven en `public` con RLS activada y forzada, salvo las del esquema `private`, que no se expone en la API. Todas las claves son `uuid` salvo la auditoría. Toda tabla de empresa lleva `company_id` y `UNIQUE (company_id, id)` para las claves foráneas compuestas.

| Tabla | Columnas principales | Restricciones |
|---|---|---|
| `companies` | `slug`, `name`, `address`, `phone`, `timezone` (`Europe/Zurich`), `booking_horizon_days` (60) | `slug` único y con formato; horizonte entre 7 y 180 (D-4) |
| `private.company_invitations` | `token_hash`, `expires_at`, `used_at` | Un solo uso, 7 días (REQ-001) |
| `memberships` | `company_id`, `user_id`, `role` (`owner`/`employee`), `active` | PK `(company_id, user_id)`; trigger que impide dejar una empresa sin `owner` activo (REQ-030) |
| `staff_invitations` | `company_id`, `email`, `token_hash`, `expires_at`, `accepted_at` | 7 días (REQ-002) |
| `employees` | `company_id`, `user_id`, `display_name`, `active`, `sort_order` | `sort_order` da el orden estable de «cualquier empleado» (REQ-011) |
| `services` | `company_id`, `name`, `duration_min`, `price_chf`, `active` | `duration_min` > 0, ≤ 480 y múltiplo de 15 (REQ-006) |
| `employee_services` | `company_id`, `employee_id`, `service_id` | FK compuestas con `company_id` |
| `weekly_schedules` | `employee_id`, `weekday`, `start_time`, `end_time` | `EXCLUDE` contra tramos solapados del mismo día (REQ-008) |
| `absences` | `employee_id`, `period tstzrange` | — |
| `customers` | `company_id`, `user_id` (opcional), `name`, `email` (citext), `phone`, `locale`, `sms_consent`, `sms_consent_at`, `sms_consent_source` (`customer`/`staff_declared`), `sms_consent_actor`, `anonymized_at` | Un cliente por empresa (D-2); `UNIQUE (company_id, user_id)` |
| `bookings` | `company_id`, `customer_id`, `employee_id`, `service_id`, `period tstzrange` (UTC), `status` (`confirmed`/`cancelled`/`rescheduled`), `source` (`public`/`internal`), `rescheduled_from_id`, `cancelled_by_ref`, `cancelled_at` | `EXCLUDE` de 1.1.3; FK compuestas; `period` no vacío y alineado a 15 min; `rescheduled_from_id` único |
| `private.booking_tokens` | `booking_id`, `token_hash` (SHA-256 de 32 bytes aleatorios), `expires_at` | Único por hash (REQ-005) |
| `notification_outbox` | `company_id`, `booking_id`, `channel`, `kind` (`confirmation`/`reminder`/`cancellation`/`rescheduled`), `idempotency_key`, `status`, `attempts`, `last_error` | `idempotency_key` única: `reminder:{booking_id}` impide duplicados (REQ-018) |
| `private.sms_simulated` | `outbox_id`, `to_phone`, `body`, `created_at` | Solo se escribe con `SMS_PROVIDER=simulated` (REQ-019) |
| `private.rate_limit_hits` | `scope` (`ip`/`email`/`phone`/`company_sms`), `key_hash`, `created_at` | Ventanas deslizantes de REQ-028; límites en `private.settings` |
| `audit_log` | `id bigint`, `company_id`, `actor_ref`, `action`, `entity`, `entity_id`, `at` | Solo inserción: `REVOKE UPDATE, DELETE` a todos los roles y trigger que lanza error, también con service role (REQ-027) |
| `private.actor_refs` | `actor_ref`, `user_id` o `customer_id` | Borrar la fila hace irresoluble el actor sin tocar la auditoría (REQ-029) |

### 2.1 Funciones

| Función | Acceso | Uso |
|---|---|---|
| `public.available_slots(slug, service_id, employee_id?, day)` | `anon`, `authenticated` | Inicios libres de un día; solo horas, sin datos de otras reservas (REQ-009) |
| `public.available_days(slug, service_id, employee_id?, from, to)` | `anon`, `authenticated` | Días con al menos un hueco, acotado a 62 días por llamada y al horizonte (REQ-034) |
| `public.book_public(...)` | `service_role` | Reserva de cliente con cuenta, con enlace o anónima (REQ-011, REQ-028) |
| `public.book_internal(...)` | `authenticated` con rol | Reserva interna (REQ-013) |
| `public.cancel_as_customer(booking_id, token?)` | `service_role` | Límite de 12 h (REQ-014, REQ-015) |
| `public.cancel_as_staff(booking_id)` | `authenticated` con rol | Sin límite (REQ-016) |
| `public.reschedule_as_customer(booking_id, token?, new_start, employee_id?)` | `service_role` | REQ-033 |
| `private.enqueue_reminders()` | `pg_cron`, cada 15 min | REQ-018 |

Todas usan `SET search_path = ''`, comprueban empresa, token o rol antes de actuar y devuelven códigos de error estables (`slot_taken`, `too_late`, `not_found`...), nunca mensajes internos (REQ-026).

### 2.2 Zona horaria

Los horarios se guardan como hora local más `weekday`; las reservas, en UTC. `free_slots` genera los inicios en `Europe/Zurich` con `AT TIME ZONE`, descarta horas locales inexistentes (marzo) y, en la hora repetida de octubre, se queda con la primera aparición (REQ-009). Pruebas con fechas fijas del 29.03.2026 y del 25.10.2026.

### 2.3 Modificación atómica (REQ-033)

```
BEGIN
  SELECT ... FROM bookings WHERE id = $old FOR UPDATE      -- serializa modificaciones simultáneas
  comprobar: titular, status = 'confirmed', now() <= lower(period) - 12 h
  comprobar: hueco nuevo dentro de free_slots, ignorando la propia reserva antigua
  UPDATE bookings SET status = 'rescheduled' WHERE id = $old -- libera su rango en el EXCLUDE
  INSERT INTO bookings (... rescheduled_from_id = $old)     -- si choca con otra reserva: error y ROLLBACK
  UPDATE private.booking_tokens SET booking_id = $new, expires_at = upper(nuevo period)
  INSERT outbox (rescheduled), audit_log (booking.rescheduled)
COMMIT
```

Si el `INSERT` falla, la transacción entera se deshace y la reserva antigua sigue `confirmed` y sin cambios. La segunda de dos modificaciones simultáneas espera al bloqueo, encuentra `rescheduled` y devuelve `not_modifiable`. El hueco nuevo puede solapar con el antiguo porque el antiguo deja de estar `confirmed` antes del `INSERT` dentro de la misma transacción.

## 3. RLS

Funciones auxiliares en `private`, `SECURITY DEFINER` y `STABLE`: `is_member(company_id)`, `is_owner(company_id)`, `my_employee_id(company_id)`. Solo cuentan membresías con `active = true`, así la baja de un empleado corta el acceso en la siguiente petición (REQ-030).

| Tabla | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `companies` | Miembros. El perfil público sale por una vista `public_company_profiles` con solo columnas públicas | UPDATE: owner |
| `memberships` | Miembros de la empresa | Owner (con trigger del último owner) |
| `staff_invitations` | Owner | Owner |
| `employees`, `services`, `employee_services` | Miembros. Lo público, vía funciones | Owner |
| `weekly_schedules`, `absences` | Owner: todos; employee: los suyos | Igual que SELECT |
| `customers` | Owner: empresa; employee: clientes con reservas suyas; cliente: filas con `user_id = auth.uid()` | Solo funciones; el cliente puede retirar su consentimiento (REQ-021) |
| `bookings` | Owner: empresa; employee: las suyas; cliente: las de sus filas de `customers` | Sin políticas de escritura: solo funciones |
| `notification_outbox` | Owner | Sin políticas: solo funciones y despachador |
| `audit_log` | Owner de la empresa | Sin políticas: solo funciones; UPDATE y DELETE revocados |
| Esquema `private` | Sin acceso de `anon` ni `authenticated` | — |

Cada tabla tiene pruebas pgTAP de permitir y denegar con dos empresas, A y B, y con los cinco actores de la matriz 4.1 (REQ-024, REQ-025). `supabase db lint` y una prueba que recorre `pg_class` comprueban que ninguna tabla de `public` queda sin RLS forzada.

## 4. Riesgos

| # | Riesgo | Impacto | Mitigación |
|---|---|---|---|
| R-1 | Una política RLS mal escrita filtra datos entre empresas | Alto | pgTAP con dos empresas por tabla; prueba de catálogo que exige RLS forzada; revisión de `reviewer` en T-02 y T-03 |
| R-2 | Una función `SECURITY DEFINER` olvida comprobar empresa o token | Alto | `search_path = ''`; pruebas de petición forzada por función; `EXECUTE` revocado a `PUBLIC` |
| R-3 | Errores con el cambio de hora | Medio | Disponibilidad solo en SQL; pruebas fijas de marzo y octubre |
| R-4 | Carreras al reservar o modificar | Alto | `EXCLUDE` + `FOR UPDATE`; prueba de 20 peticiones simultáneas y de dos modificaciones simultáneas contra PostgreSQL real |
| R-5 | Envío real de SMS o email por error | Alto (coste) | Proveedor real solo con `SMS_REAL_ENABLED=true`; prueba que bloquea la red; Mailpit en local |
| R-6 | El calendario de días es lento al recorrer 60 días × empleados | Medio | Una sola llamada por mes, cálculo con `generate_series` en SQL e índice gist; medir en T-04 con datos de prueba |
| R-7 | La IP para REQ-028 se falsea con cabeceras | Medio | Solo se confía en la cabecera del proxy configurado; en local, la IP de la conexión |
| R-8 | La disponibilidad mostrada se queda vieja | Bajo | El servidor revalida siempre; el error `slot_taken` refresca huecos y calendario |
| R-9 | Lighthouse 95 en las cuatro categorías es exigente | Medio | Página pública como Server Component sin JS de cliente salvo el calendario; medir desde T-07 |
| R-10 | Supabase CLI 2.95.4 frente a 3.0.0 disponible | Bajo | Se queda en 2.95.4 en local y se fija la misma versión en CI; actualizar solo con una tarea propia |

## 5. Plan de tareas (10)

Cada tarea va en su propia rama, con TDD y `scripts/verify.ps1` en verde antes de pedir revisión. Evidencia en `docs/qa/T-XX.md`.

| Tarea | Rol | Requisitos | Depende de | Hecho cuando |
|---|---|---|---|---|
| **T-01 Harness** | implementer | — | — | `package.json` con versiones fijadas, Next.js con TS strict, ESLint, Vitest, Playwright, pgTAP; `verify.ps1` pasa sin etapas pendientes; CI definida |
| **T-02 Esquema base y RLS** | db-architect | REQ-001, 002, 006, 007, 008, 024, 030 | T-01 | Migraciones de empresas, membresías, invitaciones, empleados, servicios, horarios, ausencias y clientes; pgTAP de permitir y denegar con dos empresas |
| **T-03 Núcleo de reservas en BD** | db-architect | REQ-011, 012, 013, 014, 015, 016, 027, 028, 033 | T-02 | Tabla `bookings`, `EXCLUDE`, auditoría, límites y funciones de reservar, cancelar y modificar; prueba de 20 peticiones simultáneas y de modificación concurrente |
| **T-04 Disponibilidad** | db-architect | REQ-009, 034 (datos), D-4 | T-02 | `free_slots`, `available_slots` y `available_days` con pruebas fijas de cambio de hora y medida de rendimiento |
| **T-05 Acceso y cuentas** | implementer | REQ-001, 002, 003, 004, 005, 030, 031 | T-02 | Login, registro, verificación y recuperación de cliente, invitaciones y enlaces de reserva; E2E con Mailpit |
| **T-06 Panel del salón** | implementer + frontend-designer | REQ-006, 007, 008, 010, 013, 016, 032 | T-03, T-04, T-05 | Servicios, empleados, horarios, ausencias, calendario día/semana a 375 px, reserva interna y cancelación del salón |
| **T-07 Flujo público** | frontend-designer + implementer | REQ-011, 014, 015, 032, 033, 034, NFR-001, 002, 004 | T-03, T-04, T-05 | Perfil público, calendario de días libres, huecos, reservar, cancelar, modificar y «mis reservas»; E2E, axe y teclado |
| **T-08 Notificaciones** | implementer | REQ-017, 018, 019, 020, 021 | T-03 | Outbox, despachador, SMS simulado, email a Mailpit, `pg_cron` de recordatorios y consentimiento; prueba que bloquea la red |
| **T-09 Idiomas, PWA y derechos** | implementer + docs-keeper | REQ-022, 023, 029 | T-06, T-07 | Paridad de claves DE/EN/ES, manifest, service worker y offline; exportar y anonimizar; ADR de retención |
| **T-10 Verificación final** | reviewer + docs-keeper | REQ-025, NFR-001, 002, 003 | T-01 a T-09 | Una prueba por celda de la matriz 4.1, Lighthouse, informe en `docs/qa/` y revisión de seguridad independiente |

T-03 y T-04 pueden ir en paralelo en worktrees separados; también T-05 con ambas, y T-08 con T-06 y T-07.

### 5.1 Trazabilidad

Todos los REQ-001 a REQ-034 y NFR-001 a NFR-004 tienen tarea. La matriz completa REQ → prueba → evidencia se crea en T-01 como `docs/qa/trazabilidad.md` y se rellena en cada tarea.

## 6. CI

`.github/workflows/ci.yml`, en cada push y pull request:

1. Checkout, Node 24 (de `.nvmrc`) y `npm ci`.
2. Supabase CLI 2.95.4 y `supabase start` sin Studio ni imgproxy.
3. `pwsh scripts/verify.ps1 -CI`.
4. Sube el informe de Playwright si falla.

Sin secretos: usa solo las claves locales que genera `supabase start` en el propio runner. Sin despliegue (puerta 3). El repositorio aún no tiene remoto en GitHub, así que la CI no se ejecutará hasta que lo añadas. Las acciones se fijan por SHA en T-01.

## 7. scripts/verify.ps1

Un solo script para local (Windows PowerShell 5.1) y CI (pwsh en Linux). Etapas:

| Etapa | Qué comprueba |
|---|---|
| hygiene | Ningún `.env*` versionado salvo `.env.example`; ninguna clave con pinta de secreto en archivos versionados; la especificación en estado Approved |
| lint, typecheck, unit | `npm run lint`, `npm run typecheck`, `npm run test:unit` |
| db | `supabase db lint` y `supabase test db` (pgTAP) |
| integration | `npm run test:integration` contra Supabase local |
| e2e | `npm run test:e2e` (se omite con `-Fast`) |

Salida: `0` todo verde, `1` algún fallo, `2` hay etapas pendientes porque aún no existe el harness. Hoy devuelve `2`: solo puede pasar `hygiene` hasta T-01.

## 8. Decisiones que necesito de ti

1. **Aprobar el plan, la arquitectura (ADR-0002), la CI y `scripts/verify.ps1`.**
2. **D-4 horizonte de reserva:** propuesta de 60 días, configurable por empresa entre 7 y 180.
3. **REQ-033, alcance de «modificar la fecha»:** he entendido que el cliente puede cambiar día y hora, y también de empleado si otro realiza el mismo servicio, pero no de servicio. El personal no usa esta función en la v1. Confírmalo o corrígelo.

© VIDAL ECOSYSTEM
