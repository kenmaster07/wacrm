# Migración 035_flows_v3.sql — Respaldo y procedimiento de rollback

> Procedimiento exacto a seguir ANTES de aplicar `035_flows_v3.sql` en cualquier entorno con datos reales
> (staging o producción), y cómo revertirla si algo sale mal. La migración es 100% aditiva (ver
> `migration-review.md`), lo que hace el rollback estructuralmente simple: nada se borra ni se transforma,
> así que revertir es "deshacer lo añadido", no "recuperar datos perdidos".

## 1. Respaldo previo (obligatorio antes de aplicar)
1. **Dump completo de la base** antes de aplicar, vía el dashboard de Supabase (Database → Backups) o
   `pg_dump` si hay acceso directo a la connection string. Guardar fuera de la base, con fecha en el nombre
   (p. ej. `wacrm-pre-035-2026-07-10.sql`).
2. **Export específico de Flujos** (más rápido de verificar/restaurar que el dump completo): para cada
   `flows` existente, `GET /api/flows/[id]/export` (ruta ya existente, ver `untracked-api-audit.md`) y
   guardar el JSON. Alternativa: `SELECT * FROM flows; SELECT * FROM flow_nodes; SELECT * FROM flow_runs
   WHERE status='active';` exportado a CSV/JSON.
3. Confirmar que el respaldo es restaurable (al menos verificar que el archivo no está vacío y tiene el
   conteo de filas esperado) antes de proceder.

## 2. Aplicar en un entorno AISLADO primero
Nunca aplicar directo en producción. Orden recomendado:
1. Proyecto Supabase de staging (o rama/branch de Supabase si el plan lo soporta) — clon de producción o
   vacío con las migraciones 001-034 ya aplicadas.
2. Aplicar `035_flows_v3.sql` ahí.
3. Correr el checklist de `test-plan.md` §4 (F0) + la prueba de RLS con 2 `account_id` de `migration-review.md` §6.
4. Solo si todo pasa, aplicar en producción.

## 3. Rollback — qué revertir y cómo
Como 035 es puramente aditiva, revertir es eliminar lo añadido, EN ORDEN INVERSO al de creación (para
respetar las dependencias de FK):

```sql
-- 1. Quitar de la publicación realtime (si se agregó)
ALTER PUBLICATION supabase_realtime DROP TABLE IF EXISTS flow_jobs;

-- 2. Borrar las tablas nuevas (CASCADE limpia sus propios índices/políticas/triggers)
DROP TABLE IF EXISTS flow_triggers;
DROP TABLE IF EXISTS flow_media_library;
DROP TABLE IF EXISTS flow_jobs;
DROP TABLE IF EXISTS flow_versions;  -- ver nota FK abajo
DROP TABLE IF EXISTS flow_folders;   -- ver nota FK abajo

-- 3. Quitar las columnas añadidas a flow_run_events (revertir el CHECK a la forma pre-035)
ALTER TABLE flow_run_events DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check;
ALTER TABLE flow_run_events ADD CONSTRAINT flow_run_events_event_type_check
  CHECK (event_type IN (
    'started','node_entered','message_sent','reply_received','fallback_fired',
    'handoff','timeout','error','completed'
  ));
-- (Si 034_commerce_events.sql SÍ se aplicó y se quiere conservar, usar su versión del CHECK en vez de
-- la anterior — decidir caso por caso, no asumir.)

-- 4. Quitar columnas añadidas a flow_runs
ALTER TABLE flow_runs DROP CONSTRAINT IF EXISTS flow_runs_status_check;
ALTER TABLE flow_runs ADD CONSTRAINT flow_runs_status_check
  CHECK (status IN ('active','completed','handed_off','timed_out','paused_by_agent','failed'));
ALTER TABLE flow_runs
  DROP COLUMN IF EXISTS flow_version_id,
  DROP COLUMN IF EXISTS current_node_id,
  DROP COLUMN IF EXISTS retry_count,
  DROP COLUMN IF EXISTS last_error;

-- 5. Quitar columnas añadidas a flows (IMPORTANTE: primero quitar las FK antes de las tablas referenciadas,
--    o hacerlo en este orden que ya deja las tablas referenciadas sin dependientes)
ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_published_version_id_fkey;
ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_folder_id_fkey;
ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN ('keyword','first_inbound_message','manual'));
ALTER TABLE flows
  DROP COLUMN IF EXISTS schema_version,
  DROP COLUMN IF EXISTS folder_id,
  DROP COLUMN IF EXISTS whatsapp_config_id,
  DROP COLUMN IF EXISTS draft_graph,
  DROP COLUMN IF EXISTS is_shared,
  DROP COLUMN IF EXISTS share_slug,
  DROP COLUMN IF EXISTS migrated_from_legacy_id,
  DROP COLUMN IF EXISTS published_version_id;
```

**Nota de orden**: los `DROP TABLE` del paso 2 deben ir ANTES del paso 5 si `flows` aún tiene las FK hacia
`flow_folders`/`flow_versions` — o bien quitar las FK primero (paso 5, líneas 1-2) y luego las tablas (paso 2)
en cualquier orden. La secuencia de arriba (2 antes de 5) funciona porque `ON DELETE SET NULL`/`ON DELETE
CASCADE` en las FK no bloquea el DROP de la tabla referenciada — Postgres solo pide que no haya OTRAS FK
activas hacia ella al momento del DROP, y aquí la única es la de `flows`, que se quita en el paso 5. Para
mayor seguridad, ejecutar el rollback completo dentro de una transacción (`BEGIN; ... COMMIT;`) y revisar el
resultado antes de confirmar.

## 4. Si el rollback se necesita DESPUÉS de que ya hay runs v3 en producción
Esto NO debería ocurrir mientras F0-F5 estén en curso (el motor v3 no se activa hasta F1, y solo para flujos
con `schema_version=3` creados explícitamente en `/flows-v3`). Si ocurriera:
1. Confirmar `SELECT count(*) FROM flow_runs WHERE flow_version_id IS NOT NULL AND status='active';` — si hay
   runs activos v3, decidir con el usuario si migrarlos a `handed_off`/`canceled` antes de borrar columnas,
   o esperar a que terminen.
2. Nunca ejecutar el rollback del §3 con runs v3 activos sin decisión explícita — perderían su
   `flow_version_id`/`current_node_id` y quedarían huérfanos.

## 5. Verificación post-rollback
`SELECT column_name FROM information_schema.columns WHERE table_name='flows';` no debe listar ninguna de las
columnas v3. `\dt flow_versions` (o el equivalente) debe fallar con "no existe". Los flujos v1 existentes
deben seguir funcionando sin cambios (probar con un mensaje real de WhatsApp por el túnel).
