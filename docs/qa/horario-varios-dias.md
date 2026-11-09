# QA: horario semanal con varios días a la vez (mejora de REQ-008)

**Fecha:** 2026-11-09 · **Rama:** `feat/horario-varios-dias` · **Revisión:** **autorrevisión del implementador, no independiente**: no hay migraciones ni superficie nueva; es el mismo INSERT, con la misma RLS, para varias filas.

## Origen

En la primera prueba real en producción, el dueño tuvo que enviar el formulario una vez por cada día para poner de lunes a viernes.

## Qué se entrega

- El desplegable de día pasa a ser un grupo de casillas (`fieldset`/`legend`). Por defecto, solo el lunes marcado, igual que antes.
- `scheduleSchema` recibe `weekdays`: de 1 a 7 días válidos, sin repetidos y en orden.
- `addScheduleAction` inserta todas las filas en una sola sentencia: se guardan todos los días o ninguno.
- El aviso de solape dice ahora que no se ha guardado nada (de/en/es). Se elimina la clave `schedule.weekday`, sin uso.
- Sin cambios de base de datos: no hay que aplicar nada en Supabase para publicarlo.

## TDD

| Etapa | Rojo | Verde |
|---|---|---|
| Unitarias | 3 fallos en `panel-schemas.test.ts` antes de implementar (salida de consola, sin archivo) | `panel-schemas.test.ts` |
| E2E | **Desviación:** se escribieron antes de la pantalla, pero no se ejecutaron en rojo | `panel-schedule.spec.ts`, 2 pruebas nuevas |

## Qué cubren las pruebas nuevas

- Cinco días de una vez crean cinco filas con el tramo correcto, comprobado en la base de datos, y se ven en la lista.
- Si uno de los días se solapa, no se guarda ninguno.
- Sin ningún día marcado se rechaza y no se guarda nada.
- Unitarias: lista vacía, días fuera de rango, valores no numéricos, más de 7 elementos, tipo incorrecto y repetidos.
- Se mantienen las de permisos (un empleado no toca el horario de otro), axe y 375 px, ahora sobre el formulario nuevo.

## Evidencia

`evidence/horario-varios-dias-verify.txt`: `scripts/verify.ps1` en verde. 277 unitarias, 39 de integración, pgTAP, 150 E2E y comprobación de secretos en el build.

## Pendiente

- Sin publicar en producción: requiere autorización del propietario.
- Los datos del usuario no se migran: los tramos existentes siguen igual.
