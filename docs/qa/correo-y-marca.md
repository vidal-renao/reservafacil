# QA: correos rediseñados y marca VIDAL ECOSYSTEM

**Fecha:** 2026-12-05 · **Rama:** `feat/correo-y-marca` · **Revisión:** autorrevisión; sin cambios de base de datos, permisos ni enlaces.

## Origen

Petición del propietario: mejorar la UI/UX de los correos y que la marca registrada VIDAL ECOSYSTEM aparezca como en sus demás proyectos («© {año} VIDAL ECOSYSTEM» en omnisciencia y vidal-pro-portfolio, «Digital Transformation by VIDAL ECOSYSTEM» en limpiezas-najip-maritza).

## Qué se entrega

- Envoltorio común de correo (`src/lib/email/layout.ts`): tablas, estilos en línea, 560 px, modo oscuro, preheader oculto, sin imágenes ni SVG.
- Correos de reserva (confirmación, cambio, cancelación): cabecera con el salón, tarjeta de datos, botón de gestión con el enlace también en texto, pie con la marca. Sin token, sin botón ni `href`. Todo dato de la base de datos escapado. Texto plano con la línea de marca.
- Invitación de personal con el mismo envoltorio.
- Pie web `<footer class="site-footer">` con «© {año} VIDAL ECOSYSTEM» y el símbolo de marca decorativo (`aria-hidden`).
- Asuntos, enlaces y firmas de función sin cambios.

## TDD

`evidence/correo-marca-rojo.txt`: 16 de 18 en rojo. Las comprobaciones del símbolo y de la firma secundaria se añadieron con su implementación, sin rojo propio.

## Evidencia

`evidence/correo-marca-verify.txt`: **una sola pasada limpia** de `scripts/verify.ps1` sobre `0718dab`, diez etapas en PASS: 352 unitarias, 39 de integración, pgTAP, 158 E2E y secretos. Servidor de pruebas arrancado aparte (segunda pasada limpia seguida con este método).

## Pendiente

- Plantillas de Supabase Auth (alta y recuperación) sin rediseñar.
- El teléfono del salón aparece en la tarjeta y en el pie.
