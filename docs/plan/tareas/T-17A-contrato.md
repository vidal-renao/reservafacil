# T-17 A — Contrato de implementación y aceptación

**Estado:** autorizado por el propietario en esta conversación, 2026-11-21. Solo A y los ajustes mínimos PWA enumerados. B/C/D/E no se abren. La validación de A solicitada no constituye ejecución de la pieza E completa.

## Procedencia y precedencia

- Base de código: `2943a76`, rama propia `task/T-17a-fundamentos`. El informe de auditoría preexistente sin seguimiento se conserva sin modificaciones.
- Plan recuperado de `35fcc69`, disponible en `feat/t17-diseno-visual` (punta inspeccionada `d445155`). Se conserva como referencia histórica; su paleta azul y estado «propuesto» quedan sustituidos **solo para A** por la autorización actual y `prompt-T-17-pieza-A.md` del propietario.
- Esa rama contiene B/C/D: no se integra ni se modifica su worktree. Sus verificaciones son históricas, no resultados nuevos.
- La documentación de esa rama registra producción y una delegación anterior. La solicitud actual prevalece: sin merges, despliegues, mutaciones remotas ni cambios de Auth compartido.
- Guía externa: `C:/Users/<usuario>/Downloads/frontend-design-SKILL.md`, licencia Apache-2.0 en `frontend-design-LICENSE.txt`, conservadas sin modificación ni redistribución.

## Archivos permitidos

Producto: `src/app/globals.css`; tres parciales vacíos con comentario en `src/styles/{panel,public,auth}.css`; `src/components/site-header.tsx` solo clases; `src/app/[locale]/layout.tsx` solo themeColor; colores de `src/app/manifest.ts`; colores y estilos de `public/offline.html` y su meta theme-color; color de `src/app/icons/[name]/route.tsx`; versión de caché de `public/sw.js`.

Pruebas: `tests/unit/design-tokens.test.ts`; harness de validación aislada y evidencias en `docs/qa/evidence/T-17A/`. Las E2E existentes se conservan sin modificación. Documentación: plan recuperado, este contrato, QA, aprobaciones, trazabilidad, MEMORY, journal y CHANGELOG. Especificación/plan del trabajo posterior por separado.

No se cambian textos, nombres accesibles, consultas, acciones, migraciones, paquetes, `.subnav` ni pantallas específicas de B/C/D. Se conservan las reglas globales de formulario; la cabecera usa `display: contents` en su formulario. Las reglas generales de objetivos táctiles se aplican también a enlaces de navegación existentes, sin migrar `.subnav`.

## Requisitos y criterios de aceptación

| ID | Requisito EARS | Evidencia |
|---|---|---|
| A-01 | THE system SHALL usar exactamente los tokens aprobados de Agenda de citas en claro y oscuro, con aliases border/rule y brand/accent. | Prueba de valores y 28 pares WCAG: texto ≥4,5 y borde ≥3. Rojo antes de implementar. |
| A-02 | THE system SHALL aplicar escala, fuente de sistema, cifras tabulares, radios y sombra solo clara; definir font-salon sin aplicarla todavía. | Unitarias y estilos calculados. |
| A-03 | WHEN una persona tabula, THE system SHALL mostrar foco de 3 px y offset 2 px; los controles y enlaces de navegación tendrán altura ≥44 px (casilla: fila/etiqueta ≥44). | Teclado natural, medición en navegador y capturas. |
| A-04 | THE system SHALL ofrecer campos con borde fuerte, variantes de botones/avisos, tarjetas, tabs/pager/toolbar/actions y cabecera responsive. | Revisión del diff, fixture de componentes y páginas reales disponibles. |
| A-05 | WHILE forced-colors esté activo, THE system SHALL conservar bordes/foco visibles; WHILE reduced-motion esté activo, SHALL eliminar transiciones. | Navegador con emulación y estilos calculados. |
| A-06 | THE system SHALL resolver los parciales desde globals.css sin dependencias ni cambios de textos o comportamiento. | Build, lint, tipos, unitarias, diff y regresiones disponibles. |
| A-07 | WHEN se actualice una instalación con caché offline v2, THE system SHALL activar la nueva caché con los colores aprobados y retirar la v2 sin almacenar datos privados. | Navegador real: instalar worker anterior, actualizar en el mismo origen/contexto, desconectar y comprobar contenido/cachés. |
| A-08 | THE system SHALL mantener colores coherentes en manifest, themeColor, offline e iconos PWA. | Pruebas de archivos y respuestas de build. |
| A-09 | THE system SHALL evitar desbordamientos a 375/1280 px en ambos temas. | Capturas y mediciones; rutas no ejecutables se marcan Pending. |

## Plan (8 tareas)

1. Recuperar plan y reconciliar estado con referencias comprobables.
2. Fijar este contrato y preservar trabajo preexistente.
3. Escribir y ejecutar pruebas de tokens/contrastes contra el código anterior (rojo).
4. Implementar fundamentos A y ajustes PWA autorizados.
5. Ejecutar lint, tipos, unitarias y build aislada.
6. Validar páginas/componentes, accesibilidad y actualización offline; registrar límites de infraestructura.
7. Revisar diff completo, corregir defectos y repetir únicamente comprobaciones afectadas.
8. Documentar resultados y preparar especificación/plan posterior sin implementarlo.

## Responsables y entorno

El agente principal implementa y ejecuta la build y validación de A como coordinador de esta entrega. Un revisor independiente puede revisar el diff sin escribir. No se delega implementación.

Implementación validada: lint, tipos, unitarias y build. Aceptación final: regresiones relevantes y evidencia visual/PWA; cualquier cobertura no ejecutada permanece Pending. No basta con compilar.

Docker no responde en la comprobación inicial. No se ejecutará verify (aplica migraciones) ni se escribirán datos sin verificar aislamiento/destino. Para build y páginas sin sesión se utilizarán variables explícitas de loopback y credenciales ficticias, proveedores reales desactivados y puertos propios. Las pruebas de componentes/PWA podrán usar un servidor local aislado sin base de datos; no se presentarán como flujos de reserva completos.

© VIDAL ECOSYSTEM
