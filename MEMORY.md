# MEMORY.md — ReservaFácil

**Puerta actual:** 3 aún no alcanzada. Puerta 2 aprobada el 2026-11-06; construcción en curso, tarea T-01.

## Estado

- **Verified (2026-11-06):** puerta 1 superada. SPEC-001 aprobada con cambios (ver sección 0 de la especificación y ADR-0001).
- **Verified:** entorno local: Node 24.15.0, npm 11.12.1, Docker 29.9.2, Supabase CLI 2.95.4 con Supabase local en marcha (PostgreSQL 17).
- **Implemented:** estructura del repositorio y especificación v1 aprobada en la rama `spec/001-aprobacion`, sin merge a `main`.
- **Implemented:** fase 2 en la rama `plan/001-fase2` (plan, ADR-0002, CI y `scripts/verify.ps1`), aprobada por el propietario.
- **Verified:** `scripts/verify.ps1` en Windows PowerShell 5.1: `hygiene` PASS, resto PENDING hasta T-01, salida 2.
- **Unknown:** la CI no se ha ejecutado nunca; el repositorio no tiene remoto en GitHub.
- **Pending:** instalar Playwright con versión fijada al crear `package.json`, en la tarea del harness.

## Decisiones aprobadas

- D-1 invitación, D-2 cuenta global, D-3 recordatorio 48 h.
- Huecos de 15 minutos y límites de REQ-028.
- Cancelación y modificación del cliente hasta 12 h antes.
- Modificación de fecha en un paso (REQ-033) y calendario de días libres (REQ-034).
- D-4: horizonte de 60 días, configurable por empresa entre 7 y 180.
- REQ-033: el cliente cambia día, hora y empleado, no el servicio, y solo él.
- Plan de la fase 2 aprobado (puerta 2). Orden: T-01 a T-10; parar tras T-01 para revisión.

## Decisiones abiertas

- Ninguna.

## Fase posterior

- Reglas de cancelación distintas para clientes habituales y nuevos.

Ver `docs/adr/` y `specs/001-reservafacil-v1.md`.
