# ADR-0006: Flujo público de reserva

**Estado:** propuesto el 2026-11-07 en T-07, pendiente de confirmación del propietario.

## Contexto

T-07 abre al público lo que T-03 y T-04 ya imponían en la base de datos: reservar, ver, cancelar y modificar. Quien llega no tiene sesión (o tiene una cuenta de cliente), así que hay que decidir cómo se identifica, de dónde sale la IP para el límite de uso, y qué hace la pantalla cuando algo falla.

## Decisiones

1. **Todo el flujo es de servidor y por enlaces.** Servicio, empleado, mes, día y hueco van en la dirección (`/{idioma}/{slug}/book?service=…&employee=…&month=…&day=…&slot=…`); el calendario mensual es una tabla donde los días con huecos son enlaces y el resto es texto. No hace falta JavaScript en el navegador (salvo un botón que se desactiva al enviar, para que un doble clic no mande dos reservas) y todo se maneja con teclado. Cada página se genera en cada petición (`force-dynamic`): un hueco ocupado desaparece al recargar. Los datos personales no van en la dirección.
2. **La empresa sale del slug, el usuario de la sesión.** Nada de eso se lee del formulario. Con sesión, el email de la reserva es el de la cuenta (la ficha conserva el de la primera reserva y no se pueden tener dos emails por cuenta); sin sesión, el que escribe el cliente.
3. **La confirmación es la propia página del enlace.** Hasta T-08 no se envía ningún email: tras reservar se redirige a `/booking/{token}?new=1`, con un aviso de que esa página es el acceso personal a la reserva. El token pasa por la dirección (como cualquier enlace de reserva) y esas rutas llevan `Referrer-Policy: no-referrer` y `Cache-Control: no-store`, también las subrutas (`/change`). REQ-005 («enviar por email») y REQ-020 quedan **Pending (T-08)**.
4. **Cancelar y modificar son acciones con confirmación en el servidor.** Los botones solo se ofrecen con 12 h o más, pero quien decide es la función de base de datos al enviar. Cancelar pide un paso de confirmación. Al modificar se conserva el servicio y se puede cambiar día, hora y empleado, **nunca «cualquiera»** (la función de base de datos usa `null` con otro significado). Se identifica la reserva por el enlace o por la cuenta, nunca por un identificador suelto.
5. **El hueco nuevo puede solapar con el de la propia reserva** (REQ-033). Funciones aparte (`available_slots_for_change`, `available_days_for_change`) ignoran la reserva que se mueve, y solo se ofrecen si está confirmada y faltan 12 h o más. Como la reserva se identifica por enlace o cuenta, no se puede comparar la disponibilidad con y sin una reserva ajena para averiguar cuándo es.
6. **La cuenta del cliente actúa sobre las reservas de invitado de su email verificado.** «Mis reservas» ya las mostraba (ADR-0004); cancelar y modificar daban «no encontrada». Ahora `resolve_customer_booking` también acepta la ficha sin cuenta con el email verificado de la cuenta. No actúa sobre fichas ligadas a otra cuenta ni con el email sin verificar.
7. **IP del cliente para el límite por IP (REQ-028).** Se cuenta desde el final de `x-forwarded-for` tantas entradas como proxies de confianza (`TRUSTED_PROXY_HOPS`, por defecto 1). Una cabecera con menos entradas, con basura o con una IPv6 con zona cae en un grupo común «unknown»: nunca se usa un texto arbitrario como clave. **Sin un proxy de confianza que fije esa cabecera, el límite por IP no protege** y, además, todas las peticiones sin cabecera comparten un único cupo de 10 reservas por hora. Es **Unknown** hasta elegir el despliegue y **bloquea la puerta 3**.
8. **Cada fallo tiene mensaje traducido y una salida** (NFR-004): hueco ocupado (se refresca la página y se elige otro), demasiados intentos y demasiadas reservas abiertas (con el teléfono del salón), datos inválidos, menos de 12 h (con el teléfono), reserva no modificable. Un fallo inesperado cae en `error.tsx` con «reintentar» y «volver al inicio».
9. **Aviso previo a menos de 12 h** (REQ-015): al elegir un hueco que queda a menos de 12 h, antes de confirmar, se avisa de que ya no podrá cancelarse ni modificarse por internet, con el teléfono del salón; también en la modificación.

## Alternativas descartadas

- **Un cliente de navegador (JavaScript) para el calendario:** obligaría a entregar la clave anónima y la URL de Supabase al navegador (ADR-0004, decisión 14) y empeora el rendimiento de la página pública.
- **Enviar el enlace por email ya:** es T-08 (cola, plantillas y proveedor).
- **Un único `employee = null` para «cualquiera» y «el mismo» al modificar:** es lo que hace la función de base de datos y se prestaría a confusión; la pantalla resuelve el empleado antes de llamar.

## Limitaciones conocidas

- **Sin email, un invitado que pierde la página de confirmación no puede recuperar su enlace** y, con el tope de 3 reservas activas, no puede reservar más: debe llamar al salón. Se resuelve con T-08.
- **Datos personales tras un error:** al volver de un error de validación se pierden nombre, email y teléfono (no van en la dirección por diseño), y el mensaje no dice qué campo falló.
- **El texto del consentimiento de SMS promete recordatorios que llegan con T-08.**
- **Carga:** cada visita del calendario hace de 3 a 5 llamadas a la base de datos, sin caché ni límite de lectura; `available_days` recorre hasta 31 días por visita. Hay un límite por IP solo para reservar.
- **`normalize_ip` de la base de datos** (T-03) convierte un texto que no es una IP en clave tal cual; la aplicación ya no se lo envía, pero la función sigue aceptándolo.
- **Lighthouse (NFR-003)** se mide en T-10; no se añade una herramienta nueva sin autorización.
