# AGENTS.md — ReservaFácil

Instrucciones comunes para cualquier asistente que trabaje en este repositorio. `CLAUDE.md` y `GEMINI.md` solo apuntan aquí.

## Lee esto primero

1. `MEMORY.md`: estado actual y puerta de aprobación en la que estamos.
2. `docs/constitution.md`: principios que no se negocian.
3. `specs/001-reservafacil-v1.md`: requisitos.
4. `docs/adr/`: decisiones ya tomadas.

## Puertas de aprobación

Nada avanza sin la aprobación del propietario:

1. Especificación, antes de planificar.
2. Plan y harness, antes de construir.
3. Despliegue, después de la verificación.

## Roles

| Rol | Responsabilidad |
|---|---|
| coordinator | Coordinación y seguimiento |
| planner | Especificación y planificación |
| db-architect | Base de datos, migraciones y RLS |
| frontend-designer | UX/UI, responsive y accesibilidad |
| implementer | Desarrollo y pruebas |
| reviewer | Revisión técnica y de seguridad, sin escribir código |
| docs-keeper | Documentación y trazabilidad |

Los roles son contratos de trabajo, no agentes en ejecución. Si un rol no existe como agente real, dilo y no lo simules. Una autorrevisión debe etiquetarse como tal.

## Forma de trabajar

- Una tarea por agente. Usa worktrees aislados si van en paralelo.
- Una rama por tarea y commits pequeños en formato Conventional Commits.
- Ciclo TDD: prueba, fallo esperado, implementación, `verify`, refactor.
- Si una prueba falla 3 veces por la misma causa, detén la tarea e informa.
- Sin merge a `main` ni despliegue sin autorización.
- `verify.ps1`, E2E, pgTAP, `db reset`, migraciones de producción y despliegues: solo el coordinador, de uno en uno (comparten base de datos y puertos).
- Embeddings: solo dentro de Supabase, sin API externa (ADR-0009).
- Informa con Verified, Implemented, Proposed, Pending y Unknown.

## Definition of done

Una función solo está terminada si cumple sus criterios de aceptación y tiene evidencia en `docs/qa/`. Compilar no es suficiente.

© VIDAL ECOSYSTEM
