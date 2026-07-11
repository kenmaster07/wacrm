-- ============================================================
-- 035_flows_v3.sql — Fundación del nuevo módulo Flujos (v3)
--
-- NOTA DE NUMERACIÓN: originalmente creado como 032_flows_v3.sql, pero ya
-- existían (sin comitear, ver docs/flows-v3/untracked-api-audit.md) las
-- migraciones 032_media_assets.sql, 033_flow_follow_up_jobs.sql y
-- 034_commerce_events.sql de otro trabajo previo no relacionado con v3.
-- Renumerado a 035 para no colisionar con esa cadena. En particular,
-- 034_commerce_events.sql también hace DROP+CREATE de
-- flow_run_events_event_type_check — esta migración FUSIONA sus valores
-- (follow_up_sent, follow_up_failed, sale_detected) en su propia versión
-- de ese CHECK para que aplicar 032→033→034→035 en orden no borre nada.
--
-- Aditiva y de coexistencia: NO borra ni altera datos del módulo viejo.
-- El esquema v1 (flows/flow_nodes/flow_runs/flow_run_events) sigue vivo y
-- operativo. Un flujo es "v3" cuando flows.schema_version = 3.
--
-- Principios (ver docs/flows-v3/implementation-plan.md):
--   - draft visual (flows.draft_graph) != versión publicada inmutable
--     (flow_versions.graph) != estado de ejecución (flow_runs).
--   - Puertos de salida tipados: los edges viven en el array `edges` del
--     grafo (draft y versión), con `source_port` string estable — NO en
--     el config del nodo, NO por índice visual.
--   - Multi-tenant por account_id + RLS con is_account_member() (017).
--
-- PRECONDICIÓN: requiere que 032_media_assets.sql, 033_flow_follow_up_jobs.sql
-- y 034_commerce_events.sql ya se hayan aplicado (o decidido no aplicarlas —
-- en ese caso, quitar las tres líneas de follow_up_sent/follow_up_failed/
-- sale_detected del bloque 5 de abajo antes de ejecutar esta).
--
-- Idempotente — seguro de re-ejecutar.
-- ============================================================

-- ============================================================
-- 1. flows — columnas v3 (aditivas, nullable / con default)
-- ============================================================
-- schema_version distingue filas v1 (1, default) de v3 (3). El motor y la
-- UI ramifican por este campo durante la coexistencia.
ALTER TABLE flows
  ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE flows
  ADD COLUMN IF NOT EXISTS folder_id UUID,
  -- El "bot" del diseño = la conexión WhatsApp de la cuenta. NULL = usa la
  -- (única) whatsapp_config de la cuenta.
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL,
  -- Grafo visual editable (React Flow: nodes con x/y + edges + viewport).
  -- Lo que autoguarda el editor. El motor NUNCA lee de aquí.
  ADD COLUMN IF NOT EXISTS draft_graph JSONB,
  ADD COLUMN IF NOT EXISTS is_shared BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS share_slug TEXT,
  -- Marca el flujo v1 del que se migró esta fila v3 (idempotencia/reversión
  -- de la migración de datos — ver data-migration-plan.md).
  ADD COLUMN IF NOT EXISTS migrated_from_legacy_id UUID;

-- Ampliar el CHECK de trigger_type para admitir los tipos v3 (ai_intent,
-- catch_all). Retrocompatible: el módulo viejo nunca escribe esos valores;
-- ampliar el conjunto permitido no rompe filas ni escrituras existentes.
ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword', 'first_inbound_message', 'manual',   -- v1 (intactos)
    'ai_intent', 'catch_all'                        -- v3
  ));

CREATE INDEX IF NOT EXISTS idx_flows_folder ON flows(folder_id);
CREATE INDEX IF NOT EXISTS idx_flows_schema_version ON flows(schema_version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_flows_share_slug
  ON flows(share_slug) WHERE share_slug IS NOT NULL;

-- ============================================================
-- 2. flow_folders — carpetas de organización
-- ============================================================
CREATE TABLE IF NOT EXISTS flow_folders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flow_folders_account ON flow_folders(account_id);

ALTER TABLE flow_folders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_folders_select ON flow_folders;
DROP POLICY IF EXISTS flow_folders_insert ON flow_folders;
DROP POLICY IF EXISTS flow_folders_update ON flow_folders;
DROP POLICY IF EXISTS flow_folders_delete ON flow_folders;
CREATE POLICY flow_folders_select ON flow_folders FOR SELECT USING (is_account_member(account_id));
CREATE POLICY flow_folders_insert ON flow_folders FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY flow_folders_update ON flow_folders FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY flow_folders_delete ON flow_folders FOR DELETE USING (is_account_member(account_id, 'agent'));

-- Ahora que flow_folders existe, enlazar flows.folder_id.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'flows_folder_id_fkey' AND table_name = 'flows'
  ) THEN
    ALTER TABLE flows
      ADD CONSTRAINT flows_folder_id_fkey
      FOREIGN KEY (folder_id) REFERENCES flow_folders(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================
-- 3. flow_versions — snapshots publicados INMUTABLES
--    El motor v3 lee EXCLUSIVAMENTE de aquí. Un run se fija a una versión.
-- ============================================================
CREATE TABLE IF NOT EXISTS flow_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  -- Grafo compilado y validado: { nodes: [...], edges: [{id, source_node_id,
  -- source_port, target_node_id}], entry_node_id }. Sin posiciones necesarias
  -- para ejecutar (se pueden conservar para vista de solo lectura).
  graph JSONB NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  UNIQUE (flow_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_flow_versions_flow ON flow_versions(flow_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_flow_versions_account ON flow_versions(account_id);

ALTER TABLE flow_versions ENABLE ROW LEVEL SECURITY;
-- Inmutable: SELECT para miembros, INSERT para agentes (publicar). Sin
-- UPDATE/DELETE por política (una versión no se edita; el borrado en cascada
-- del flujo la limpia).
DROP POLICY IF EXISTS flow_versions_select ON flow_versions;
DROP POLICY IF EXISTS flow_versions_insert ON flow_versions;
CREATE POLICY flow_versions_select ON flow_versions FOR SELECT USING (is_account_member(account_id));
CREATE POLICY flow_versions_insert ON flow_versions FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

-- Enlazar flows.published_version_id → flow_versions.id (FK diferida hasta
-- que la tabla existe; ON DELETE SET NULL para no bloquear el borrado de versión).
ALTER TABLE flows
  ADD COLUMN IF NOT EXISTS published_version_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'flows_published_version_id_fkey' AND table_name = 'flows'
  ) THEN
    ALTER TABLE flows
      ADD CONSTRAINT flows_published_version_id_fkey
      FOREIGN KEY (published_version_id) REFERENCES flow_versions(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================
-- 4. flow_runs — columnas v3 (aditivas) + ampliación de status
-- ============================================================
ALTER TABLE flow_runs
  -- Versión fijada del run (NULL = run del motor viejo).
  ADD COLUMN IF NOT EXISTS flow_version_id UUID REFERENCES flow_versions(id) ON DELETE SET NULL,
  -- Nodo actual por id de nodo v3 (UUID en el grafo). v1 sigue usando current_node_key.
  ADD COLUMN IF NOT EXISTS current_node_id TEXT,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

-- Ampliar status (retrocompatible; el motor viejo no escribe los nuevos).
ALTER TABLE flow_runs DROP CONSTRAINT IF EXISTS flow_runs_status_check;
ALTER TABLE flow_runs
  ADD CONSTRAINT flow_runs_status_check
  CHECK (status IN (
    'active', 'completed', 'handed_off', 'timed_out', 'paused_by_agent', 'failed', -- v1
    'paused', 'canceled', 'dead_letter'                                            -- v3
  ));

CREATE INDEX IF NOT EXISTS idx_flow_runs_version ON flow_runs(flow_version_id);

-- ============================================================
-- 5. flow_run_events — ampliación de event_type (aditiva)
--    Incluye TAMBIÉN los valores de 034_commerce_events.sql
--    (follow_up_sent, follow_up_failed, sale_detected) — ver nota de
--    numeración al inicio del archivo. Si esas migraciones NO se aplican,
--    esos tres valores son simplemente inertes en el CHECK (no rompen nada).
-- ============================================================
ALTER TABLE flow_run_events DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check;
ALTER TABLE flow_run_events
  ADD CONSTRAINT flow_run_events_event_type_check
  CHECK (event_type IN (
    'started', 'node_entered', 'message_sent', 'reply_received', 'fallback_fired',
    'handoff', 'timeout', 'error', 'completed',                       -- v1
    'payment_checked', 'ai_generated', 'http_called', 'job_scheduled',
    'remarketing_stage', 'canceled', 'retried', 'dead_letter',        -- v3 (este archivo)
    'follow_up_sent', 'follow_up_failed', 'sale_detected'             -- de 034_commerce_events.sql
  ));

-- ============================================================
-- 6. flow_jobs — scheduler persistente (Espera / Remarketing / timeout de Pago)
--    Solo service-role escribe (patrón de automation_pending_executions).
-- ============================================================
CREATE TABLE IF NOT EXISTS flow_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  flow_run_id UUID NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN (
    'resume_wait', 'remarketing_stage', 'payment_timeout'
  )),
  node_id TEXT NOT NULL,
  stage_index INTEGER,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed', 'canceled')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- El cron busca jobs vencidos y pendientes; índice parcial lo mantiene barato.
CREATE INDEX IF NOT EXISTS idx_flow_jobs_due
  ON flow_jobs(scheduled_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_flow_jobs_run ON flow_jobs(flow_run_id);

ALTER TABLE flow_jobs ENABLE ROW LEVEL SECURITY;
-- SELECT para miembros (la UI muestra "esperando…"); escrituras solo service-role.
DROP POLICY IF EXISTS flow_jobs_select ON flow_jobs;
CREATE POLICY flow_jobs_select ON flow_jobs FOR SELECT USING (is_account_member(account_id));

-- ============================================================
-- 7. flow_media_library — biblioteca multimedia por flujo (modo manual|ai)
-- ============================================================
CREATE TABLE IF NOT EXISTS flow_media_library (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  original_name TEXT,
  mime_type TEXT,
  -- 'manual' = se envía cuando un nodo lo referencia; 'ai' = el Agente IA
  -- decide cuándo enviarlo según `description`.
  mode TEXT NOT NULL DEFAULT 'manual' CHECK (mode IN ('manual', 'ai')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flow_media_library_flow ON flow_media_library(flow_id);

ALTER TABLE flow_media_library ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_media_library_select ON flow_media_library;
DROP POLICY IF EXISTS flow_media_library_modify ON flow_media_library;
CREATE POLICY flow_media_library_select ON flow_media_library FOR SELECT USING (is_account_member(account_id));
CREATE POLICY flow_media_library_modify ON flow_media_library FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- ============================================================
-- 8. flow_triggers — superficie unificada de Palabras Clave (se llena en F5)
-- ============================================================
CREATE TABLE IF NOT EXISTS flow_triggers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN (
    'keyword', 'ai_intent', 'catch_all', 'first_inbound', 'manual'
  )),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  activation_count INTEGER NOT NULL DEFAULT 0,
  last_activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flow_triggers_account_active
  ON flow_triggers(account_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_flow_triggers_flow ON flow_triggers(flow_id);

ALTER TABLE flow_triggers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_triggers_select ON flow_triggers;
DROP POLICY IF EXISTS flow_triggers_modify ON flow_triggers;
CREATE POLICY flow_triggers_select ON flow_triggers FOR SELECT USING (is_account_member(account_id));
CREATE POLICY flow_triggers_modify ON flow_triggers FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- ============================================================
-- 9. Realtime — flow_jobs para que el Inbox muestre "esperando…" en vivo
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'flow_jobs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE flow_jobs;
  END IF;
END $$;
