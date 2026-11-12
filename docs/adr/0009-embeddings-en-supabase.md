# ADR-0009: embeddings dentro de Supabase, sin API externa

**Estado:** Aceptada (2026-11-12), por instrucción del propietario: «los embeddings no los hacemos por API sino por base de datos Supabase».

## Contexto

Ninguna función del MVP usa embeddings. El candidato natural es el chat de WhatsApp de SPEC-002 (entender lo que pide el cliente), que queda después del MVP.

## Decisión

1. Los vectores se guardan y se comparan en PostgreSQL con `pgvector`. En el proyecto compartido, la extensión `vector` 0.8.0 ya está instalada en el schema `extensions` (comprobado el 2026-11-12).
2. Se generan sin servicios externos, con el modelo integrado `gte-small` de Supabase Edge Functions (`new Supabase.ai.Session('gte-small')`, 384 dimensiones), según la documentación de Supabase consultada el 2026-11-12.
3. Las tablas y funciones van en los schemas `reservafacil` y `reservafacil_private`, con RLS como el resto.
4. Prohibido enviar texto de clientes a APIs de embeddings de terceros (OpenAI u otras).

## Consecuencias y riesgos

- **PostgreSQL no puede generar los vectores por sí mismo** con las extensiones disponibles. La generación ocurre en el Edge Runtime de Supabase, dentro de la plataforma, y la búsqueda en la base de datos.
- **`gte-small` está entrenado solo para inglés** y corta a 512 tokens. Con textos en alemán y español la calidad será peor. Hay que medirla con ejemplos reales antes de depender de ella.
- Las invocaciones de Edge Functions cuentan contra la cuota gratuita del proyecto compartido con otras apps.
- Si la calidad no basta, cambiar de modelo o de proveedor es una decisión del propietario.
