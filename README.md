# ReservaFácil — Reservas online multiempresa para peluquerías (PWA)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20RLS-3ECF8E?logo=supabase&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-DE%20%7C%20EN%20%7C%20ES-5A0FC8)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI-2088FF?logo=githubactions&logoColor=white)

> Multi-company booking app for hair salons: an installable web app in German, English and Spanish, with specifications and tests documented before the features are built.

**Resumen (ES):** Aplicación multiempresa de reservas para peluquerías, instalable como PWA en alemán, inglés y español. El proyecto está en fase de especificación y plan aprobados; la primera tarea (entorno de trabajo) está hecha y las funciones de reserva aún no existen.

## Status

- **Specification and plan:** approved.
- **Task T-01 (development harness):** done.
- **Booking features:** not implemented yet.

Showing this repository as a finished product would be inaccurate. It documents how the product is being built. `[PENDIENTE DE CONFIRMAR: fecha prevista del primer flujo de reserva]`

## Planned scope (from the specification)

- Multi-company: each salon is an isolated tenant.
- Installable web app (PWA) in German, English and Spanish.
- Booking, availability and audit trail, with database-level rules. `[PENDIENTE DE CONFIRMAR: alcance exacto en specs/]`

## Getting started

Windows PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
```

The bootstrap script checks Node, Docker and the Supabase CLI, initializes Git and starts a local Supabase stack. Verification:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify.ps1
```

## Repository map

| Path | Content |
|---|---|
| `AGENTS.md` | Shared rules for any AI or human contributor |
| `MEMORY.md` | Current state and decisions |
| `specs/` | Specifications |
| `docs/constitution.md` | Project principles |
| `docs/adr/` | Architecture decisions |
| `docs/journal/` | Work log |
| `tests/` | Tests |
| `deploy/supabase/` | Database migrations |

## Security and privacy

- Database access rules are defined in migrations, with row-level security.
- Booking data contains personal information of customers. Real customer data must never be committed or used in tests.
- Secrets belong in local environment files, which are ignored by Git. Commit only `.env.example`.

## Author

Built by **Vidal Reñao Lopelo** · [Portfolio](https://vidal-pro-portfolio.vercel.app/en) · [LinkedIn](https://www.linkedin.com/in/vidalrenao/)

## License

© VIDAL ECOSYSTEM. All rights reserved.
