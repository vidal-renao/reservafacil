# Despliegue a producción de ReservaFácil

## Preview y demo — entrega 2026-11-21

- **Implemented:** Preview `dpl_8yLRYPg3Jwa3Ajz6reCAeiG2zAGs`, estado READY, [acceso](https://reservafacil-erbwsg9q0-vidal-renaos-projects.vercel.app/es/login). Fuente: rama `task/T-17a-fundamentos`, commit `c658a611689ec4ef7e133af72e6331ffec583216`, copia aislada de src/public/messages y configuración de build. No se promovió ni cambió el dominio de producción. Vercel ejecutó la build (Next 16.4.5, TypeScript, 49 páginas).
- **Autorización:** el propietario decidió continuar con los esquemas existentes, descartando crear staging; autorizó explícitamente transferir la clave de servidor a Preview, mantener su correo como owner y ofrecer también un panel demo. Configuradas 9 variables sensibles solo para Preview mediante el conector Vercel; correos/SMS de la aplicación desactivados y sin secretos de jobs. No se alteró Auth compartido.
- **Verified:** el correo solicitado ya tenía cuenta confirmada y membresía owner activa en Peluquería Vidal; no se modificaron cuenta, contraseña ni membresía. Creada una cuenta ficticia demo y un salón `demo-reservafacil`, con su propia membresía owner, empleado Alex · Demo, servicio Corte · Demo y horarios de lunes a sábado 09–18. Sin reservas, clientes ni comunicaciones reales creados.
- **Verified:** prueba nueva por API: login demo correcto, una sola membresía owner, consulta de membresías de Peluquería Vidal devuelve cero filas. Es una comprobación puntual de RLS, no una auditoría exhaustiva de todas las tablas/RPC. Login de navegador → calendario correcto. Servicios muestra el servicio demo en claro/oscuro, a 375/1280, sin desbordamiento horizontal. GET del despachador devuelve 404.
- **Evidencias:** [resultados](../qa/evidence/remote-preview-2026-11-21/results.json), [móvil claro](../qa/evidence/remote-preview-2026-11-21/services-light-375.png), [escritorio oscuro](../qa/evidence/remote-preview-2026-11-21/services-dark-1280.png). Capturadas las cuatro combinaciones; inspeccionadas visualmente móvil claro y escritorio oscuro. Autorrevisión, sin revisor independiente nuevo.
- **Comandos:** `node test-results/local-demo/prepare-preview.mjs` falló antes de crear variables; se comprobó ausencia de Preview y se utilizó `vercel_create_project_env`. `vercel deploy --yes --target preview --scope vidal-renaos-projects --meta sourceCommit=c658a611689ec4ef7e133af72e6331ffec583216` finalizó con salida 0. `node test-results/local-demo/check-remote.mjs`: primer intento falló por buscar como texto el valor de un input; selector corregido y segunda ejecución salida 0. `git diff --check` correcto. Credenciales y scripts de operación permanecen en test-results ignorado; no se incluyen contraseñas aquí.
- **Pending:** compartir la Preview con visitantes sin cuenta Vercel. La revisión automática rechazó crear un enlace de bypass de siete días y pidió aprobación explícita; no se desactivó la protección. El acceso del propietario a la web utiliza su contraseña existente; no se probó con ella.
- **Unknown/Pending:** pruebas completas de reservas, recuperación y entrega de Auth; `APP_URL` apunta al dominio existente de producción. Las variables de correo de Preview no desactivan el correo de Supabase Auth ni los despachadores de producción que puedan consumir la cola compartida. La demo no es un sandbox de infraestructura, no tiene reinicio automático y sus cambios persisten; usar solo datos ficticios. No se declara producción segura ni cumplimiento nDSG.
- **Proposed:** aprobar un enlace temporal compartible para esta Preview concreta, o conceder acceso individual de Vercel a visitantes identificados. No cambiar la protección global del proyecto.

## Comprobación actual — 2026-11-21

El propietario autoriza preparar el despliegue remoto y pide usar el proyecto gratuito con menos datos, con esquema propio fuera de `public`. Esta sección distingue las comprobaciones nuevas del registro histórico inferior. No se ha ejecutado un nuevo despliegue ni una migración remota en esta comprobación.

- **Verified:** consultas de metadatos mediante Supabase MCP: `upuhppsbolpdpaighzfq` ocupa 52.071.571 bytes frente a 99.396.755 de `focgfmhgfmhmcbywwsej`. Se selecciona el primero por menor tamaño total de base de datos (incluye índices y datos operativos; no equivale a menor número de registros de negocio). Auth tiene 6 y 23 usuarios respectivamente. No se consultaron datos personales.
- **Verified:** en el proyecto seleccionado ya existen `reservafacil` (12 tablas) y `reservafacil_private` (6 tablas), todas con RLS activada y forzada. No se necesita recrear ni mover esas tablas desde `public`. El código admite `SUPABASE_DB_SCHEMA=reservafacil`.
- **Verified:** GET de `/auth/v1/settings` devuelve `mailer_autoconfirm=false` y `disable_signup=false`. El bloqueo histórico de autoconfirmación no refleja la configuración actual. No se ha cambiado Auth. Esto no acredita entrega de correo, recuperación ni registro completo.
- **Verified:** GET de `companies?select=id&limit=0`, perfil `reservafacil`, con credencial anónima, devuelve HTTP 401 / SQLSTATE 42501. No es el antiguo PGRST106 de esquema no expuesto. El acceso anónimo directo a esa tabla está denegado; no se presenta como prueba de funcionamiento autenticado.
- **Pending:** revisión de funciones privilegiadas señaladas por los advisors, pruebas del esquema transformado, recorridos autenticados y despliegue de la nueva versión. Las advertencias de funciones SECURITY DEFINER no demuestran por sí solas una vulnerabilidad; requieren verificar sus permisos y controles. Véase [documentación del aviso](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable).
- **Proposed:** si se mantiene el objetivo de una copia separada de pruebas, usar `reservafacil_staging` y `reservafacil_staging_private` dentro del proyecto seleccionado. Los esquemas existentes contienen datos y no deben utilizarse como sandbox. Los nuevos esquemas todavía no se han creado. Auth y los recursos seguirían compartidos entre aplicaciones.
- **Implemented en esta comprobación:** ninguna modificación remota; ningún proyecto, servicio de pago o comunicación creado. Solo se actualiza esta documentación.

El registro inferior se conserva como histórico y no sustituye estas evidencias actuales.

**Estado:** preparado el 2026-11-09 tras la autorización expresa del propietario («pasar a producción»; hosting: Vercel + Supabase en la nube; email: Resend). Este documento es el registro de lo que se hizo y de lo que queda a cargo del propietario. **No contiene ningún secreto**: las claves viven solo en el entorno de Vercel y en el panel de Supabase.

## 0. Estado real del despliegue (actualizado el 2026-11-09)

| Paso | Estado |
|---|---|
| Repositorio privado `vidal-renao/reservafacil` en GitHub, rama principal `main` | **Hecho** |
| Esquema propio en Supabase (proyecto `upuhppsbolpdpaighzfq`, región Zúrich): `reservafacil` y `reservafacil_private`, 12 tablas con RLS forzada, 61 funciones, 3 trabajos de `pg_cron` con prefijo | **Hecho y comprobado** (sección 3) |
| Proyecto de Vercel `reservafacil` (equipo `vidal-renaos-projects`), conectado al repositorio, Next.js, Node 24, funciones en Fráncfort (`fra1`) | **Hecho**. Dirección de producción: `https://reservafacil-sigma.vercel.app` (`reservafacil.vercel.app` estaba ocupada). Despliegue READY |
| Variables de entorno de Producción en Vercel (14; los secretos como *sensitive*) | **Hecho** (`scripts/write-env-production.mjs` y `scripts/push-env-vercel.mjs`, sin mostrar valores). Falta `SMTP_PASSWORD` (clave de Resend) |
| Exponer el esquema `reservafacil` en la API de Supabase | **NO hacer todavía** (ver el bloqueo de seguridad de abajo). Hoy la API responde `PGRST106: Invalid schema`: la aplicación está desplegada pero sin acceso a los datos |
| Planificador del despachador (`pg_cron` + `pg_net`), Auth y correo de Auth | Pendientes (secciones 3 y 4) |

**BLOQUEO DE SEGURIDAD (encontrado el 2026-11-09, antes de exponer nada):** el proyecto de Supabase compartido tiene **`mailer_autoconfirm = true`** (no pide confirmar el email) y el registro abierto (`disable_signup = false`). ReservaFácil da por bueno el email de una cuenta solo si Auth lo marcó como confirmado (`email_confirmed_at`; ADR-0004, decisión 7): con eso una cuenta ve, cancela, exporta y anonimiza las reservas de invitado hechas con ese email (REQ-005, REQ-029). Con la confirmación desactivada, **cualquiera podría registrarse con el email de otra persona y quedar como «verificado»**, y acceder a sus reservas y datos. Por eso el esquema no se expone. Salidas: (1) un proyecto de Supabase **propio** para ReservaFácil (la más limpia; exige liberar uno de los dos proyectos del plan gratuito o subir de plan), (2) activar «Confirm email» en el proyecto compartido (cambia el registro de las demás aplicaciones y exige SMTP), (3) no usar la verificación de Auth y construir una propia (cambio grande).

**Por qué un esquema propio:** el plan gratuito de Supabase limita a dos proyectos, y los dos ya están ocupados por otras aplicaciones del propietario (cada una en sus propios esquemas). ReservaFácil usa el proyecto con menos datos (`upuhppsbolpdpaighzfq`, 41 MB y 6 usuarios) con sus propios esquemas, como las demás. `scripts/build-schema-sql.mjs` genera `deploy/supabase/*.sql` a partir de las migraciones (`public` pasa a `reservafacil`, `private` a `reservafacil_private`, los trabajos de cron se prefijan y se quita el único cambio de privilegios global); las 976 pruebas pgTAP traducidas pasan contra esos esquemas en local. La aplicación usa `SUPABASE_DB_SCHEMA=reservafacil`.

**Lo que implica compartir proyecto (decídelo con conocimiento):**
- **Auth es común a todo el proyecto:** los usuarios (`auth.users`), la confirmación de email, la longitud de contraseña, las plantillas de correo, el SMTP y las URL permitidas son del proyecto entero. Una cuenta de otra aplicación puede iniciar sesión en ReservaFácil (no ve nada: sin membresía no hay acceso a ninguna empresa) y cambiar las plantillas de `confirmation`/`recovery` a las de ReservaFácil afectaría a los correos de las demás aplicaciones del proyecto. Hay que revisarlo antes de tocar la configuración de Auth.
- **La clave `service_role` es común a todo el proyecto** (da acceso a todos los esquemas). Es preferible una clave secreta propia (API Keys > Create new secret key, nombre `reservafacil`): `scripts/write-env-production.mjs` la usa si existe.
- **Copias de seguridad, pausa por inactividad y límites** son los del proyecto compartido y su plan.

## 1. Componentes

| Pieza | Dónde | Notas |
|---|---|---|
| Aplicación (Next.js 16, Node 24) | Vercel, proyecto `reservafacil` | Despliegue desde GitHub (repositorio privado `vidal-renao/reservafacil`, rama `main`) |
| Base de datos y Auth | Supabase, proyecto `reservafacil`, región `eu-central-2` (Zúrich) | Migraciones de `supabase/migrations` aplicadas en orden |
| Correo (Auth y avisos) | Resend por SMTP (`smtp.resend.com`) | Necesita un dominio verificado (sección 5) |
| SMS | **Simulado** (`SMS_PROVIDER=simulated`, `SMS_REAL_ENABLED=false`) | Ningún SMS real sale; verificar el teléfono y elegir proveedor son tareas aparte |
| Planificador del despachador | `pg_cron` + `pg_net` de Supabase llamando a `/api/jobs/dispatch` cada 5 minutos | El plan Hobby de Vercel limita sus cron a uno al día; este planificador no depende de Vercel |

## 2. Variables de entorno del despliegue (Vercel, entorno Production)

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Del proyecto de Supabase (la clave de servicio nunca llega al navegador; el análisis de secretos de la compilación lo comprueba) |
| `APP_URL` | La dirección pública definitiva (https, sin barra final). Los enlaces de los correos salen siempre de aquí |
| `TRUSTED_PROXY_HOPS` | `1` (Vercel directo). **Hay que verificarlo con una petición real** (sección 6) |
| `JOBS_SECRET` | Al menos 32 caracteres aleatorios; el mismo valor que usa el planificador |
| `EMAIL_REAL_ENABLED` | `true` |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.resend.com` / `465` |
| `SMTP_USER` / `SMTP_PASSWORD` | `resend` / la clave de API de Resend (la crea y la pone el propietario) |
| `EMAIL_FROM` | `ReservaFácil <no-reply@TU-DOMINIO>` (dominio verificado en Resend) |
| `SMS_PROVIDER` / `SMS_REAL_ENABLED` | `simulated` / `false` |

## 3. Base de datos

Las 23 migraciones se aplican en orden con `supabase db push` (o una a una). Después, en el SQL del proyecto:

1. Comprobar que `pg_cron` está activo (`select * from cron.job;` debe listar `enqueue_reminders`, `purge_expired` y `apply_retention`).
2. Activar `pg_net` y programar el despachador. La URL y el secreto son del entorno, por eso **no** van en una migración:

```sql
create extension if not exists pg_net;
-- Guardar el secreto en el Vault (una sola vez; sustituye el valor por el de JOBS_SECRET):
select vault.create_secret('<JOBS_SECRET>', 'jobs_secret');
select cron.schedule(
  'dispatch_notifications',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://<APP_URL>/api/jobs/dispatch',
       headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_secret')),
       body := '{}'::jsonb) $$
);
```

3. Crear la primera empresa: la alta es por invitación (REQ-001). `scripts/create-company-invitation.mjs` se niega a ejecutarse contra una base que no sea local; para producción tiene el modo `--print-sql`, que no se conecta a ninguna base: `node scripts/create-company-invitation.mjs --print-sql --app-url https://TU-DOMINIO`. Genera un token de 256 bits, imprime el `insert` con solo su SHA-256 para ejecutarlo en el SQL de Supabase (`private.company_invitations`) y el enlace de alta, que se muestra una sola vez y se entrega al dueño del salón (caduca a los 7 días y es de un solo uso).

## 4. Auth (panel de Supabase, Authentication)

Lo que en local está en `supabase/config.toml` hay que repetirlo en el proyecto real (ADR-0004): confirmación de email **activada**, longitud mínima de contraseña **10**, **Site URL** = `APP_URL`, **Redirect URLs** = `APP_URL/**`, SMTP personalizado (Resend), y las plantillas de `supabase/templates/` (confirmación y recuperación apuntan a `/auth/confirm`). Sin el SMTP propio, el correo integrado de Supabase está muy limitado y no sirve en producción.

## 5. Lo que depende del propietario

- **Dominio y Resend:** Resend solo envía a cualquier destinatario desde un dominio verificado (registros DNS en el proveedor del dominio). Sin dominio, el correo de producción no puede salir a clientes reales.
- **Clave de API de Resend:** se crea en el panel de Resend y se pone en Vercel (`SMTP_PASSWORD`), no en el chat.
- **Plan de Supabase:** el plan gratuito pausa el proyecto tras una semana sin actividad y no incluye copias de seguridad automáticas. Para producción real se recomienda el plan Pro.
- **Plan de Vercel:** el plan Hobby es solo para uso no comercial; un servicio con clientes de pago requiere Pro.
- **Revisión legal** de los textos de privacidad y consentimiento, y de los plazos de retención (ADR-0008).

## 6. Comprobaciones posteriores al despliegue

1. `GET /de` responde 200 y `/de/login` también; `GET /api/jobs/dispatch` sin secreto responde 404 (despachador cerrado).
2. **IP del cliente (`TRUSTED_PROXY_HOPS`):** hacer una reserva de prueba y comprobar en `private.rate_limit_hits` que la IP guardada no es la del grupo `unknown`. Mientras no se verifique, el límite por IP (REQ-028) no está comprobado en producción.
3. Registro de una cuenta de prueba: llega el correo de confirmación, el enlace abre `/auth/confirm` y lleva al inicio de sesión.
4. El despachador: tras una reserva de prueba con email, el aviso sale (estado `sent` en `notification_outbox`) y el correo llega.
5. Lighthouse móvil sobre la dirección real (NFR-003).

## 7. Qué no cubre este despliegue (declarado)

- SMS reales, WhatsApp real y verificación del teléfono: siguen simulados o bloqueados.
- Tope de emails por destinatario (R-03): hay límite por IP, pero no por destinatario; un tercero puede recibir correos de reservas hechas con su email.
- CSP completa y HSTS (sección 8 de la especificación).
- Copias de seguridad y recuperación: dependen del plan de Supabase.

## Enlace demo autorizado — 2026-11-21
El propietario autorizó expresamente el enlace compartible durante siete días. Creado alias reservafacil-demo-20261121.vercel.app para dpl_8yLRYPg3Jwa3Ajz6reCAeiG2zAGs, con bypass scope shareable-link y TTL 604800. Caduca 2026-11-28 a las 13:32:47 Europe/Vienna. El token no se guarda en documentación. Verificado mediante HTTP en una sesión nueva: login de la app responde 200 sin login Vercel; navegación posterior con cookie también muestra el login. Producción y protección global sin cambios. La creación sobre el deployment original devolvió 409 por enlace previo; se resolvió con alias dedicado, sin revocar accesos existentes. Sustituye el Pending de compartir la Preview registrado arriba.
