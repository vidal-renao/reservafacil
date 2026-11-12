# Plan 003: orquestación con subagentes y cierre del MVP

**Estado:** en ejecución por delegación del propietario (2026-11-12, ver `docs/qa/aprobaciones.md`). No se pide aprobación del plan: el propietario ordenó trabajar sin consultarle salvo en las decisiones de la sección 3.
**Fecha:** 2026-11-12 · **Autor:** coordinator (sesión principal de Claude Code).

## 1. Objetivo

Dejar ReservaFácil como un MVP óptimo en producción (Vercel + Supabase compartido, schemas `reservafacil`), cumpliendo SPEC-001 y SPEC-003, sin coste de terceros. El coordinador organiza el trabajo con subagentes, audita cada resultado y solo vuelve al propietario cuando hay una decisión que es suya.

## 2. Cómo se trabaja

### 2.1 Roles y agentes reales

Definidos en `.claude/agents/`. Son agentes reales de Claude Code, no roles simulados.

| Agente | Hace | No hace |
|---|---|---|
| coordinator (sesión principal) | Orden de tareas, integración, merges, verify, migraciones y despliegues, informes | Escribir código grande que pueda delegar |
| planner | Especificación y plan de cada tarea, criterios de aceptación | Código |
| db-architect | Migraciones, RLS, funciones SQL, pgTAP | Pantallas |
| frontend-designer | Diseño visual, accesibilidad, responsive, textos de/en/es | Base de datos |
| implementer | Código y pruebas con TDD en su worktree | Merge, despliegue, ejecutar verify completo |
| reviewer | Revisión técnica y de seguridad independiente, solo lectura | Escribir código |
| qa-auditor | Audita la evidencia: rojo real, verify del commit exacto, mutaciones | Escribir código de producto |
| docs-keeper | `MEMORY.md`, trazabilidad, ADR, runbook | Código |

**Limitación real:** los tipos de agente nuevos solo se cargan en una sesión nueva de Claude Code. Mientras tanto, el coordinador lanza agentes `general-purpose` con el archivo del rol como instrucciones, y lo indica en la evidencia.

### 2.2 Qué va en paralelo y qué no

Todos los worktrees comparten **una sola** base de datos local de Supabase y los mismos puertos (3000/3100). Ya se vio el efecto: filas sobrantes que rompen pgTAP y caídas de Node (`3221226505`) con carga. Por eso:

- **En paralelo:** escribir especificaciones, código en worktrees aislados, revisiones de solo lectura.
- **En serie y solo el coordinador:** `scripts/verify.ps1`, E2E, pgTAP, `supabase db reset`, migraciones de producción y despliegues.
- Cada worktree nuevo necesita `npm ci` y su `.env.local`, que no están en Git.
- Dos agentes nunca escriben los mismos archivos.

### 2.3 Ciclo de cada tarea

1. planner: criterios de aceptación y archivos afectados.
2. implementer (y db-architect o frontend-designer): TDD en su rama y worktree.
3. coordinator: `supabase db reset` local y **un** `verify.ps1` limpio sobre el commit exacto. Sin pasadas cosidas.
4. reviewer (fresco, solo lectura): **obligatorio** si toca auth, RLS, funciones SECURITY DEFINER, subida de archivos, tokens o migraciones.
5. Correcciones y nuevo verify si hubo cambios.
6. qa-auditor: comprueba que la evidencia dice la verdad (rojo real, cifras, commit).
7. docs-keeper: `docs/qa/<tarea>.md`, trazabilidad y `MEMORY.md`.
8. coordinator: merge a `main`, migración de producción si la hay (solo aditiva), despliegue y comprobación en producción por SQL y HTTP.

Regla de parada: 3 fallos por la misma causa detienen la tarea y se informa.

### 2.4 Cuándo avanza el trabajo

El trabajo solo avanza mientras esta sesión está activa: un turno en curso o un agente en segundo plano que, al terminar, despierta al coordinador. Si el ordenador se apaga, se suspende o la sesión se cierra, el trabajo se detiene hasta que el propietario escriba. El coordinador avisa con una notificación solo en hitos y decisiones.

## 3. Decisiones que siguen siendo del propietario

El coordinador para y pregunta solo en estos casos:

1. Gastar dinero o activar un servicio de pago (SMS reales, WhatsApp API, planes de pago).
2. Cambiar ajustes del proyecto de Supabase compartido de los que dependen otras apps (Auth, schemas expuestos, SMTP).
3. Operaciones destructivas sobre datos de producción.
4. Textos legales (privacidad, condiciones).
5. Dominio y DNS, y verificar dominio en Resend.
6. Ampliar el alcance más allá del MVP.
7. Un hallazgo de seguridad sin arreglo seguro.
8. La parada por 3 fallos.

Todo lo demás lo decide el coordinador, lo deja escrito con su motivo y es reversible.

## 4. Backlog del MVP

| # | Tarea | Riesgo | Revisión independiente |
|---|---|---|---|
| M0 | **Cerrar lo pendiente:** `APP_URL` corregido (hecho, ver runbook), publicar «Añadirme como empleado», añadir al repo `scripts/schedule-dispatcher.mjs`, refrescar `MEMORY.md` y runbook | Bajo | No |
| T-15 | Buzón de avisos (SPEC-003 BZ-01 a BZ-08): salón y cliente, sin copia del texto, avisos de reserva nueva al salón con no leídos | Medio (RLS) | Sí |
| T-16 | Logo y correo personalizado (SPEC-003 CP-01 a CP-06), color del salón | Alto (subida de archivos) | Sí |
| T-17 | Diseño visual del panel y de las páginas públicas (el panel se ve sin estilo) | Bajo | No |
| T-18 | Huecos de SPEC-001: R-03 tope de correos por destinatario, restos de REQ-026/027/028, instalación PWA (REQ-023) | Medio | Sí para R-03 |
| T-19 | CI en GitHub Actions y Lighthouse en entorno limpio (NFR-003) | Bajo | No |
| T-20 | Aceptación final: una lista de 15 minutos para el propietario, incluido modificar y cancelar desde el enlace del correo | — | — |

**Orden:** M0, después T-15 y T-17 en paralelo (archivos distintos), T-16, T-18, T-19 y T-20.

**Fuera del MVP (lectura del coordinador):** SPEC-002 T-12 a T-14 (chat de WhatsApp). La decisión del 2026-11-07 deja la API de WhatsApp después del MVP. Un chat con proveedor simulado no da servicio a ningún salón hasta activar la fase de pago. Si el propietario prefiere tenerlo listo antes, es una ampliación de alcance (sección 3, punto 6).

**Embeddings:** ninguna función del MVP los necesita. La regla queda en ADR-0009, para cuando lleguen (el candidato natural es el chat de WhatsApp).

## 5. Auditoría

- Cada tarea: el qa-auditor contrasta la evidencia con la realidad (archivos, commits, cifras) antes del merge.
- Tareas de riesgo: muestreo de mutaciones en las pruebas críticas.
- Tras cada despliegue: comprobación en producción por SQL (estado, avisos, auditoría) y HTTP.
- Al cerrar el MVP: informe final con Verified, Implemented, Proposed, Pending y Unknown.

## 6. Incidente registrado

El 2026-11-12 se descubrió que `APP_URL` de producción era `https://reservafacil.vercel.app`, una web ajena. Los enlaces de los correos (gestionar la reserva, confirmar cuenta, invitaciones) llevaban allí, con el token de la reserva en la dirección. Corregido ese mismo día y comprobado con la redirección de `/auth/confirm`. Afecta solo a reservas de prueba del propietario; detalle en `docs/deploy/produccion.md`.

© VIDAL ECOSYSTEM
