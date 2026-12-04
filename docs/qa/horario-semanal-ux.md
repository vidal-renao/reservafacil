# QA: rediseño de Arbeitszeiten (vista semanal)

**Fecha:** 2026-12-04 · **Rama:** `feat/horario-semanal-ux` · **Revisión:** autorrevisión; sin cambios de base de datos ni permisos (la inserción sigue siendo una sola, todos o ninguno).

## Origen

Prueba del propietario en producción: la pantalla «no está bien organizada», y tras guardar el formulario volvía a «Montag» y «Bis 12:00», de modo que guardó 09:00–12:00 sin querer.

## Qué se entrega

- Wochenplan como una fila por día, de lunes a domingo; un día sin tramos muestra «Frei/Off/Libre».
- Días en píldoras que se envuelven y enlace «Mo–Fr auswählen» (GET, sin JavaScript).
- «Bis» por defecto 18:00. Tras guardar, el formulario conserva los días y horas enviados: la acción los devuelve en la dirección solo si ya están validados, y la página los valida otra vez (`src/lib/schedule-prefill.ts`).
- Ausencias en su propia tarjeta. Dos columnas en el ordenador y una a 375 px.

## TDD

E2E nueva (vista semanal, 18:00 por defecto, valores conservados) escrita antes de la interfaz. **Desviación:** no se ejecutó en rojo antes de implementar. 19 pruebas unitarias nuevas del analizador de valores.

## Evidencia

`evidence/horario-ux-verify.txt`: **una sola pasada limpia** de `scripts/verify.ps1` sobre `485d0a1`, con las diez etapas en PASS: 334 unitarias, 39 de integración, pgTAP, 158 E2E y secretos.

**Hallazgo de entorno:** el servidor de pruebas se arrancó aparte (`npm run build` y `next start` en el puerto 3100) y Playwright lo reutilizó. Con el servidor lanzado por Playwright, las mismas pruebas fallaron 3 veces por caída de Node (`3221226505`); arrancado aparte, no se cayó en toda la pasada (31 minutos). Es la primera pasada completa limpia desde el 12/11.
