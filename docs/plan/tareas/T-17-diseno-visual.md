# T-17 — Diseño visual del panel y de las páginas públicas

**Plan:** `docs/plan/003-orquestacion-mvp.md`, backlog T-17 (riesgo bajo, sin revisión independiente).
**Rol que lo escribe:** planner. **Quién lo construye:** frontend-designer (reglas en `.claude/agents/frontend-designer.md`).
**Estado:** propuesto. Ninguna decisión de este documento está en la sección 3 del plan 003; todas son recomendaciones del planner que decide el coordinador.

## 1. Punto de partida (comprobado en el código)

- Un solo `src/app/globals.css` (≈330 líneas) con tokens mínimos (`--bg`, `--fg`, `--muted`, `--border`, `--accent`, `--danger`, `--ok`) y modo oscuro por `prefers-color-scheme`. No hay superficies, ni escala de espaciado, ni radios, ni estados.
- `main` limitado a 44rem para todo, también para el panel.
- El menú del panel (`src/app/[locale]/dashboard/layout.tsx`) es una fila de enlaces con `.subnav` y **sin estado activo**: el layout es Server Component y no conoce la ruta.
- `.subnav` se usa en cinco sitios con papeles distintos: menú del panel, vistas del calendario (`aria-current="page"`), anterior/hoy/siguiente (un `<p>`), selector de empleado y navegación de mes (`slot-picker.tsx`).
- La regla global `form { display: grid; max-width: 28rem }` afecta también al formulario de cierre de sesión de la cabecera y al filtro GET del calendario.
- `--border` (#c5ccd6) sobre blanco da 1,6:1. No cumple WCAG 1.4.11 (3:1 para el borde de un campo). Axe no lo detecta.
- Clases en uso (recuento en `src`): `notice error` 61, `notice ok` 19, `hint` 12, `secondary` 10, `plain` 7, `check` 7, `notice` 6, `sr-only` 5, `button secondary` 5, `actions` 5, `subnav` 4+1, `plain stack` 4, `button` 4, `calendar`, `slots`, `day-off`, `month-nav`, `locales`, `site-header`, `skip-link`.
- Las E2E localizan por rol y nombre accesible (`getByRole('button', { name: 'Leistung anlegen' })`, `getByRole('link', { name: '10:00', exact: true })`…) y por `main`, nunca por clase. El barrido `tests/e2e/a11y-sweep.spec.ts` pasa axe (WCAG 2.1 A/AA) en todas las pantallas en de/en/es, comprueba que no haya scroll horizontal a 375 px y repite en oscuro 6 páginas públicas, `/offline.html` y 3 del panel. **El modo oscuro no es opcional: ya lo exige una prueba.**

## 2. Sistema propuesto

Sobrio, de herramienta de trabajo: fondo gris muy claro, contenido en superficies blancas con borde fino, un único color de acento azul, sin degradados ni imágenes de fondo (axe da por «incompleto», no por fallo, el contraste sobre degradados, así que un problema ahí pasaría sin aviso).

### 2.1 Tokens de color (contraste calculado con la fórmula WCAG)

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--bg` | #f5f6f8 | #0f1318 | Fondo de página |
| `--surface` | #ffffff | #171c23 | Tarjetas, cabecera, campos |
| `--fg` | #14181f | #f1f4f8 | Texto |
| `--muted` | #4a5568 | #b6c0cd | Texto secundario (`.hint`) |
| `--border` | #d5dae1 | #2c343f | Separadores decorativos (sin requisito de contraste) |
| `--border-strong` | #7a8594 | #6b7685 | Borde de campos, casillas y botón secundario (1.4.11) |
| `--accent` | #0b5cad | #7ab8f5 | Enlaces, botón principal, foco |
| `--accent-hover` | #094a8c | #a3cdf8 | Hover del botón principal |
| `--accent-fg` | #ffffff | #0b1a2b | Texto sobre acento |
| `--accent-soft` | #e7f0fb | #1a2a3d | Fondo del elemento activo del menú y de avisos informativos |
| `--danger` / `--danger-soft` | #a4141b / #fdeeee | #ff9aa0 / #3a1a1d | Avisos de error, acción destructiva |
| `--ok` / `--ok-soft` | #176b2d / #e9f6ed | #7fd99a / #15301f | Avisos de éxito |
| `--warn` / `--warn-soft` | #8a4b00 / #fdf4e3 | #f2c067 / #33270f | Advertencias que hoy usan `notice error` sin ser errores (opcional) |
| `--brand` | `var(--accent)` | `var(--accent)` | Acento de las páginas públicas del salón; T-16 lo sobrescribe |

Ratios comprobados (texto normal pide 4,5:1; bordes de componentes 3:1):

| Par | Claro | Oscuro |
|---|---|---|
| `--fg` sobre `--bg` / `--surface` | 16,46 / 17,79 | 16,90 / 15,52 |
| `--muted` sobre `--bg` / `--surface` | 6,96 / 7,53 | 10,13 / 9,30 |
| `--accent` sobre `--bg` / `--surface` | 6,17 / 6,67 | 8,88 / 8,15 |
| `--accent-fg` sobre `--accent` / `--accent-hover` | 6,67 / 8,86 | 8,36 / 10,57 |
| `--accent` sobre `--accent-soft` (menú activo) | 5,80 | 6,93 |
| `--danger` sobre `--danger-soft` | 6,92 | 7,72 |
| `--ok` sobre `--ok-soft` | 5,94 | 8,34 |
| `--warn` sobre `--warn-soft` | 6,23 | 8,70 |
| `--border-strong` sobre `--surface` / `--bg` | 3,74 / 3,46 | 3,71 / 4,04 |

`--border-strong` vale para bordes, **no para texto** (3,46 sobre `--bg`).

Si se cambia `--accent`, hay que actualizar `themeColor: '#0b5cad'` en `src/app/[locale]/layout.tsx` y el color de `public/manifest*` para que coincidan.

### 2.2 Tipografía, espaciado, radios y sombras

- Fuente del sistema: `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; `font-variant-numeric: tabular-nums` en horas, precios y calendario.
- Escala de texto: `--text-sm` 0.875rem, `--text-base` 1rem, `--text-lg` 1.125rem, `--text-xl` 1.375rem (h2), `--text-2xl` 1.75rem (h1); `line-height` 1.5 en el texto y 1.25 en los títulos. Peso 600 en títulos y etiquetas.
- Espaciado en múltiplos de 4 px: `--space-1` 0.25rem, `--space-2` 0.5rem, `--space-3` 0.75rem, `--space-4` 1rem, `--space-6` 1.5rem, `--space-8` 2rem.
- Radios: `--radius-sm` 6px (campos, botones), `--radius-md` 10px (tarjetas, avisos), `--radius-pill` 999px (pestañas, horas).
- Sombra única y suave en tarjetas en claro (`0 1px 2px rgb(16 24 40 / .06)`); en oscuro nada, solo borde.
- Ancho: `main` 44rem para páginas públicas, login y cuenta; 72rem para el panel (ver 2.4).
- `prefers-reduced-motion: reduce`: sin transiciones. `forced-colors: active`: los botones y el elemento activo conservan un borde visible (`border: 1px solid ButtonText` / `Highlight`).

### 2.3 Componentes base (todos en CSS, sin JavaScript salvo el menú)

| Componente | Selector | Notas |
|---|---|---|
| Cabecera | `.site-header` | Superficie con borde inferior. Marca (`appName`) a la izquierda en 600 y `--text-lg`; menú y cambio de idioma a la derecha. Se **envuelve** en dos filas a 375 px, sin scroll. El formulario de salir se muestra en línea (`.site-header form { display: contents }`). |
| Botón principal | `button`, `.button` | Fondo `--accent`, alto mínimo 44 px, radio `--radius-sm`, hover `--accent-hover`. |
| Botón secundario | `.secondary`, `.button.secondary` | Fondo `--surface`, borde `--border-strong`, texto `--accent`. |
| Botón destructivo | `.danger` | Fondo `--danger`, texto blanco (claro) o `--bg` (oscuro). Solo como clase añadida. El texto del botón no cambia. |
| Deshabilitado | `button:disabled, [aria-disabled='true']` | Opacidad 0.6 y `cursor: progress`. Lo usa `SubmitButton` mientras envía. |
| Foco | `:focus-visible` (universal) | `outline: 3px solid var(--accent); outline-offset: 2px`. Sustituye a la lista actual de elementos. |
| Campo | `input, select, textarea` | Fondo `--surface`, borde `--border-strong`, alto mínimo 44 px, ancho 100 % dentro del formulario. |
| Casilla | `label.check` | Casilla de 1.25rem con `accent-color: var(--accent)`; la fila entera mide al menos 44 px de alto. |
| Grupo | `fieldset`, `legend` | Borde `--border`, radio `--radius-md`. |
| Formulario apilado | `form` (global, sin cambios de comportamiento) | Se queda en rejilla y 28rem para no tocar las pantallas existentes. |
| Barra de filtros | `form.toolbar` (nuevo) | Fila que se envuelve, campos y botón alineados abajo. Para el filtro GET del calendario. |
| Aviso | `.notice`, `.notice.ok`, `.notice.error`, `.notice.warn` (nuevo) | Fondo `*-soft`, borde izquierdo de 4 px del color, radio `--radius-md`. El rol (`status`/`alert`) ya está en el marcado y no se toca. |
| Tarjeta / lista | `ul.plain li` | Superficie, borde `--border`, radio `--radius-md`, relleno `--space-4`. `ul.stack li` en columna. |
| Pares dato/valor | `dl` | Como hoy; en una columna por debajo de 480 px. |
| Pestañas | `.tabs` (nuevo) | Enlaces en píldora; el activo (`[aria-current]`) con `--accent-soft` y borde `--accent`. Para las vistas del calendario y el selector de empleado del flujo público. |
| Paginador | `.pager` (nuevo) | Anterior / hoy / siguiente y mes anterior/siguiente; cada enlace con 44 px de alto. |
| Menú del panel | `.panel-nav` (nuevo) | Ver 2.4. |
| Calendario | `table.calendar` | Días de 44 px de alto como mínimo; 7 × 44 px = 308 px caben en 343 px útiles a 375 px. El día elegido con `--accent`. |
| Horas | `ul.slots` | Píldoras de 44 px de alto; la elegida con `--accent`. |
| Cabecera de página | `.page-head` (nuevo, opcional) | `h1` y acción principal en la misma fila, que se envuelve. |

**Prohibido** en enlaces y botones: texto o iconos en `::before`/`::after` con `content` (entran en el nombre accesible y rompen pruebas con `exact: true`, como `'10:00'`), emojis y cambios de texto. Los iconos, si se usan, en SVG con `aria-hidden="true"` y solo fuera de enlaces y botones que localizan las E2E. Recomendación: ningún icono en este MVP.

### 2.4 Panel: estructura y menú con estado activo

- `dashboard/layout.tsx` envuelve el contenido en `<div className="panel-shell">`. El CSS amplía `main:has(> .panel-shell)` a 72rem. Si un navegador no admite `:has()`, se queda en 44rem y sigue siendo usable.
- Desde 960 px, `.panel-shell` es una rejilla de dos columnas: menú vertical fijo de 13rem a la izquierda y contenido a la derecha. Por debajo, el menú es una fila de píldoras que se envuelve, sin scroll horizontal.
- Estado activo: nuevo componente cliente `src/components/dashboard-nav.tsx`, que recibe del layout la lista de entradas `{ href, label }` ya traducidas y usa `usePathname` de `@/i18n/navigation`, igual que `LocaleSwitcher`. Pone `aria-current="page"` en la entrada activa.
  - `/dashboard` (Equipo) solo coincide exactamente.
  - El resto coincide por prefijo: `/dashboard/calendar/new` marca Calendario y `/dashboard/customers/<id>` marca Clientes.
- El elemento activo se distingue por más que el color (WCAG 1.4.1): fondo `--accent-soft`, peso 600 y una barra de 3 px a la izquierda en el menú vertical o abajo en las píldoras.
- El menú conserva `aria-label={t('label')}` y los mismos textos.

## 3. Aplicación por pantalla

| Pantalla | Cambios |
|---|---|
| Cabecera (todas) | Componente cabecera. Sin cambios de marcado salvo, si hace falta, la clase de la marca. |
| Panel: Equipo (`dashboard/page.tsx`) | Lista del equipo e invitaciones como tarjetas; el botón «Desactivar» con `.secondary` (ya lo tiene). |
| Panel: Calendario (`calendar/page.tsx`) | Vistas `.subnav` → `.tabs`; anterior/hoy/siguiente `<p className="subnav">` → `.pager`, con el rango a la derecha; filtro → `form.toolbar`; cada reserva en tarjeta con la hora en `tabular-nums` y 600, y los datos de contacto en `.hint`. Los dos formularios de confirmación (cancelar y reasignar) en tarjeta con aviso y botones en `.actions`; «Ja, stornieren» puede llevar además `.danger` (requiere prop opcional en `SubmitButton`, ver riesgos). |
| Panel: Nueva reserva, Horario, Servicios, Perfil, Clientes, Ficha de cliente | Formularios apilados dentro de tarjetas; en Servicios, cada servicio en tarjeta con el formulario de datos y el de asignación separados por `--border`. Avisos con su variante. |
| Perfil público del salón (`[slug]/page.tsx`) | Bloque de cabecera del salón (nombre, dirección y teléfono en `dl`) en superficie; servicios en tarjetas con nombre, duración y precio a la izquierda y «Reservar» a la derecha (abajo a 375 px). Usa `--brand` en lugar de `--accent` dentro de `.public-page` (clase nueva en el contenedor de la página). |
| Reserva pública (`[slug]/book`, `slot-picker.tsx`) | Selector de empleado → `.tabs`; mes → `.pager`; calendario y horas como en 2.3; datos del cliente en tarjeta. |
| Gestión por enlace (`booking/[token]`, `/change`, `customer-booking.tsx`) | Resumen en tarjeta con `dl`; acciones en `.actions`. |
| Login, registro, recuperar y nueva contraseña, invitaciones, onboarding | Formulario centrado en una tarjeta de 28rem; enlaces secundarios debajo. |
| Mi cuenta (`account/**`) | Reservas en tarjetas; «Meine Daten» y sus enlaces como `.button.secondary`, con el mismo texto. |
| `error.tsx`, `not-found.tsx`, inicio (`[locale]/page.tsx`) | Solo heredan la base. |
| `public/offline.html` | Copiar los mismos valores de color en su `<style>` (claro y oscuro), porque no carga `globals.css`. |

## 4. Reparto en piezas

El conflicto principal es `globals.css`: si tres agentes lo editan a la vez, chocan. Recomendación: **la pieza A va sola y primero** y deja `globals.css` con los tokens, la base, los componentes compartidos y una línea `@import` por cada parcial (vacíos al principio). Después B, C y D van en paralelo, cada una en su parcial y sus componentes. Es CSS propio, sin librerías. Se aparta de la regla «CSS en `globals.css`» solo para evitar conflictos de merge, y el punto de entrada sigue siendo `globals.css`. Lo decide el coordinador. Si prefiere no partir el archivo, B, C y D se hacen en serie.

| Pieza | Contenido | Escribe en | Depende de |
|---|---|---|---|
| A. Fundamentos | Tokens claro/oscuro, base tipográfica, foco universal, campos, botones (incluidos `.danger` y deshabilitado), avisos (incluido `.warn`), tarjetas, `.tabs`, `.pager`, `form.toolbar`, `.actions`, cabecera, `@import` de parciales; prueba unitaria de contraste; `offline.html`; `themeColor` | `src/app/globals.css`, `src/styles/` (crea `panel.css`, `public.css`, `auth.css` vacíos), `src/components/site-header.tsx` (solo clases), `public/offline.html`, `src/app/[locale]/layout.tsx` (solo `themeColor` si cambia), `tests/unit/design-tokens.test.ts` | — |
| B. Panel | `.panel-shell`, `.panel-nav`, `dashboard-nav.tsx`, clases en las pantallas del panel; E2E del estado activo | `src/styles/panel.css`, `src/app/[locale]/dashboard/**` (solo clases y el envoltorio), `src/components/dashboard-nav.tsx` (nuevo), `src/components/submit-button.tsx` (prop opcional `variant`), `tests/e2e/panel-nav.spec.ts` (nuevo) | A; **coordinar con T-15** |
| C. Público y reserva | `.public-page`, `--brand`, perfil, reserva, gestión por enlace | `src/styles/public.css`, `src/app/[locale]/[slug]/**`, `src/app/[locale]/booking/**`, `src/components/slot-picker.tsx`, `src/components/customer-booking.tsx` (solo clases) | A |
| D. Acceso y cuenta | Tarjeta de acceso, cuenta | `src/styles/auth.css`, `src/app/[locale]/{login,signup,forgot-password,reset-password,onboarding,staff-invite}/**`, `src/app/[locale]/account/**` (solo clases) | A |
| E. Evidencia | Capturas antes/después (claro y oscuro, 1280 y 375 px) de una pantalla por pieza; ejecución de typecheck, lint, unitarias, E2E y `verify` | `docs/qa/T-17.md`, `docs/qa/evidence/T-17/` | B, C, D. La lanza el coordinador |

**Choque con T-15 (buzón de avisos), que el plan 003 pone en paralelo:** T-15 añadirá una entrada «Avisos» con contador de no leídos al menú del panel, claves en `messages/*.json` y páginas nuevas en `dashboard/`. `dashboard/layout.tsx` es un archivo compartido. Recomendación: B hace `dashboard-nav.tsx` con una lista de entradas (y un campo opcional `badge` que acepta un número), de modo que T-15 solo añade una línea. Se mergea primero la que termine antes y la otra hace rebase. Si T-15 ya tocó el layout, B parte de su versión. B no toca `messages/*.json`.

**Choque con T-16 (color del salón):** C solo define `--brand` con su valor por defecto y lo usa en `.public-page`. Asignar el color del salón, y comprobar que da 4,5:1 con el texto del botón (o elegir el texto blanco o negro automáticamente), es trabajo de T-16.

## 5. Criterios de aceptación

| # | Criterio | Prueba |
|---|---|---|
| CA-1 | Los tokens de la tabla 2.1 existen en `:root` y en `@media (prefers-color-scheme: dark)`, y cada par de la tabla de ratios cumple su mínimo (4,5:1 texto, 3:1 bordes) en claro y en oscuro. | Unitaria nueva `tests/unit/design-tokens.test.ts`: lee `globals.css`, extrae los valores y calcula los ratios. |
| CA-2 | Axe (WCAG 2.1 A/AA) sin infracciones en todas las pantallas, en de/en/es y en el grupo oscuro. | E2E existente `a11y-sweep.spec.ts`, sin cambios. |
| CA-3 | Sin scroll horizontal a 375 px en ninguna pantalla, también la cabecera con sesión iniciada y el menú del panel. | E2E existente `a11y-sweep.spec.ts`. |
| CA-4 | En el panel, el enlace de la sección actual tiene `aria-current="page"` y es el único: Equipo solo en `/dashboard`, Calendario también en `/dashboard/calendar/new` y Clientes en `/dashboard/customers/<id>`. | E2E nueva `tests/e2e/panel-nav.spec.ts`. |
| CA-5 | Ninguna E2E existente cambia: no se modifica ningún texto visible, `aria-label` ni nombre accesible, ni se añade `content` generado a enlaces o botones. | Suite E2E completa en verde; `git diff` sin cambios en `messages/*.json` ni en `tests/e2e/` salvo `panel-nav.spec.ts`. Revisión con `rg "content:" src/styles src/app/globals.css`. |
| CA-6 | Botones, campos, enlaces del menú, pestañas, paginador, días del calendario y horas miden al menos 44 px de alto a 375 px. | E2E nueva en `panel-nav.spec.ts` (o en `public-booking`): `boundingBox().height >= 44` en una muestra de cada tipo. |
| CA-7 | El foco es visible en todos los elementos enfocables (contorno de 3 px del acento). | Revisión manual con teclado en una pantalla por pieza, anotada en `docs/qa/T-17.md`. |
| CA-8 | Los avisos de error, éxito y advertencia se distinguen por algo más que el color (borde izquierdo y fondo) y conservan su `role`. | Revisión del marcado (`rg 'notice' src`) y capturas. |
| CA-9 | Sin dependencias nuevas en `package.json`. | `git diff package.json` vacío. |
| CA-10 | typecheck, lint, unitarias y `verify.ps1` en verde. | Lo ejecuta el coordinador. |
| CA-11 | Evidencia visual: capturas antes/después de Calendario, Servicios, perfil público, reserva, login y Mi cuenta, en claro y oscuro, a 1280 y 375 px. | `docs/qa/T-17.md` y `docs/qa/evidence/T-17/`. |
| CA-12 | `public/offline.html` usa los mismos colores claro/oscuro. | Ya entra en el barrido oscuro (`/offline.html`); revisión visual. |

## 6. Riesgos

- **Seguridad y datos personales:** ninguno nuevo. No cambian datos, consultas, acciones ni RLS. El componente del menú solo lee la ruta en el navegador. No hace falta revisión independiente (coincide con el plan 003).
- **Romper las E2E:** es el riesgo principal. Se controla con CA-5: solo se cambian clases y el envoltorio del panel, nunca textos ni etiquetas. Ojo con los selectores con `exact: true` y con no duplicar enlaces con el mismo nombre (por ejemplo, un segundo «Kalender» en otro menú rompería el modo estricto de Playwright).
- **Efectos colaterales de selectores globales:** restilar `.subnav` o `form` afectaría a cinco y a decenas de sitios. Por eso las clases nuevas (`.panel-nav`, `.tabs`, `.pager`, `form.toolbar`) van con ámbito, y `.subnav` se deja como está hasta que no quede ningún uso.
- **`SubmitButton` destructivo:** añadir `variant="danger"` es un cambio en un componente cliente compartido. Es opcional; si da problemas, se deja como botón principal.
- **`@import` en `globals.css`:** la pieza A comprueba que `next build` resuelve los parciales (y en el orden correcto, con los `@import` al principio del archivo) antes de dar paso a B, C y D.
- **`:has()`:** si el navegador no lo admite, el panel queda a 44rem. Es aceptable.
- **Contraste del color del salón (T-16):** fuera de T-17, pero `--brand` lo prepara. Lo anoto para que T-16 lo cubra con una prueba.

## 7. Fuera de alcance

- Logo, color y correo personalizados del salón (T-16).
- Buzón de avisos y su contador (T-15); T-17 solo deja preparado el hueco en el menú.
- Plantillas de correo.
- Selector manual de tema claro/oscuro; se sigue `prefers-color-scheme`.
- Iconos, ilustraciones, fuentes web, librerías CSS o de componentes.
- Rediseñar flujos, cambiar textos o reordenar pasos.
- Lighthouse e instalación PWA (T-18 y T-19).

## 8. Decisiones

Ninguna es del propietario (no figuran en la sección 3 del plan 003). Recomendaciones para el coordinador:

1. **Partir el CSS en parciales importados desde `globals.css`**, para poder hacer B, C y D en paralelo sin conflictos. La alternativa es hacerlas en serie sobre un solo archivo.
2. **Menú activo con un componente cliente mínimo** (`usePathname`). Es lo mismo que ya hace `LocaleSwitcher` y es lo más sencillo. La alternativa, pasar la ruta desde cada página, toca más archivos.
3. **Mantener el modo oscuro**: ya existe y una prueba lo exige.
4. **Mergear B después de T-15 si T-15 ya modificó `dashboard/layout.tsx`**. Si no, B primero, con la lista de entradas preparada para que T-15 añada la suya.
