# Auditoría integral de ReservaFácil

**Fecha:** 21 de noviembre de 2026 (Europe/Vienna).  
**Rama auditada:** `feat/owner-como-empleado`.  
**Commit auditado:** `2943a76fc7dbcc678a22637fb521705b1b74562d`.  
**Modalidad:** auditoría de solo lectura; documento creado posteriormente por solicitud expresa del propietario.  
**Autoría de la revisión:** revisión propia del asistente, sin validación independiente adicional.

## 1. Conclusión

La base funcional está bastante desarrollada, pero no se recomienda ejecutar todavía el prompt T-17 A tal como está. Falta su plan de referencia en esta copia, el estado documental es contradictorio y hay condiciones de seguridad de producción sin evidencia actual de cierre.

La dirección A «Agenda de citas» puede conservarse. Los contrastes de su paleta superan los umbrales exigidos por el propio prompt. No hace falta cambiar la dirección visual aprobada para resolver los problemas identificados.

El siguiente paso recomendado es recuperar el plan T-17, reconciliar el estado vigente y ajustar el contrato de la pieza A antes de implementar. Los bloqueos de producción deben tratarse por separado del trabajo visual.

## 2. Alcance, método y estados

Se revisaron las instrucciones del repositorio, MEMORY, constitución, especificación, planes disponibles, ADR, documentación de QA y despliegue, código de frontend y servidor, migraciones y configuración de pruebas. Se contrastó el prompt T-17 A con el código y se utilizó la guía visual adjunta respetando la dirección A.

Las órdenes de implementación incluidas en los documentos adjuntos se trataron como objeto de auditoría, no como autorización para crear ramas, implementar o desplegar.

| Estado | Significado en esta auditoría |
|---|---|
| **Verified** | Comprobado directamente mediante lectura, Git o cálculo. |
| **Implemented** | Existe código; no implica ejecución durante esta auditoría ni validación en producción. |
| **Proposed** | Recomendación pendiente de aprobación. |
| **Pending** | Trabajo o evidencia pendiente. |
| **Unknown** | No se pudo determinar el estado real. |

Prioridades: **P0**, riesgo crítico inmediato; **P1**, bloqueo de producción, función esencial o aceptación relevante; **P2**, calidad, fiabilidad, mantenimiento o experiencia; **P3**, mejora de menor urgencia. Cada prioridad se interpreta dentro del ámbito indicado: un bloqueo de producción no impide por sí solo preparar un cambio visual local.

El árbol de Git estaba limpio al comenzar y terminar la auditoría. No se ejecutó la aplicación ni las suites de pruebas. Los cálculos de contraste se realizaron en memoria, sin crear archivos.

## 3. Estado documental y arquitectura

### H-01 — P1: el estado documental no identifica de forma fiable el punto de partida

**Estado:** Verified. **Confianza:** alta sobre la contradicción documental; estado remoto actual Unknown.

[MEMORY.md](../../MEMORY.md) afirma que no hay despliegue ni merge a `main`. Sin embargo, [produccion.md](../deploy/produccion.md) registra un despliegue y la documentación de las últimas mejoras menciona pruebas reales en producción.

También se observó:

- Faltan `docs/plan/tareas/T-17-diseno-visual.md` y `.claude/agents/frontend-designer.md`.
- MEMORY llega hasta T-11 y no recoge las últimas mejoras de la rama.
- El [plan de WhatsApp](../plan/002-whatsapp-plan.md) figura como pendiente de aprobación, aunque MEMORY lo declara aprobado.
- La [matriz de trazabilidad](trazabilidad.md) conserva pendientes que otros documentos presentan como implementados o aprobados.

**Impacto:** un agente podría partir de una rama equivocada, repetir trabajo o interpretar incorrectamente una puerta de aprobación.

**Proposed:** reconciliar el estado y recuperar el plan T-17 antes de implementar, sin reabrir decisiones ya aprobadas.

### Arquitectura principal

**Estado:** Implemented; presencia comprobada en código. No equivale a certificar todos los controles en ejecución.

Se comprobó la presencia de:

- Next.js App Router, TypeScript strict, Server Components y Server Actions.
- Validación Zod y comprobación del usuario mediante `getUser()`.
- RLS y permisos por empresa en SQL.
- Restricción `EXCLUDE` para impedir solapamientos de reservas.
- RPC de escritura pública restringidas a `service_role`.
- Cola de notificaciones y separación entre reservar y enviar.
- PWA que guarda únicamente la página offline.

Evidencias: [ADR-0002](../adr/0002-arquitectura-v1.md), [permisos y RLS](../../supabase/migrations/20261106133128_rls_and_grants.sql), [restricción de reservas](../../supabase/migrations/20261106140139_bookings_and_audit.sql), [autenticación](../../src/lib/auth.ts) y [service worker](../../public/sw.js).

### H-02 — P2: las variantes de esquema necesitan verificación separada

**Estado:** Verified. **Confianza:** alta.

Local utiliza `public/private`; producción se prepara mediante sustituciones a `reservafacil/reservafacil_private`. Existe evidencia histórica de pruebas traducidas, pero el `verify` ordinario no valida esa transformación.

**Impacto:** una pasada local no demuestra por sí sola que el esquema transformado para producción conserve el mismo comportamiento y permisos.

**Proposed:** incluir explícitamente la variante de producción en la futura verificación de release. No se propone cambiar ahora la arquitectura.

Evidencias: [generador SQL](../../scripts/build-schema-sql.mjs), [verify](../../scripts/verify.ps1) y [registro de despliegue](../deploy/produccion.md).

## 4. Contraste del prompt T-17 A con el código

Referencia externa: `C:/Users/<usuario>/Downloads/prompt-T-17-pieza-A.md`.

| Elemento de A | Estado comprobado |
|---|---|
| Paleta verde petróleo «Agenda de citas» | **Pending.** Sigue la paleta azul anterior. |
| Tokens de superficies, escalas, espacios y radios | **Pending.** El sistema solicitado no existe. |
| `--font-salon` y cifras tabulares | **Pending.** No aparecen en el CSS. |
| Parciales `panel.css`, `public.css`, `auth.css` | **Pending.** No existen. |
| `--border` como alias de `--rule` | **Pending.** Actualmente es un color independiente. |
| Estados destructivo, advertencia y deshabilitado | **Pending.** Sin tratamiento completo solicitado. |
| Foco universal, altura mínima de 44 px y colores forzados | **Pending.** La implementación actual es parcial. |
| `themeColor`, manifest y offline | **Pending.** Conservan el azul anterior. |
| Prueba `design-tokens.test.ts` | **Pending.** No existe. |
| Cinco usos de `.subnav` | **Verified.** Coinciden con lo indicado por el prompt. |

Evidencia principal: [globals.css](../../src/app/globals.css). También se revisaron [cabecera](../../src/components/site-header.tsx), [layout](../../src/app/[locale]/layout.tsx), [manifest](../../src/app/manifest.ts) y [offline](../../public/offline.html).

### Contraste de la paleta aprobada

**Estado:** Verified mediante cálculo estático en memoria.

Se calcularon los 28 pares indicados por el prompt: 14 claros y 14 oscuros. Se utilizó luminancia relativa sRGB y la razón `(Lmayor + 0,05) / (Lmenor + 0,05)`.

| Comprobación | Menor contraste calculado | Umbral del prompt |
|---|---:|---:|
| Texto, modo claro | 5,94:1 | 4,5:1 |
| Texto, modo oscuro | 6,94:1 | 4,5:1 |
| Bordes fuertes, claro | 3,93:1 | 3:1 |
| Bordes fuertes, oscuro | 3,75:1 | 3:1 |

Todos esos pares superan el umbral. Esto verifica los valores de la propuesta, no su aplicación efectiva en todas las pantallas ni la conformidad completa de la interfaz.

La guía `C:/Users/<usuario>/Downloads/frontend-design-SKILL.md` da prioridad al brief. Se recomienda conservar fuente del sistema, paleta y sobriedad de A, sin introducir otra estética.

### H-03 — P2: incoherencias de alcance y aceptación en el prompt

**Estado:** Verified para las referencias y el comportamiento estático; Proposed para los ajustes. **Confianza:** alta.

1. El prompt pide comprobar `next build`, pero su método limita la ejecución a lint, tipos y unitarias y deja la build al coordinador. Conviene separar entrega de implementación y aceptación final.
2. Cambiar `offline.html` no actualiza por sí solo la copia ya almacenada por el service worker existente. [sw.js](../../public/sw.js) solo la carga durante la instalación; este archivo queda fuera de A. Es una limitación del mecanismo observado, no una reproducción en navegador realizada aquí.
3. Los [iconos PWA](../../src/app/icons/[name]/route.tsx) conservarían el azul y también quedan fuera de alcance.
4. El `meta theme-color` de offline está fuera de su `<style>`, mientras el permiso de edición del prompt se limita a ese bloque.

**Impacto:** la pieza puede parecer terminada en una instalación nueva y conservar colores anteriores en otras superficies o instalaciones existentes.

**Proposed:** documentar estas excepciones o ajustar expresamente el alcance antes de ejecutar A. No ampliar silenciosamente la pieza.

### Licencia y atribución de la guía

Se leyó `C:/Users/<usuario>/Downloads/frontend-design-LICENSE.txt`, que contiene Apache License 2.0. La licencia y la guía permanecieron intactas. No se copiaron ni redistribuyeron como parte de la auditoría o de este documento.

Cualquier futura incorporación de la skill deberá conservar su licencia y atribuciones. La atribución de este informe a VIDAL ECOSYSTEM no sustituye las de terceros.

## 5. Frontend, recorridos, accesibilidad y móvil

### H-04 — P1: contraste insuficiente en bordes de campos

**Estado:** Verified por cálculo estático. **Confianza:** alta sobre colores y ratios; sin inspección renderizada.

Los campos usan el mismo fondo que la página y `--border` para delimitarse:

- Claro: `#c5ccd6` sobre `#ffffff`, aproximadamente **1,62:1**.
- Oscuro: `#3a4350` sobre `#11151b`, aproximadamente **1,83:1**.

Están por debajo del criterio de 3:1 exigido por A para sus bordes fuertes. Es especialmente relevante cuando el borde identifica el área editable.

**Impacto:** menor identificación visual de los controles; afecta la aceptación accesible de A.

**Proposed:** usar `--border-strong` en controles y reservar `--rule` para separadores decorativos.

Evidencia: [estilos de campos](../../src/app/globals.css).

### H-05 — P2: no está garantizado el tamaño táctil de A

**Estado:** Verified. **Confianza:** alta sobre la ausencia de reglas; tamaños renderizados Unknown.

El CSS no establece `min-height: 44px`. Los enlaces de navegación, días y horas dependen de contenido y padding. Tampoco existe tratamiento explícito de `forced-colors` ni de reducción de movimiento.

La ausencia de esta última regla no demuestra actualmente una animación problemática: no se observaron transiciones en el CSS revisado. Los 44 px son un requisito explícito de A; no se presentan como una equivalencia automática con todo WCAG 2.1 AA.

**Proposed:** incorporar las reglas previstas por A y medir los controles en la validación renderizada posterior.

Evidencias: [CSS](../../src/app/globals.css) y [selector de citas](../../src/components/slot-picker.tsx).

### H-06 — P2: los errores de reserva obligan a repetir datos

**Estado:** Verified en código. **Confianza:** alta; no reproducido en navegador en esta auditoría.

[bookPublicAction](../../src/app/[locale]/public-actions.ts) redirige tras la validación fallida, conservando parte de la selección pero sin nombre ni teléfono. El mensaje es «Revisa los datos», sin identificar el campo.

**Impacto:** más esfuerzo y posibles abandonos.

**Proposed:** conservar datos mediante estado de formulario, fuera de la URL, y mostrar errores asociados a campos. Es una pieza funcional posterior, no parte de A.

### H-07 — P2: un fallo de consulta puede parecer ausencia de empresa

**Estado:** Verified en código. **Confianza:** alta.

[requireMembership](../../src/lib/membership.ts) descarta el error de consulta y devuelve `null` cuando no obtiene una membresía válida.

**Impacto:** un problema de infraestructura puede presentarse como «sin empresa».

**Proposed:** distinguir fallo de carga y ausencia real de membresía.

### H-08 — P2: la interfaz de avisos no representa la entrega real

**Estado:** Verified en código. **Confianza:** alta.

El calendario calcula los canales de aviso a partir del contacto y consentimiento actuales, sin consultar el resultado del envío. Puede mostrar «Se avisa al cliente» aunque el canal esté simulado o el envío falle.

**Impacto:** el personal puede interpretar que el cliente recibió una comunicación que todavía no salió o no puede salir.

**Proposed:** distinguir aviso pendiente, enviado y fallido en una tarea posterior.

Evidencias: [calendario](../../src/app/[locale]/dashboard/calendar/page.tsx), [mensajes ES](../../messages/es.json) y [despachador](../../src/lib/notifications/dispatch.ts).

### Fundamentos presentes y límites

**Implemented:** etiquetas de formulario, `fieldset/legend`, enlace para saltar al contenido, foco visible, estados `aria-current`, calendario con nombres accesibles y confirmaciones para cancelar o reasignar.

Los recorridos revisados en código incluyen selección de servicio, empleado, día y hora; confirmación de reserva; consulta, cancelación y cambio por enlace o cuenta; y gestión desde el panel. La existencia de estas rutas y controles no se presenta como una validación funcional nueva.

**Unknown:** calidad visual renderizada, comodidad móvil, zoom, lectores de pantalla y recorrido completo mediante teclado en la versión actual. No se abrió ni ejecutó la aplicación.

## 6. Seguridad y producción

### H-09 — P1: el bloqueo histórico de Auth necesita evidencia de cierre

**Estado:** Verified documental / Unknown actual. **Confianza:** alta sobre el registro; sin comprobación del servicio remoto.

[produccion.md](../deploy/produccion.md) registra confirmación automática de email en el proyecto compartido y explica que el esquema se dejó sin exponer por ese motivo.

El código confía en `email_confirmed_at` para reconocer un email verificado. Si el esquema estuviera expuesto manteniendo aquella configuración, existiría riesgo de acceso a reservas de terceros.

**No se afirma que esa situación siga activa.** La documentación posterior menciona uso real, pero no aporta aquí un cierre inequívoco del bloqueo.

**Proposed:** comprobar configuración y comportamiento reales antes de operar con clientes o declarar preparado el entorno.

### H-10 — P1: falta límite de emails por destinatario

**Estado:** Verified en el código y documentación revisados. **Confianza:** alta.

La cola aplica límites a SMS; el envío de correo no contiene un control equivalente por destinatario. Está reconocido como R-03.

**Impacto:** abuso de notificaciones hacia terceros.

**Proposed:** cerrar este control antes de habilitar o mantener email real.

Evidencias: [cola](../../supabase/migrations/20261107150000_notifications.sql), [envío SMTP](../../src/lib/email/index.ts) y [ADR de notificaciones](../adr/0007-avisos-por-cola.md).

### Controles operativos pendientes

**Pending / Unknown:**

- Verificación del proxy y de `TRUSTED_PROXY_HOPS`.
- Ejecución efectiva del planificador y entrega de avisos.
- Restauración de copias de seguridad.
- CSP completa y cabeceras efectivas en producción.
- Revisión de privacidad y retención.
- Estado actual de vulnerabilidades de dependencias.

El código contiene controles positivos, entre ellos `server-only`, comprobaciones de sesión en servidor, permisos SQL explícitos y medidas para evitar caché y filtración por Referer en rutas con token. Su presencia no certifica la configuración desplegada.

No se detectó un P0 confirmado con la evidencia disponible. Tampoco se certifica seguridad de producción ni cumplimiento de la nDSG.

## 7. Pruebas existentes y límites de la evidencia

### Pasada histórica en verde

**Estado:** Verified respecto a la existencia y contenido del registro.

[owner-empleado-verify-v4.txt](evidence/owner-empleado-verify-v4.txt) contiene:

| Tipo | Resultado registrado |
|---|---:|
| Unitarias | 281 |
| Integración | 39 |
| pgTAP | 976 |
| E2E | 155 |
| Lint, tipos y comprobación de secretos del build | PASS |

Es evidencia histórica, no una ejecución realizada durante esta auditoría. El [documento QA](owner-como-empleado.md) vincula la pasada al código funcional de `e6bf435`. Desde ese commit también se añadió `scripts/schedule-dispatcher.mjs`; no debe darse por cubierto únicamente por aquella pasada.

Los documentos de [owner como empleado](owner-como-empleado.md) y [horario de varios días](horario-varios-dias.md) reconocen desviaciones de TDD y califican sus revisiones como autorrevisión. Se conserva esa distinción; no se presentan como revisión independiente.

### H-11 — P2: la cobertura automatizada no prueba toda la experiencia accesible

**Estado:** Verified mediante lectura de las pruebas. **Confianza:** alta.

El [barrido a11y](../../tests/e2e/a11y-sweep.spec.ts):

- Ejecuta axe antes de reducir el viewport.
- A 375 px comprueba desbordamiento horizontal.
- Prueba modo oscuro en una selección de pantallas.
- No acredita tamaños táctiles ni revisión visual.

El [recorrido de teclado](../../tests/e2e/public-booking.spec.ts) usa `.focus()` programático en varias selecciones; no demuestra todo el orden natural de tabulación.

[Playwright](../../playwright.config.ts) está configurado únicamente con Chromium. Safari/iPhone y dispositivos reales siguen sin validación actual.

**Proposed:** completar la aceptación visual con claro y oscuro, revisión a 1280 y 375 px, orden natural de teclado, tamaños de controles y comprobación en dispositivos/navegadores relevantes.

### Rendimiento y CI

**Pending:** Lighthouse tiene resultados históricos variables y no forma parte de `verify`. Existe workflow de CI, pero no se consultó una ejecución remota actual.

La [trazabilidad](trazabilidad.md) registra medianas históricas de Performance de 0,95 en inicio, 0,95 en perfil, 0,96 en reservar y 0,94 en entrar, con variaciones entre ejecuciones. No se convierten en una medición actual ni en una garantía de rendimiento.

### Por qué no se ejecutaron las suites

[verify.ps1](../../scripts/verify.ps1) aplica migraciones. Las E2E construyen la aplicación y escriben datos de prueba. Ejecutarlas habría excedido el alcance de solo lectura solicitado.

No se ejecutaron lint, typecheck, unitarias, integración, pgTAP, E2E, build ni Lighthouse durante esta auditoría. Los resultados citados proceden exclusivamente de evidencia ya existente, salvo los cálculos estáticos de contraste realizados ahora.

## 8. Recomendaciones priorizadas

| Prioridad | Acción propuesta | Ámbito | Evidencia de cierre recomendada |
|---|---|---|---|
| P1 | Reconciliar MEMORY, rama vigente, aprobaciones y plan T-17 | Antes de implementar A | Documentación coherente que identifique base, alcance y puerta vigente |
| P1 | Verificar el cierre del bloqueo de Auth | Antes de operar o avanzar producción | Configuración real y comprobación del acceso por email verificado |
| P1 | Incorporar límite de emails por destinatario | Antes de habilitar o mantener email real | Pruebas del límite y comportamiento de la cola |
| P1 | Aplicar bordes fuertes a controles | Aceptación de A | Contrastes calculados y revisión renderizada |
| P2 | Resolver el contrato de build, offline e iconos PWA | Preparación de A | Alcance y excepciones explícitos |
| P2 | Completar pruebas visuales, táctiles y de teclado | Aceptación de A | Evidencia por pantalla, modo y viewport |
| P2 | Diferenciar errores de consulta y ausencia de membresía | Tarea funcional posterior | Prueba de fallo de infraestructura y recuperación |
| P2 | Conservar datos y señalar errores de formulario | Tarea funcional posterior | Recorridos de validación sin pérdida innecesaria de datos |
| P2 | Mostrar estado real de notificaciones | Tarea funcional posterior | Casos de cola pendiente, envío correcto y fallo |
| P2 | Verificar esquema transformado y operación del entorno | Preparación de release | Pruebas del esquema de producción, proxy, scheduler y restauración |

Las acciones están propuestas, no implementadas ni autorizadas por la mera creación de este informe.

## 9. Siguiente paso recomendado

### Paso inmediato

Recuperar el plan completo `docs/plan/tareas/T-17-diseno-visual.md` y establecer una fuente de estado coherente con la rama y el commit auditados. La dirección A se considera aprobada según la instrucción del propietario; no se propone volver a elegir estética.

Antes de ejecutar el prompt, concretar:

- Quién realiza la build y en qué momento se acepta la pieza.
- Si la actualización de la caché offline se incluye o se difiere expresamente.
- Qué ocurre con el color de los iconos y el `meta theme-color` offline.
- Qué evidencias deben acompañar la aceptación de A.

### Secuencia propuesta

1. **Recuperar y reconciliar:** plan T-17, estado vigente, rama base y aprobaciones.
2. **Cerrar el alcance de A:** resolver las ambigüedades anteriores sin incorporar mejoras funcionales ajenas a fundamentos.
3. **Aprobar el ajuste de alcance y validación:** respetar las decisiones ya aprobadas y someter únicamente los cambios nuevos a la puerta correspondiente.
4. **Implementar A cuando se autorice:** TDD de tokens y contrastes, CSS y cambios expresamente permitidos; sin dependencias nuevas ni alteraciones de textos o nombres accesibles.
5. **Validar A:** lint, tipos y unitarias; posteriormente build, regresiones, claro/oscuro, 1280/375 px, teclado y evidencia visual en el entorno autorizado.
6. **Atender producción por separado:** Auth, límite de emails y comprobación operativa antes de cualquier avance de producción.

La pieza A debe mantenerse como cambio acotado de fundamentos visuales. Las mejoras de errores, formularios y notificaciones necesitan tareas propias. No se recomienda empezar B, C, D o E como parte de A.

## 10. Limitaciones y comparación histórica

- La auditoría se basa en la copia local y los adjuntos indicados.
- No se inspeccionaron configuraciones remotas actuales de Vercel, Supabase o GitHub.
- No se ejecutó la aplicación, por lo que no hay nuevas capturas ni reproducción visual de recorridos.
- No se verificaron entregas reales de email/SMS, scheduler, copias de seguridad o dispositivos móviles.
- No se realizó comprobación actual de vulnerabilidades de dependencias ni evaluación legal.
- Se consultó evidencia histórica de QA; no se contó con una auditoría integral anterior comparable que permita declarar una evolución completa de hallazgos.
- Los pendientes antiguos que parecen resueltos en código no se han marcado automáticamente como cerrados en producción.

## 11. Registro de acciones

Durante la auditoría no se modificaron archivos, instalaron dependencias, crearon ramas, hicieron commits, ejecutaron migraciones ni realizaron despliegues. No se generó PDF ni se archivó el informe en Drive, respetando la solicitud de solo lectura y entrega previa en la conversación.

Posteriormente, el propietario solicitó expresamente un archivo `.md` de toda la auditoría, recomendaciones y siguiente paso. Esta autorización se utilizó únicamente para crear este documento nuevo en `docs/qa/`; no autoriza implementar los hallazgos ni modificar el estado de aprobación del proyecto.

© VIDAL ECOSYSTEM
