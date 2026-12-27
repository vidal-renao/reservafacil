# Recuperación con resultado explícito — 2026-11-21

Estado: implementación parcial; no conectada al formulario ni desplegada. Rama `codex/password-recovery-status`, base `c658a61`; cambios documentales y evidencias previos preservados.

## Contrato solicitado

El propietario autoriza distinguir públicamente cuenta existente e inexistente. WHEN una cuenta existe y el proveedor acepta la solicitud de recuperación, THE system SHALL mostrar el mensaje de envío. WHEN la cuenta no existe, THE system SHALL mostrar ausencia. WHEN falla la consulta o el envío, THE system SHALL mostrar error y no afirmar ausencia ni éxito. La aceptación por el proveedor no garantiza llegada a la bandeja del destinatario.

## Decisión pendiente de alcance

Auth está compartido. La app no mantiene un registro de cuentas originadas en ReservaFácil; una cuenta nueva puede no tener membresías ni reservas. Usar solo memberships rechazaría clientes válidos. Consultar globalmente Auth revelaría también cuentas de otras aplicaciones. Se pidió al propietario elegir entre registrar la pertenencia a ReservaFácil (recomendado; requiere migración y estrategia para cuentas antiguas) o autorizar la comprobación global. No se implementa la consulta privilegiada sin resolver esta diferencia de alcance.

## Plan restante

1. Concretar el alcance de cuentas y documentar la excepción a ADR-0004, punto 6.
2. Escribir pruebas del lookup elegido, incluida ausencia, errores y aislamiento.
3. Conectar acción y mensajes ES/DE/EN con validación y tratamiento de errores.
4. Actualizar regresión E2E que actualmente exige respuestas idénticas; verificar recuperación local con Mailpit, sin correo real ni cambio de Auth compartido.
5. Ejecutar lint/tipos/unitarias/build y revisión visual; documentar resultados antes de desplegar.

## Evidencia actual

- **Implemented:** helper `src/lib/password-recovery.ts`, todavía sin consumidor de producción.
- **Verified:** `npm run test:unit -- --run tests/unit/password-recovery.test.ts`: rojo inicial por módulo ausente; después cinco pruebas pasan. Cubren inexistencia sin envío, éxito condicionado, fallo de consulta, error del proveedor/429 y excepción de transporte. No son pruebas de un envío real.
- **Pending:** lookup, integración, traducciones, E2E, build, comprobación visual y despliegue.
- **Unknown:** entrega real de recuperación remota. No se ha enviado correo ni alterado cuentas.
- Autorrevisión; sin revisión independiente.

© VIDAL ECOSYSTEM
