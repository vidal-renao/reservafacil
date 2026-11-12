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

`evidence/owner-empleado-verify-v4.txt`: **una sola pasada limpia** de `scripts/verify.ps1` sobre el código de `e6bf435` (los commits posteriores solo añaden documentación), con la base local recién reiniciada y la máquina sin otras tareas. Las diez etapas en PASS: 281 unitarias, 39 de integración, 976 pgTAP, 155 E2E (5 de esta función) y secretos del build.

Historial honesto de los intentos anteriores (`owner-empleado-verify*.txt`): caída de Node en Windows (`3221226505`); una pasada con pgTAP afectado por restos de esa caída; un E2E de invitaciones que falló una vez por tiempo de espera y pasó 8 de 8 repetido; y un servidor de pruebas caído a mitad mientras corrían otras compilaciones. Ninguna fue un fallo de la función.

## Pendiente

Sin publicar en producción: requiere autorización del propietario. En `peluqueria-vidal` el botón no aparecerá, porque ya tiene la ficha creada a mano.
