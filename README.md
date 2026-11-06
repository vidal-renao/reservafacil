# ReservaFácil

App multiempresa de reservas para peluquerías. Web instalable (PWA) en alemán, inglés y español.

**Estado:** especificación y plan aprobados. T-01 (harness) hecha; la app aún no tiene funciones de reserva. Verificación: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify.ps1`.

## Empezar

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
```

El script comprueba Node, Docker y Supabase CLI, inicializa Git y levanta Supabase local.

## Dónde está cada cosa

| Ruta | Contenido |
|---|---|
| `AGENTS.md` | Reglas comunes para cualquier agente |
| `MEMORY.md` | Estado actual y decisiones |
| `specs/` | Especificaciones |
| `docs/constitution.md` | Principios del proyecto |
| `docs/adr/` | Decisiones de arquitectura |
| `docs/journal/` | Registro de trabajo |
| `tests/` | Pruebas |

© VIDAL ECOSYSTEM
