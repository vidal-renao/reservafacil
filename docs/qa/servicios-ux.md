# Panel Servicios: UX y catálogo de presets

Estado: AUTORREVISIÓN (la hizo el mismo agente que implementó; no es revisión independiente).
`verify.ps1`, E2E y pgTAP NO se han ejecutado: están pendientes del coordinador.

## Qué cambió

- `src/app/[locale]/dashboard/services/page.tsx`: nueva organización.
  - Catálogo de servicios típicos como chips con checkbox (nombre + duración sugerida, sin precio) y botón «Ausgewählte hinzufügen». Los presets cuyo nombre ya existe en el salón no se ofrecen.
  - Alta manual conservada, plegada en `<details class="service-manual">`.
  - Lista compacta: cada servicio es una tarjeta `<details>` (sin JS). El `<summary>` muestra nombre, duración, precio (o «Kein Preis»), estado activo/inactivo y personal asignado. Dentro: formulario de datos con rejilla (3 columnas en escritorio, 1 en móvil) y asignación de personal como chips.
  - El aviso «sin personal» sale fuera del `<details>` (siempre visible) con `role="status"`.
- `src/app/[locale]/dashboard/actions.ts`: nueva `createServicesFromPresetsAction` (solo owner; insert con la sesión, RLS decide; valida cada fila con `serviceSchema`; omite nombres ya existentes sin distinguir mayúsculas; sin precio, activos).
- `src/lib/service-presets.ts`: catálogo tipado (12 presets) y helpers.
- `messages/{de,en,es}.json`: claves nuevas bajo `panel.services` (incluye `presets.<key>`).
- `src/styles/panel.css`: estilos con los tokens existentes (foco visible, objetivos de 44 px, `forced-colors`).
- Sin cambios de base de datos.

## Decisión sobre duraciones

`serviceSchema` exige múltiplos de 15. Por eso «Kinderschnitt 20» y «Bartpflege 20» quedan en 30 y 30 min (editable después).

## Antes / después

- Antes: formulario de alta a una columna siempre abierto; por servicio dos formularios apilados con inputs grandes.
- Después: catálogo de un clic, alta manual plegada, una fila resumen por servicio y edición bajo demanda.
- Sin capturas: no se arrancó el servidor.

## Pruebas

- Unitarias nuevas: `tests/unit/service-presets.test.ts` (sin duplicados, 15–480 múltiplo de 15, claves en de/en/es). `vitest run tests/unit`: 356 pasan. `tsc --noEmit` y eslint limpios. `tests/integration` falla aquí por falta de Supabase local (esperado).
- E2E nueva (sin ejecutar): `tests/e2e/services-presets.spec.ts`.
- E2E adaptada (sin ejecutar): `tests/e2e/panel-services.spec.ts`. Los formularios ahora están en `<details>` plegados; se añadieron los helpers `openManual` y `openCard`. Cambiaron las comprobaciones de Playwright, no lo que verifican.
- Otras que visitan la pantalla y pueden verse afectadas: `a11y-sweep.spec.ts`, `i18n.spec.ts`, `panel-nav.spec.ts` (solo navegan; axe sobre contenido plegado y contraste de las insignias `.badge`).

## Pendiente

verify.ps1, E2E, revisión visual a 375 px y revisión independiente.

## Auditoría independiente (2026-12-09, Opus 5.5)

Sustituye a las notas anteriores que decían que verify, E2E y capturas estaban pendientes: quedaron hechos en «Evidencia». La pasada limpia no registró el SHA y precede a un ajuste de CSS, así que no cubre exactamente el commit publicado `453447e`.

- Sin hallazgos bloqueantes. Permisos y formulario manipulado correctos.
- Corregido en 0.9.0: la E2E ahora envía claves repetidas e inventadas; se quitó `role="status"` del aviso estático.
- **Abierto:** un doble envío o dos pestañas pueden crear servicios duplicados (no hay restricción única en la base); si todo lo elegido ya existe se muestra «Gespeichert»; no hay prueba de la acción con un usuario no owner (lo protege RLS); axe no abre las tarjetas plegadas; claves i18n sin usar.
