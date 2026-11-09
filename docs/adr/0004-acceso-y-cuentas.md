# ADR-0004: Acceso y cuentas

**Estado:** aceptado por el propietario el 2026-11-07, con un cambio pendiente: página intermedia en los enlaces de confirmación (ver docs/qa/aprobaciones.md). Ver la sección «Limitaciones conocidas».

## Contexto

T-05 es la primera tarea con código de aplicación y abre la vía HTTP: login del personal, cuentas de cliente, alta de
peluquerías por invitación, invitaciones de empleados y reserva con enlace. Hay decisiones que afectan a la seguridad y a la
experiencia y que conviene dejar escritas.

## Decisiones

1. **Autorización en el servidor.** Cada página y cada acción comprueba al usuario con `getUser()` (valida contra Auth). Nunca
   se autoriza con `getSession()` ni con el contenido de la cookie. El proxy solo enruta por idioma y refresca la sesión.
2. **Un único proxy.** Next.js 16 renombró el middleware a `proxy.ts` (cierra el riesgo anotado en ADR-0003). Combina
   `next-intl` y el refresco de la sesión de Supabase.
3. **Tres vías de acceso a la base de datos, sin mezclar.** `userRpc` (sesión del usuario, RLS), `serviceRpc` (funciones
   concedidas solo a `service_role`) y consultas con la sesión del usuario. `service_role` no escribe en tablas, solo ejecuta
   funciones. El envoltorio tipado fija qué cliente llama a qué función.
4. **Enlaces de los correos con `token_hash`.** Las plantillas de Auth apuntan a `/auth/confirm` de la aplicación con
   `token_hash` y `type`, no al enlace implícito de GoTrue. Así el enlace funciona desde cualquier dispositivo y no depende
   del navegador que se registró. Se construyen sobre `APP_URL`, nunca sobre la cabecera `Host`.
5. **Plantillas de Auth trilingües** (DE/EN/ES en un mismo correo), porque GoTrue no elige el idioma por usuario de forma
   fiable. REQ-022 queda parcial hasta T-09.
6. **Respuestas indistinguibles** para login fallido, registro de un email existente y recuperación de contraseña, comprobadas
   comparando el texto real en las pruebas E2E (REQ-003 y REQ-031).
7. **Vinculación de la cuenta de cliente al leer, por email verificado** (REQ-004). Como cada reserva de invitado lleva su
   propia ficha (T-03), no se mueven filas: una cuenta con el email verificado ve y cancela las reservas de invitado con ese
   email. Una cuenta con el email sin verificar no ve nada. Consecuencia: quien conoce un email no puede suplantar a su
   dueño, pero una reserva hecha por un tercero con ese email aparecerá en la cuenta del dueño.
8. **Aceptar una invitación de personal exige el email verificado y coincidente** con el de la invitación. Un enlace
   reenviado a otra cuenta no da acceso y no consume la invitación.
9. **La baja de un empleado cambia a la vez la membresía y la ficha** en una sola función, y respeta la regla del último
   owner. Las reservas futuras se conservan para reasignarlas o cancelarlas.
10. **Correo por SMTP desde el servidor** hasta que T-08 lo pase a una cola. Un servidor que no sea local exige
    `EMAIL_REAL_ENABLED=true`, que solo se configura con autorización del propietario (constitución 9).
11. **Contraseña de al menos 10 caracteres** (la configuración por defecto era 6).
12. **Sesión en cookie `httpOnly` y `SameSite=Lax`** (`Secure` cuando `APP_URL` es https). La aplicación no tiene cliente de
    navegador. Cabeceras de seguridad globales: `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`.
13. **`/auth/confirm` rechaza parámetros duplicados** y solo admite `signup` y `recovery`: sin eso, un atacante que fije el
    `redirect_to` de la petición a Auth hace llegar a la víctima un correo legítimo con el `token_hash` del atacante primero
    (fijación de sesión; reproducido y corregido).
14. **La clave anónima y la URL de Supabase no llegan al navegador**, y `verify.ps1` lo comprueba.

## Alternativas descartadas

- **Enlace implícito de GoTrue (`#access_token`):** no llega al servidor y obliga a gestionar la sesión en el cliente.
- **Mover las fichas de invitado a la cuenta al verificar:** choca con `unique(company_id, user_id)` y con que `customer_id`
  de una reserva sea inmutable.
- **Vincular por email sin comprobar que esté verificado:** permitiría leer reservas ajenas registrando un email que no es
  tuyo.

## Antes de producción

La configuración de Auth de `supabase/config.toml` solo vale en local. En el proyecto de Supabase real hay que repetirla y
verificarla en el panel: confirmación de email activada, longitud mínima de contraseña, límites de correos y de registros,
URLs de redirección permitidas (solo el dominio real), plantillas de correo y el proveedor SMTP. Está recogido en la sección 8
de la especificación.

## Consecuencias

La interfaz de T-06 y T-07 reutiliza este envoltorio y estas rutas. Cualquier función nueva que llame la aplicación pasa por
`src/lib/rpc.ts`.

## Limitaciones conocidas

- **La API pública de Auth permite distinguir cuentas existentes** (registro, OTP y tiempo de recuperación). La aplicación no
  lo expone, y no entrega al navegador la clave anónima ni la URL para consultarla, pero no puede impedir que quien tenga ambas
  las use. Falta comprobar el servicio real.
- **Las respuestas de registro y recuperación no son indistinguibles en tiempo** (el camino con cuenta envía un correo). Solo se
  compara el texto y la URL.
- **La confirmación de cuenta es un `GET` que consume el token**, vulnerable a los escáneres de enlaces del correo.
- El proxy no pasa la cookie refrescada a la petición en curso.

## Cambios tras la revisión de seguridad de T-10

- **Confirmar la cuenta no abre sesión** (R-02, login CSRF): con el enlace de confirmación de la cuenta de un atacante, la víctima quedaba dentro de esa cuenta y sus reservas y datos acababan en ella. `/auth/confirm` ahora confirma, cierra cualquier sesión y lleva al inicio de sesión. La recuperación de contraseña sigue abriendo sesión (hace falta para cambiarla): residual declarado en la sección 8 de la especificación.
- **Cambiar la contraseña cierra las demás sesiones** (R-04).
- **`service_role` ya no escribe en las tablas de `public`** (decisión 3, R-13): la imagen de Supabase se lo concedía por defecto y solo estaba retirado en `bookings` y `customers`; lo comprueba una prueba de catálogo (`20_security_review`).
- El idioma que llega como argumento de una Server Action se valida (`asLocale`) antes de usarlo en redirecciones, enlaces y plantillas (R-08).
