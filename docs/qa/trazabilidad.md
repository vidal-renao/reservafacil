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
| REQ-009 | Disponibilidad | T-04 | | |
| REQ-010 | Calendario interno | T-06 | | |
| REQ-011 | Crear reserva | T-03, T-07 | | |
| REQ-012 | Sin reservas dobles | T-03 | | |
| REQ-013 | Reserva interna | T-03, T-06 | | |
| REQ-014 | Cancelación del cliente | T-03, T-07 | | |
| REQ-015 | Cancelación tardía | T-03, T-07 | | |
| REQ-016 | Cancelación del salón | T-03, T-06 | | |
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
| REQ-033 | Modificar fecha | T-03, T-07 | | |
| REQ-034 | Calendario de días libres | T-04, T-07 | | |
| REQ-024 | Aislamiento | T-02, T-03, T-10 | PARCIAL (T-02): RLS forzada en las tablas de T-02, probada con dos empresas y seis actores, y mutaciones de lectura y escritura detectadas (dos equivalentes, ver T-02.md). Faltan las tablas de T-03 en adelante. `00_`, `02_` | [T-02](T-02.md) |
| REQ-025 | Permisos por rol | T-10 | | |
| REQ-026 | Validación | T-03, T-05 | | |
| REQ-027 | Auditoría | T-03 | | |
| REQ-028 | Límites de uso | T-03 | | |
| REQ-029 | Derechos sobre los datos | T-09 | | |
| NFR-001 | Accesibilidad | T-07, T-10 | | |
| NFR-002 | Responsive | T-01 (base), T-07, T-10 | tests/e2e/home.spec.ts (página inicial a 375 px) | [T-01](T-01.md) |
| NFR-003 | Rendimiento | T-10 | | |
| NFR-004 | Errores | T-07 | | |
