# ADR-0002: Arquitectura de la v1

**Estado:** propuesto el 2026-11-06, pendiente de aprobación en la puerta 2.

## Contexto

SPEC-001 está aprobada. Pide aislamiento por empresa con RLS, imposibilidad de doble reserva con concurrencia, modificación atómica de reservas, calendario de días libres, tres idiomas y PWA, todo en local y sin coste.

## Decisión

- Next.js App Router con TypeScript strict, Server Components y Server Actions. Sin API pública aparte.
- Supabase (PostgreSQL 17, Auth, Mailpit) en local con `@supabase/ssr`.
- La disponibilidad y las reglas de reserva viven en funciones SQL; la aplicación valida con Zod y llama a esas funciones.
- Las escrituras públicas (reservar, cancelar y modificar como cliente) son funciones `SECURITY DEFINER` ejecutables solo por `service_role`, invocadas desde Server Actions que aportan la IP para los límites de uso. Las lecturas públicas de huecos y días se conceden a `anon`.
- Doble reserva imposible con `EXCLUDE USING gist` sobre `tstzrange` para reservas `confirmed`.
- Modificación en una sola transacción con `SELECT ... FOR UPDATE`, cambio a `rescheduled` e inserción de la nueva reserva.
- Avisos mediante una tabla outbox escrita en la misma transacción; `pg_cron` encola los recordatorios cada 15 minutos.
- next-intl para DE/EN/ES; PWA con manifest y service worker propios.
- Pruebas: Vitest, pgTAP (`supabase test db`), Playwright con axe y Lighthouse CI.

## Alternativas descartadas

- **Calcular la disponibilidad en TypeScript:** duplicaría reglas entre lectura y escritura y abriría huecos con el cambio de hora.
- **Conceder las RPC de escritura a `anon`:** no permite aplicar el límite por IP de forma fiable.
- **Bloqueo optimista en la aplicación:** no cumple la constitución 2; la base de datos debe impedir el solape.
- **Librería PWA o de calendario:** más dependencias y menos control de accesibilidad del necesario (constitución 10).

## Consecuencias

La lógica crítica se prueba contra PostgreSQL real. El service role solo existe en el servidor de Next.js. Las migraciones son la única forma de cambiar el esquema.
