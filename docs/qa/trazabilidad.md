# Trazabilidad REQ → tarea → prueba → evidencia

Creada en T-01. Cada tarea rellena sus filas con la prueba y el enlace a su evidencia. Vacío = no verificado.

| ID | Requisito | Tarea | Prueba | Evidencia |
|---|---|---|---|---|
| REQ-001 | Alta por invitación (D-1) | T-02, T-05 | HECHO (T-02, T-05): comando `scripts/create-company-invitation.mjs` (256 bits, solo el hash, 7 días, solo base local), alta atómica, invitación caducada/usada/manipulada rechazada sin crear datos, slug duplicado o reservado sin consumirla, una sola ganadora con 10 aceptaciones simultáneas. `12_`, `onboarding-concurrency.test.ts`, `company-invitation-command.test.ts`, `onboarding.spec.ts` | [T-05](T-05.md) |
| REQ-002 | Invitar empleados | T-02, T-05 | HECHO (T-02, T-05): el owner invita por email (enlace sobre `APP_URL`, 7 días, máximo 20 pendientes), aceptar exige el email verificado y coincidente; un enlace reenviado no da acceso ni consume la invitación. `13_`, `staff.spec.ts` | [T-05](T-05.md) |
| REQ-003 | Login de personal | T-05, T-06 | PARCIAL (T-05): login con error genérico idéntico, sesión caducada vuelve al login y un usuario sin empresa ve un aviso y ningún dato. Falta mostrar el calendario de la empresa (T-06). `access.spec.ts` | [T-05](T-05.md) |
| REQ-004 | Cuenta de cliente (D-2) | T-05, T-07 | PARCIAL (T-05): cuenta de cliente con vinculación al leer por email verificado (sin verificar no ve nada) y `/account` con sus reservas (`my_bookings`). Falta cancelar y modificar desde la cuenta (T-07). `14_`, `security.spec.ts` | [T-05](T-05.md) |
| REQ-005 | Reserva con enlace | T-05, T-07 | PARCIAL (T-05): token de 256 bits solo como hash, caduca al terminar la cita, página del enlace sin datos personales, mismo mensaje para caducado/manipulado, `Referrer-Policy: no-referrer`, y correo con el enlace probado contra Mailpit. Falta enviarlo al reservar y cancelar/modificar con el enlace (T-07). `14_`, `booking-link.spec.ts`, `email.test.ts` | [T-05](T-05.md) |
| REQ-006 | Servicios | T-02, T-06 | PARCIAL (T-02): restricciones de duración y precio y permisos del owner. Faltan las pantallas (T-06). `01_`, `02_` | [T-02](T-02.md) |
| REQ-007 | Servicios por empleado | T-02, T-06 | PARCIAL (T-02): `employee_services` con claves compuestas y permisos. Falta ocultar servicios sin empleados en la página pública (T-06/T-07). `01_`, `02_` | [T-02](T-02.md) |
| REQ-008 | Horarios y ausencias | T-02, T-06 | PARCIAL (T-02): horarios sin solapes (EXCLUDE), ausencias válidas y permisos owner/employee. Falta el aviso de ausencia sobre reserva activa (T-03). `01_`, `02_` | [T-02](T-02.md) |
| REQ-009 | Disponibilidad | T-03, T-04 | T-03 y T-04 (base de datos): regla de hueco y `available_slots`; solo huecos en los que el servicio cabe entero, sin ausencias, reservas, horas pasadas ni días fuera del horizonte. Cambios de hora de 2026 con reloj fijo; un oráculo independiente coincide en 16 combinaciones. Faltan las pantallas (T-07). `05_slot_rules.test.sql`, `11_availability.test.sql` | [T-04](T-04.md) |
| REQ-010 | Calendario interno | T-06 | | |
| REQ-011 | Crear reserva | T-03, T-07 | PARCIAL (T-03): `book_public` valida todas las reglas en el servidor, asigna «cualquier empleado» en orden estable y registra la auditoría. Faltan pantallas (T-07) y email/SMS (T-08). `06_`, `08_`, `tests/integration/bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-012 | Sin reservas dobles | T-03 | T-03 (base de datos): restricción EXCLUDE y 20 peticiones simultáneas crean una sola reserva; con «cualquier empleado», tantas como empleados libres. 6 rondas, 8 de 8 ejecuciones. `03_`, `bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-013 | Reserva interna | T-03, T-06 | PARCIAL (T-03): `book_internal` con las mismas reglas, consentimiento declarado por el personal con actor y fecha. Faltan pantallas (T-06). `07_booking_changes.test.sql` | [T-03](T-03.md) |
| REQ-014 | Cancelación del cliente | T-03, T-07 | PARCIAL (T-03): límite de 12 h en tiempo absoluto, exactamente 12 h permitido, idempotente. Faltan pantallas (T-07). `07_` | [T-03](T-03.md) |
| REQ-015 | Cancelación tardía | T-03, T-07 | PARCIAL (T-03): rechazo en el servidor con menos de 12 h. Falta mostrar el contacto y el aviso previo (T-07). `07_` | [T-03](T-03.md) |
| REQ-016 | Cancelación del salón | T-03, T-06 | PARCIAL (T-03): `cancel_as_staff` sin límite de tiempo, con actor y auditoría. Faltan el aviso al cliente (T-08) y las pantallas (T-06). `07_` | [T-03](T-03.md) |
| REQ-017 | SMS de confirmación | T-08 | | |
| REQ-018 | SMS de recordatorio (D-3) | T-08 | | |
| REQ-019 | SMS simulados | T-08 | | |
| REQ-020 | Email | T-08 | | |
| REQ-021 | Consentimiento de SMS | T-08 | | |
| REQ-022 | Idiomas | T-09 | | |
| REQ-023 | PWA | T-09 | | |
| REQ-030 | Baja de empleado | T-02, T-05, T-06 | PARCIAL (T-02, T-05): una función da de baja membresía y ficha a la vez, respeta al último owner, cuenta las reservas futuras y corta el acceso en la siguiente petición (E2E). Falta reasignar o cancelar esas reservas desde el panel (T-06). `13_`, `staff.spec.ts` | [T-05](T-05.md) |
| REQ-031 | Acceso de cliente | T-05 | HECHO (T-05): registro, verificación por email (enlace con `token_hash`, válido desde cualquier dispositivo), inicio de sesión y recuperación de contraseña, con respuestas indistinguibles en pantalla. Pending: la API pública de Auth y el tiempo de respuesta sí distinguen cuentas (ver T-05.md). `access.spec.ts` | [T-05](T-05.md) |
| REQ-032 | Perfil público | T-06, T-07 | | |
| REQ-033 | Modificar fecha | T-03, T-07 | PARCIAL (T-03): modificación atómica, la antigua se mantiene si falla, mismas reglas de solape, 12 h. Concurrencia por id y por enlace, intercambio cruzado y contra cancelar. Faltan pantallas (T-07), avisos (T-08). `07_`, `bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-034 | Calendario de días libres | T-04, T-07 | PARCIAL (T-04): `available_days` devuelve los días con algún hueco para el servicio y el empleado elegidos, acotado a 62 días y al horizonte, sin datos de reservas ni ausencias; 31 ms en el caso típico y 34 ms en el peor medido como `anon`. Falta el calendario visual accesible (T-07). `11_availability.test.sql`, `tests/integration/availability-performance.test.ts` | [T-04](T-04.md) |
| REQ-024 | Aislamiento | T-02, T-03, T-10 | PARCIAL (T-02): RLS forzada en las tablas de T-02, probada con dos empresas y seis actores, y mutaciones de lectura y escritura detectadas (dos equivalentes, ver T-02.md). T-03 añade `bookings` y `audit_log` (`08_bookings_rls.test.sql`). Faltan las tablas de T-03 en adelante. `00_`, `02_` | [T-02](T-02.md) |
| REQ-025 | Permisos por rol | T-10 | | |
| REQ-026 | Validación | T-03, T-05 | PARCIAL (T-05): todas las acciones de la aplicación validan con Zod y no exponen errores internos (`schemas`, 57 pruebas unitarias). Faltan las acciones de T-06 y T-07. `access-lib.test.ts` | [T-05](T-05.md) |
| REQ-027 | Auditoría | T-03 | PARCIAL (T-03): crear, cancelar, modificar y cambio de rol auditados; solo inserción también para postgres; referencia opaca. `04_audit_log.test.sql`, `07_`. Falta el borrado de datos de un cliente (T-09) | [T-03](T-03.md) |
| REQ-028 | Límites de uso | T-03 | PARCIAL (T-03): límites por IP y por email, teléfono y cuenta, serializados, normalizados y que fallan cerrados; 25 peticiones simultáneas dan 10. Faltan los límites de SMS (T-08). `06_`, `10_`, `bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-029 | Derechos sobre los datos | T-09 | | |
| NFR-001 | Accesibilidad | T-07, T-10 | | |
| NFR-002 | Responsive | T-01 (base), T-07, T-10 | tests/e2e/home.spec.ts (página inicial a 375 px) | [T-01](T-01.md) |
| NFR-003 | Rendimiento | T-10 | | |
| NFR-004 | Errores | T-07 | | |
