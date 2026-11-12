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
| T-09 Idiomas, PWA y derechos | 889 pgTAP, 240 unitarias, 39 integración, 140 E2E, 35 de 39 mutaciones, revisión aplicada, verify EXIT 0 | Sí (2026-11-08) | Plazos de retención (24 meses / 90 días) y la interpretación de REQ-029 aceptados tal como están en ADR-0008; revisión legal, copias de seguridad y CI siguen Pending/Unknown |
| T-10 Verificación final | 966 pgTAP, 240 unitarias, 39 integración, 144 E2E, 11 de 11 mutaciones de permisos, revisión de seguridad aplicada, verify EXIT 0 | Sí (2026-11-09) | NFR-003 casi cumplido (Performance 0,94 a 0,96), a repetir en entorno limpio; R-03 (tope de emails por destinatario) bloquea el email real; CI, revisión legal y los Unknown de la puerta 3 siguen abiertos |
| T-11 Enlace de WhatsApp (SPEC-002 nivel A) | 976 pgTAP, 246 unitarias, 39 integración, 148 E2E, 11 de 11 mutaciones, autorrevisión, verify EXIT 0 | Sí (2026-11-09) | El número que escribe el owner es público en la página del salón; revisión independiente de SPEC-002 en T-12 y T-14 |

## Decisiones del propietario (2026-11-07)

1. **Email sin verificar y límite de 3 reservas activas (T-03, punto 4):** se **acepta el riesgo** en la v1. Queda anotado como riesgo conocido para revisar antes de producción.
2. **Reserva por WhatsApp:** SPEC-002 **aprobada** por el propietario el 2026-11-07 («aprobado todo»), con D-W1, D-W2, D-W4 y D-W5 como se recomendaron y D-W3 (proveedor) para la fase 0. Incluye el enlace `wa.me` del nivel A como mejora pequeña (**Pending**). **No autoriza** proveedor real, gasto ni despliegue: la fase 3 exige autorización expresa y revisión legal.
3. **Confirmación y recuperación por enlace (T-05, punto 1):** el propietario pide una solución intermedia **sin coste de proveedor**. Se interpreta como una página intermedia con botón, que no consume el token hasta que la persona pulsa. **Pending:** implementar; interpretación por confirmar.
4. **Cancelar y reasignar en el panel (ADR-0005):** se **añade confirmación**. **Pending:** implementar, junto con T-08.

## Decisión de alcance del MVP (2026-11-07): vía gratuita

El propietario decide **no activar pagos de terceros todavía**. El MVP debe funcionar con servicios gratuitos o locales, y las funciones de pago se añaden después.

| Función | En el MVP | Después del MVP |
|---|---|---|
| SMS | Simulados (REQ-019) | Proveedor real, con autorización expresa |
| Email | Buzón local Mailpit | Proveedor real: **Unknown**, hay que decidir y comprobar su plan gratuito antes de producción, porque sin email real no hay confirmación de cuenta ni enlaces |
| WhatsApp | Solo el enlace `wa.me` (nivel A), sin API | Niveles B y C de SPEC-002, con la API de pago de Meta |
| Despliegue y base de datos en la nube | Todo local | Se decide en la puerta 3; la sección 8 de SPEC-001 sigue vigente |

El plan T-08 a T-10 no cambia: usa proveedores simulados y no genera coste.

## Orden de commits (sin romper nada)

Reglas: una sola sesión commitea a la vez; cada commit lleva solo los archivos de su tarea (`git add` por ruta, nunca `-A`); ningún commit se hace con `verify.ps1` en rojo; sin merge a `main`; las ramas siguen apiladas.

1. **T-07 primero.** La sesión que lo implementa termina sus cambios, pasa `verify.ps1 -CI` completo y hace su commit final con `T-07.md`.
2. **Documentación de aprobaciones** en un commit propio, solo documentos: `docs/qa/aprobaciones.md`, `MEMORY.md` y `specs/002-reservas-whatsapp.md`. Se hace justo después del de T-07, para no mezclar código y documentos.
3. **Aprobación de T-07** por el propietario, y solo entonces se abre T-08 en `task/T-08-notificaciones`, que parte del extremo de T-07.
4. **Cada tarea siguiente** repite el ciclo: rama, TDD, verify limpio, revisión independiente, `docs/qa/T-XX.md`, aprobación.
5. **Merge a `main`:** no se hace hasta la puerta 3 y con tu orden expresa. Si se hace, será en el orden de la pila: spec, plan, T-01 a T-10.

## T-07: aprobación condicionada (2026-11-07)

El propietario escribe «aprobado» sobre T-07 cuando la tarea todavía no estaba cerrada: sin `docs/qa/T-07.md` y con `verify.ps1 -CI` aún en ejecución. Se registra como **aprobación condicionada**: T-07 pasa a aprobada solo cuando se cumplan las tres condiciones siguientes, sin nueva petición:

1. `verify.ps1 -CI` completo desde estado limpio, con todas las etapas PASS y salida 0.
2. `docs/qa/T-07.md` escrito, con los hallazgos de la revisión independiente y lo que queda Pending.
3. Commit final de T-07 hecho por la sesión que lo implementa.

Mientras tanto **no se abre T-08**. Si alguna condición falla, T-07 vuelve a estar sin aprobar y se informa.

## Sin aprobar todavía

- T-07 está en curso y no ha tenido revisión independiente.
- La CI sigue **Pending** hasta que el repositorio esté en GitHub y pase allí.
- Siguen **Unknown**: el segfault de PostgreSQL local con funciones sin `EXECUTE`, y que la API pública de Auth distinga cuentas existentes. Ambos hay que comprobarlos en el servicio real antes de la puerta 3.

## Delegación de la ejecución del MVP (2026-11-12)

Palabras del propietario en chat: «Ahora quiero que termines con lo que falta pero además quiero que hagas esto: ahora quiero que me des un plan para que este proyecto seas tú el orquestador y crees tus subagentes, ya sabes el objetivo del proyecto, no quiero estar siempre pendiente, organízalo y hasta no terminar o salvo algo que deba yo tomar una decisión no me preguntes, audita tus resultados y haz un MVP óptimo, los embeddings no los hacemos por API sino por base de datos Supabase».

- El coordinador decide las puertas 1 a 3, el merge a `main` y los despliegues según `docs/plan/003-orquestacion-mvp.md`.
- Siguen siendo del propietario las decisiones de la sección 3 de ese plan (dinero, ajustes del Supabase compartido, datos de producción destructivos, textos legales, dominio, alcance, seguridad sin arreglo y parada por 3 fallos).
- SPEC-003 queda aprobada por delegación con las recomendaciones de su sección 4.
- Embeddings: ADR-0009.
