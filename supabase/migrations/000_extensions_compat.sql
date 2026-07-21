-- ============================================================
-- 000_extensions_compat.sql — Compatibilidad de extensiones para
-- proyectos Supabase NUEVOS, sin modificar ninguna migración histórica.
--
-- POR QUÉ EXISTE: en proyectos Supabase creados recientemente, las
-- extensiones (uuid-ossp, pgvector…) se instalan por defecto en el
-- schema `extensions`, no en `public`. Las migraciones históricas
-- (001 en adelante) llaman funciones/tipos de esas extensiones SIN
-- calificar el schema (p. ej. `uuid_generate_v4()`, no
-- `extensions.uuid_generate_v4()`), asumiendo que son resolubles vía el
-- `search_path` por defecto de la conexión — cierto en proyectos más
-- antiguos (como producción), falso en proyectos nuevos.
--
-- REVISIÓN 2 (esta versión): se descubrió que el ajuste de `search_path`
-- (bloques 3-4 más abajo) NO alcanza a `030_ai_knowledge.sql`, porque sus
-- funciones RPC (`match_ai_knowledge_fts`, `match_ai_knowledge_semantic`)
-- se declaran con `SECURITY DEFINER SET search_path = public` — el
-- `public` queda FIJO en la propia función (práctica de seguridad
-- correcta, previene search_path injection), y ningún ajuste externo de
-- search_path puede alcanzar el interior de esa función. La única forma
-- de que el tipo `vector` resuelva ahí sin tocar 030 es que
-- `public.vector` exista literalmente en el schema `public`. Ver
-- docs/flows-v3/staging-setup.md §7-8 para el historial completo.
--
-- AUDITORÍA DE QUÉ NECESITA ESTA COMPATIBILIDAD (grep exhaustivo sobre
-- las 36 migraciones, detalle completo en docs/flows-v3/migration-review.md):
--   - uuid_generate_v4()  (extensión uuid-ossp) — usado sin calificar en
--     001, 006, 009, 010, 017, 027, 035. Ninguna de estas fija su propio
--     search_path, así que el ajuste a nivel de sesión/base (bloques 3-4)
--     SÍ les alcanza — uuid-ossp se queda en `extensions` sin problema.
--   - vector (tipo + funciones, extensión pgvector) — usado sin calificar
--     en 030, DENTRO de funciones con `search_path` propio fijado a
--     `public` → necesita instalación directa en `public` (bloque 2).
--   - gen_random_uuid() — NO necesita esta compatibilidad: es una
--     función NATIVA de Postgres 13+ (vive en pg_catalog, no en una
--     extensión), resoluble sin importar el search_path. Usada en 026,
--     028, 029, 030, 032, 033, 034.
--   - crypt()/gen_salt() (pgcrypto) — auditado, NINGUNA migración real
--     los usa (el grep inicial dio falso positivo con `decrypt()`, que
--     es una función de la aplicación en TypeScript, no de Postgres).
--     No se agrega compatibilidad para pgcrypto — sería innecesaria.
--
-- Idempotente y compatible con los 3 estados posibles de pgvector (no
-- instalada / instalada en `extensions` / instalada en `public`) — ver
-- bloque 2. No transforma ni borra ninguna fila de ninguna tabla.
-- No se ejecuta contra producción en esta tarea (solo staging,
-- fzwwyggthzotzsdhnlsr) — ver docs/flows-v3/staging-setup.md.
-- ============================================================

-- 1. Asegurar que uuid-ossp exista, EN el schema `extensions` (nunca en
--    `public`, por requisito explícito — ya funciona correctamente ahí,
--    ninguna función histórica fija su propio search_path alrededor de
--    una llamada a uuid_generate_v4()). Si ya existe en cualquier schema
--    (como ocurre en este staging, donde Supabase la pre-instaló en
--    `extensions`), esta sentencia es un no-op por IF NOT EXISTS —
--    Postgres comprueba por NOMBRE de extensión, no reinstala ni mueve
--    nada si ya está presente en otro schema.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

-- 2. pgvector — DEBE terminar en `public` (no en `extensions`), porque
--    030_ai_knowledge.sql la necesita resoluble dentro de funciones con
--    `search_path` fijado a `public`. Maneja los 3 estados posibles sin
--    llamar CREATE EXTENSION más de una vez sobre una extensión que ya
--    existe, y sin mover nada si la extensión no es relocatable (se
--    detiene con un error explícito en ese caso en vez de fallar a medias).
DO $$
DECLARE
  v_schema      text;
  v_relocatable boolean;
BEGIN
  SELECT n.nspname, e.extrelocatable
    INTO v_schema, v_relocatable
    FROM pg_extension e
    JOIN pg_namespace n ON e.extnamespace = n.oid
   WHERE e.extname = 'vector';

  IF v_schema IS NULL THEN
    -- Estado 1: no instalada en ningún schema todavía. Crearla directo
    -- en public — nunca se llamó CREATE EXTENSION antes para esta
    -- extensión, así que esto no viola la regla de "no dos veces".
    CREATE EXTENSION vector WITH SCHEMA public;

  ELSIF v_schema <> 'public' THEN
    -- Estado 2: instalada en otro schema (extensions, en este staging).
    -- Reubicar con el único mecanismo seguro y soportado de Postgres
    -- para esto (ALTER EXTENSION ... SET SCHEMA), y solo si el control
    -- file de la extensión declara que es relocatable. NUNCA se vuelve
    -- a llamar CREATE EXTENSION aquí.
    IF v_relocatable THEN
      ALTER EXTENSION vector SET SCHEMA public;
    ELSE
      RAISE EXCEPTION
        'pgvector no es relocatable en este proyecto (extrelocatable=false) — no se puede reubicar a public de forma segura con ALTER EXTENSION. Requiere intervención manual (posible DROP/recreate con pérdida de objetos dependientes) antes de continuar. No se intentó nada destructivo.';
    END IF;

  END IF;
  -- Estado 3 (implícito): v_schema = 'public' → ya está donde debe
  -- estar (p. ej. en una segunda ejecución de esta migración, o si el
  -- proyecto ya la tenía ahí). No-op — idempotente.
END $$;

-- 3. Además, agregar `extensions` al search_path POR DEFECTO de la base
--    de datos completa (no solo de esta sesión). Esto NO resuelve el
--    caso de 030 (ver bloque 2, que sí lo resuelve), pero sigue siendo
--    útil como red de seguridad general para cualquier función/llamada
--    futura que SÍ dependa del search_path de la conexión (como las que
--    usan uuid_generate_v4() sin fijar su propio search_path).
ALTER DATABASE postgres SET search_path TO "$user", public, extensions;

-- 4. Fijar también el search_path de la SESIÓN ACTUAL (no solo el
--    default para conexiones futuras) — por si el runner de migraciones
--    mantiene una única conexión abierta para toda la corrida en vez de
--    reconectar por archivo. Al no ser `SET LOCAL`, sobrevive al COMMIT
--    de esta transacción y permanece activo para el resto de la sesión.
SET search_path TO "$user", public, extensions;

-- "$user" primero (convención estándar de Postgres/Supabase), luego
-- `public` (esquema de la app + ahora pgvector), luego `extensions` al
-- final (uuid-ossp) — para que un nombre de función/tipo de una
-- extensión nunca haga sombra a uno propio de la app con el mismo nombre.
