# Registro de aprobaciones del propietario

Auditoría y aprobación de T-01 a T-06 ordenadas por el propietario en chat el 2026-11-07. Auditoría hecha leyendo `docs/qa/T-01.md` a `T-06.md`, los ADR y el historial de Git. **No se volvió a ejecutar `verify.ps1`** en esta auditoría: otra sesión usa el mismo Supabase local y los mismos puertos, y se confía en la evidencia registrada de cada tarea (verify limpio con EXIT 0 en cada una).

## Tareas

| Tarea | Resultado | Aprobada | Condiciones |
|---|---|---|---|
| T-01 Harness | Verify limpio EXIT 0, revisión independiente aplicada | Sí | CI Pending (sin remoto en GitHub); R-06 y R-08 aplazados |
| T-02 Esquema y RLS | 142 pgTAP, revisión aplicada | Sí | CI Pending; segfault local de PostgreSQL por confirmar |
| T-03 Núcleo de reservas | 410 pgTAP, 24 de 24 mutaciones detectadas | Sí | Decisiones 1 a 3 y 5 a 9 aceptadas tal como están implementadas; la 4 se resuelve abajo |
| T-04 Disponibilidad | 471 pgTAP, revisión aplicada | Sí | Entradas inválidas devuelven vacío (decisión 1 aceptada) |
| T-05 Acceso y cuentas | 586 pgTAP, 54 E2E, revisión aplicada | Sí, con cambio | Página intermedia en los enlaces de confirmación (abajo); A-16 y la clave de Server Actions siguen Pending |
| T-06 Panel del salón | 633 pgTAP, 88 E2E, revisión aplicada | Sí, con cambio | Confirmación al cancelar y reasignar (abajo); REQ-016 y enlace de reserva interna Pending en T-08 |

## Decisiones del propietario (2026-11-07)

1. **Email sin verificar y límite de 3 reservas activas (T-03, punto 4):** se **acepta el riesgo** en la v1. Queda anotado como riesgo conocido para revisar antes de producción.
2. **Reserva por WhatsApp:** el propietario quiere implementarla. **Proposed, no aprobada como requisito:** no está en SPEC-001 ni en el plan. Antes de planificarla hay que definir la especificación (el cliente reserva por WhatsApp, ¿con qué proveedor, a qué coste, y cómo se aplican los mismos límites y reglas de solape?). Se tratará como un cambio de alcance con su propia puerta; no se construye hasta entonces.
3. **Confirmación y recuperación por enlace (T-05, punto 1):** el propietario pide una solución intermedia **sin coste de proveedor**. Se interpreta como una página intermedia con botón, que no consume el token hasta que la persona pulsa. **Pending:** implementar; interpretación por confirmar.
4. **Cancelar y reasignar en el panel (ADR-0005):** se **añade confirmación**. **Pending:** implementar, junto con T-08.

## Sin aprobar todavía

- T-07 está en curso y no ha tenido revisión independiente.
- La CI sigue **Pending** hasta que el repositorio esté en GitHub y pase allí.
- Siguen **Unknown**: el segfault de PostgreSQL local con funciones sin `EXECUTE`, y que la API pública de Auth distinga cuentas existentes. Ambos hay que comprobarlos en el servicio real antes de la puerta 3.
