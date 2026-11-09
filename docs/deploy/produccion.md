# Despliegue a producción de ReservaFácil

**Estado:** preparado el 2026-11-09 tras la autorización expresa del propietario («pasar a producción»; hosting: Vercel + Supabase en la nube; email: Resend). Este documento es el registro de lo que se hizo y de lo que queda a cargo del propietario. **No contiene ningún secreto**: las claves viven solo en el entorno de Vercel y en el panel de Supabase.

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
