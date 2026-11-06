# MEMORY.md — ReservaFácil

**Puerta actual:** 2, aprobación del plan y del harness.

## Estado

- **Verified (2026-11-06):** puerta 1 superada. SPEC-001 aprobada con cambios (ver sección 0 de la especificación y ADR-0001).
- **Verified:** entorno local: Node 24.15.0, npm 11.12.1, Docker 29.9.2, Supabase CLI 2.95.4 con Supabase local en marcha (PostgreSQL 17).
- **Implemented:** estructura del repositorio y especificación v1 aprobada en la rama `spec/001-aprobacion`, sin merge a `main`.
- **Proposed:** fase 2 (arquitectura, modelo de datos, RLS, riesgos, plan, CI y `scripts/verify`) pendiente de aprobación.
- **Pending:** instalar Playwright con versión fijada al crear `package.json`, en la tarea del harness.

## Decisiones aprobadas

- D-1 invitación, D-2 cuenta global, D-3 recordatorio 48 h.
- Huecos de 15 minutos y límites de REQ-028.
- Cancelación y modificación del cliente hasta 12 h antes.
- Modificación de fecha en un paso (REQ-033) y calendario de días libres (REQ-034).

## Decisiones abiertas

- D-4 horizonte de reserva: se propone 60 días en la fase 2.

## Fase posterior

- Reglas de cancelación distintas para clientes habituales y nuevos.

Ver `docs/adr/` y `specs/001-reservafacil-v1.md`.
