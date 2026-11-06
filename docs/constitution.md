# Constitución de ReservaFácil

1. **Aislamiento por empresa.** Toda tabla con datos de usuario o empresa usa RLS. El filtro en la aplicación nunca es la única protección.
2. **La base de datos garantiza las reglas críticas.** Una doble reserva debe ser imposible también con peticiones simultáneas.
3. **Permisos en el servidor.** Ocultar un botón no es un control de seguridad.
4. **Validación en los límites.** Toda entrada externa pasa por Zod.
5. **Sin secretos en el repositorio.** Las claves de servicio solo existen en el servidor.
6. **Datos mínimos.** Solo se recoge lo que la reserva necesita y la retención se documenta en un ADR.
7. **Solo migraciones.** No se edita el esquema a mano.
8. **TypeScript strict.** Sin `any`, sin `as unknown` y sin silenciar el compilador.
9. **Sin coste ni producción por defecto.** Los SMS reales y el despliegue requieren autorización expresa.
10. **Sin sobreingeniería.** Solo la complejidad que pide el requisito.

© VIDAL ECOSYSTEM
