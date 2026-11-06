# Trazabilidad REQ → tarea → prueba → evidencia

Creada en T-01. Cada tarea rellena sus filas con la prueba y el enlace a su evidencia. Vacío = no verificado.

| ID | Requisito | Tarea | Prueba | Evidencia |
|---|---|---|---|---|
| REQ-001 | Alta por invitación (D-1) | T-02, T-05 | PARCIAL (T-02): tabla `private.company_invitations`, hash de 32 bytes y acceso solo desde servidor. Falta el flujo de alta (T-05). `supabase/tests/01_schema_constraints.test.sql`, `00_rls_catalog.test.sql` | [T-02](T-02.md) |
| REQ-002 | Invitar empleados | T-02, T-05 | PARCIAL (T-02): `staff_invitations` con hash, caducidad y lectura solo del owner (sin `token_hash`). Falta el flujo de aceptación (T-05). `01_`, `02_rls_two_companies.test.sql` | [T-02](T-02.md) |
| REQ-003 | Login de personal | T-05 | | |
| REQ-004 | Cuenta de cliente (D-2) | T-05 | | |
| REQ-005 | Reserva con enlace | T-05 | | |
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
| REQ-030 | Baja de empleado | T-02, T-05 | PARCIAL (T-02): la baja corta el acceso en la siguiente consulta y no se puede dejar la empresa sin owner. Falta el flujo de baja y reasignación de reservas (T-05/T-06). `01_`, `02_` | [T-02](T-02.md) |
| REQ-031 | Acceso de cliente | T-05 | | |
| REQ-032 | Perfil público | T-06, T-07 | | |
| REQ-033 | Modificar fecha | T-03, T-07 | PARCIAL (T-03): modificación atómica, la antigua se mantiene si falla, mismas reglas de solape, 12 h. Concurrencia por id y por enlace, intercambio cruzado y contra cancelar. Faltan pantallas (T-07), avisos (T-08). `07_`, `bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-034 | Calendario de días libres | T-04, T-07 | PARCIAL (T-04): `available_days` devuelve los días con algún hueco para el servicio y el empleado elegidos, acotado a 62 días y al horizonte, sin datos de reservas ni ausencias; 31 ms en el caso típico y 34 ms en el peor medido como `anon`. Falta el calendario visual accesible (T-07). `11_availability.test.sql`, `tests/integration/availability-performance.test.ts` | [T-04](T-04.md) |
| REQ-024 | Aislamiento | T-02, T-03, T-10 | PARCIAL (T-02): RLS forzada en las tablas de T-02, probada con dos empresas y seis actores, y mutaciones de lectura y escritura detectadas (dos equivalentes, ver T-02.md). T-03 añade `bookings` y `audit_log` (`08_bookings_rls.test.sql`). Faltan las tablas de T-03 en adelante. `00_`, `02_` | [T-02](T-02.md) |
| REQ-025 | Permisos por rol | T-10 | | |
| REQ-026 | Validación | T-03, T-05 | | |
| REQ-027 | Auditoría | T-03 | PARCIAL (T-03): crear, cancelar, modificar y cambio de rol auditados; solo inserción también para postgres; referencia opaca. `04_audit_log.test.sql`, `07_`. Falta el borrado de datos de un cliente (T-09) | [T-03](T-03.md) |
| REQ-028 | Límites de uso | T-03 | PARCIAL (T-03): límites por IP y por email, teléfono y cuenta, serializados, normalizados y que fallan cerrados; 25 peticiones simultáneas dan 10. Faltan los límites de SMS (T-08). `06_`, `10_`, `bookings-concurrency.test.ts` | [T-03](T-03.md) |
| REQ-029 | Derechos sobre los datos | T-09 | | |
| NFR-001 | Accesibilidad | T-07, T-10 | | |
| NFR-002 | Responsive | T-01 (base), T-07, T-10 | tests/e2e/home.spec.ts (página inicial a 375 px) | [T-01](T-01.md) |
| NFR-003 | Rendimiento | T-10 | | |
| NFR-004 | Errores | T-07 | | |
