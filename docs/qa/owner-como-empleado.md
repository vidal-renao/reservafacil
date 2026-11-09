# QA: el owner puede crear su propia ficha de empleado

**Fecha:** 2026-11-09 · **Rama:** `feat/owner-como-empleado` · **Revisión:** **autorrevisión del implementador, no independiente**: sin migraciones, usa la política `employees_insert` y los permisos de columna ya existentes.

## Origen

En la primera prueba real, un salón de una sola persona no podía recibir reservas: el alta no crea ficha de empleado y Equipo solo invita por email. Se resolvió con un `insert` manual en producción.

## Qué se entrega

- En la pantalla del equipo, el owner sin ficha ve un formulario con su nombre público y el botón «Añadirme como empleado» (de/en/es).
- La cuenta sale de la sesión, no del formulario. RLS exige ser owner de esa empresa.
- El doble envío no duplica ni cambia la ficha: lo impide `unique (company_id, user_id)`.
- Sin cambios de base de datos.

## TDD

| Etapa | Rojo | Verde |
|---|---|---|
| Unitarias | `evidence/owner-empleado-rojo.txt`: 4 fallos | `panel-schemas.test.ts` |
| E2E | **Desviación:** el rojo no es válido; el servidor no llegó a arrancar porque la prueba unitaria importaba un esquema inexistente y falló la compilación | `owner-employee.spec.ts` (5) |

Sin mutaciones: la fuerza de las E2E no está demostrada con ellas.

## Evidencia

`evidence/owner-empleado-verify.txt`, sobre el commit `e6bf435`:

- Primer intento: Node cayó con `3221226505` (entorno de Windows) en integración y E2E, y dejó una empresa de prueba `nt-*` en la base local.
- Segundo intento: 281 unitarias, 39 de integración, 155 E2E y secretos en verde. pgTAP falló en 3 aserciones de 976 que cuentan filas globales, por esa empresa sobrante.
- Se reinició solo la base local y pgTAP repetido: 976 en verde. **No es una única pasada limpia de todas las etapas.**

## Pendiente

Sin publicar en producción: requiere autorización del propietario. En `peluqueria-vidal` el botón no aparecerá, porque ya tiene la ficha creada a mano.
