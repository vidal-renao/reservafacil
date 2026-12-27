# QA: versión 0.9.0 visible junto al copyright

**Fecha:** 2026-12-27 · **Rama:** `feat/version-y-verify` · **SHA verificado:** `4e3c257`

## Qué se entrega
- El pie de la app muestra «© {año} VIDAL ECOSYSTEM · v0.9.0» en de/en/es y en la página sin conexión (`public/offline.html`, caché del service worker v4). La versión sale de `package.json`; historial en `docs/versiones.md`.
- `scripts/verify.ps1` compila y arranca el servidor E2E aparte, falla si el puerto 3100 está ocupado o lo ocupa otro proceso, no analiza un `.next` antiguo y registra el log en `.next/e2e-server*.log`.
- Se corrigen los hallazgos de la auditoría independiente (E2E de presets con envío manipulado, `*.log` ignorado, aviso estático sin `role="status"`, año dinámico offline).

## Evidencia
`evidence/version-0.9.0-verify.txt`: pasada limpia sobre `4e3c257` con la base reiniciada: 361 unitarias, 39 de integración, pgTAP, 159 E2E, secretos. Intentos previos fallidos y su causa: servidor ajeno en el puerto, restos de pgTAP en la base local y una caída de Node (`3221226505`).

## Revisión
Auditoría independiente (Opus 5.5, medium): sin bloqueantes; hallazgos en esta nota y en `servicios-ux.md`. Abierto: servicios duplicados por doble envío (necesita restricción única en la base de datos).
