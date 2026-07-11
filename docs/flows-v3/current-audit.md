# Flujos v3 — Auditoría del sistema actual

> Material de referencia verificado leyendo el código real de wacrm (no genérico). Es la base sobre la que
> se construye Flujos v3. Todo lo aquí descrito es el estado **antes** de v3 y debe seguir funcionando
> durante la coexistencia. Fecha de auditoría: 2026-07.

## 1. Stack y convenciones

- **Next.js 16** (App Router, Turbopack). Node ≥ 20. Ver `AGENTS.md`: esta versión de Next tiene breaking
  changes frente al conocimiento de entrenamiento — leer las guías en `node_modules/next/dist/docs/` antes
  de asumir APIs.
- **Supabase**: PostgreSQL + Auth + Storage + Realtime. `@supabase/ssr` + `@supabase/supabase-js`.
- **React 19**, `@xyflow/react` (React Flow) para el canvas, `@dagrejs/dagre` para auto-layout,
  `@base-ui/react` (headless UI), Tailwind v4, `lucide-react`, `sonner` (toasts), `recharts`, `date-fns`,
  `@dnd-kit/*`. Tests: **vitest** co-localizados (`*.test.ts`).
- **Multi-tenancy**: casi toda tabla de negocio tiene `account_id UUID NOT NULL REFERENCES accounts(id)`.
  Las políticas RLS usan `is_account_member(account_id, min_role)` (`SECURITY DEFINER`, en
  `017_account_sharing.sql`). Jerarquía de roles: `owner > admin > agent > viewer`.
- **Dos clientes Supabase server-side**:
  - `src/lib/supabase/server.ts` → `createClient()` (async, cookies, respeta RLS). Para verificar identidad/ownership.
  - `src/lib/flows/admin-client.ts` (patrón repetido en varios módulos) → `service_role` singleton lazy,
    **bypassa RLS**. Para escrituras del motor y operaciones ya validadas.
  - `src/lib/supabase/client.ts` → cliente browser singleton.
- **Rutas API**: patrón `requireUser()`/`requireOwnership()` al inicio → `{ok, ...}` | `{ok:false, status, body}`;
  lectura de ownership con cliente RLS, escritura con cliente admin. Respuestas `NextResponse.json(..., {status})`.
- **Migraciones**: `supabase/migrations/NNN_desc.sql`, idempotentes (`IF NOT EXISTS`, `DROP POLICY`+`CREATE`).
  Última tracked en git: `031_whatsapp_provider.sql`. **Existen además 3 migraciones sin comitear de otro
  trabajo previo** (`032_media_assets.sql`, `033_flow_follow_up_jobs.sql`, `034_commerce_events.sql` —
  ver `untracked-api-audit.md`). Siguiente número libre real: **`035`**.
- **UI 100% en español** (traducida en una sesión previa). Mantener.

## 2. Módulo Flujos actual

### 2.1 Páginas y rutas
- `src/app/(dashboard)/flows/page.tsx` — lista + modal crear/plantilla.
- `src/app/(dashboard)/flows/[id]/page.tsx` — shell del editor (carga `{flow, nodes}`, monta `FlowEditorShell`).
- `src/app/(dashboard)/flows/[id]/runs/page.tsx` — historial de ejecuciones del flujo.
- API (6): `GET|POST /api/flows`, `GET|PUT|DELETE /api/flows/[id]`, `POST /api/flows/[id]/activate`,
  `GET /api/flows/[id]/runs`, `GET /api/flows/templates`, `GET /api/flows/cron`.

### 2.2 Componentes del editor (`src/components/flows/`)
- `flow-editor-shell.tsx` — toggle Canvas⇄Lista (localStorage, forzado a Lista en móvil); monta el provider.
- `flow-editor-state.tsx` — **única fuente de estado** (`FlowEditorProvider` + `useFlowEditor()`); NO hay
  store externo (zustand/redux). Contiene `BuilderState`, mutaciones de nodos, `save/setStatus/deleteFlow`,
  validación en vivo, y el mecanismo "flash" cross-view.
- `flow-builder.tsx` (vista lista), `flow-canvas.tsx` (React Flow), `shared.tsx` (`NODE_META`, colores oklch),
  `validation-panel.tsx`, `header.tsx`, `forms/node-config-form.tsx` (dispatcher por tipo), `forms/fields.tsx`.
- **Ausente hoy** (el diseño v3 lo exige): undo/redo, copy/paste, multiselect real, menú contextual, autosave,
  librería lateral de nodos, simulador, versionado, historial.

### 2.3 Motor y librería (`src/lib/flows/`)
- `engine.ts` (1117 líneas) — entry point **único** `dispatchInboundToFlows(input)`. Categorías de nodo:
  auto-avance (`start`, `send_message`, `send_media`, `condition`, `set_tag`), suspende-esperando
  (`send_buttons`, `send_list`, `collect_input`), terminal (`handoff`, `end`). Idempotencia por
  `meta_message_id`; UPDATE optimista de `current_node_key`; índice único parcial para runs concurrentes.
- `validate.ts` (793) — `validateFlowForActivation` → `ValidationIssue[]` (mensajes en español).
- `edges.ts` (420, puro) — `deriveCanvasEdges`, `outgoingSlots`, `applyEdgeConnection`, `unlinkNodeReferences`.
- `fallback.ts` — `resolveFallbackPolicy` + `decideFallback`.
- `templates.ts` (304) — 3 plantillas en código (no en DB).
- `meta-send.ts` (434) — `engineSendText/InteractiveButtons/InteractiveList/Media` (resuelve
  `whatsapp_config` por `account_id`, desencripta token, reintenta variantes de teléfono, persiste `message_id`).
- `admin-client.ts`, `types.ts`.
- **Modelo de edges ACTUAL**: dentro del `config` JSONB de cada nodo (cada botón/fila lleva su `next_node_key`).

### 2.4 Tablas (010, 012, 016, 017)
- `flows`(account_id, user_id, name, description, status[draft|active|archived], trigger_type[keyword|
  first_inbound_message|manual], trigger_config JSONB, entry_node_id TEXT→node_key, fallback_policy JSONB,
  execution_count, last_executed_at, timestamps).
- `flow_nodes`(flow_id, node_key TEXT UNIQUE(flow_id,node_key), node_type CHECK[start,send_buttons,send_list,
  send_message,send_media,collect_input,condition,set_tag,handoff,**http_fetch (reservado, sin implementar)**,
  end], config JSONB, position_x/y, created_at). `node_key` = string estable, NO UUID.
- `flow_runs`(flow_id, account_id, user_id, contact_id, conversation_id, status[active|completed|handed_off|
  timed_out|paused_by_agent|failed], current_node_key, last_prompt_message_id, vars JSONB, reprompt_count,
  timestamps). Índice único parcial `idx_one_active_run_per_contact ON (account_id, contact_id) WHERE status='active'`.
- `flow_run_events`(flow_run_id, event_type[started,node_entered,message_sent,reply_received,fallback_fired,
  handoff,timeout,error,completed], node_key, payload JSONB, created_at) — append-only.
- Bucket Storage `flow-media` (público, 16 MB, path `flow-media/{auth.uid()}/...`).
- RLS: las 4 tablas usan `is_account_member(account_id[, 'agent'])`.

### 2.5 Consumidores del motor (contrato a preservar)
- `src/app/api/whatsapp/webhook/route.ts` (Meta) y `.../webhook/ycloud/route.ts` (YCloud) llaman
  `dispatchInboundToFlows({accountId, userId, contactId, conversationId, message, isFirstInboundMessage})`.
  `message` = `{kind:'text', text, meta_message_id}` | `{kind:'interactive_reply', reply_id, reply_title, meta_message_id}`.
  El webhook de Meta ya importa `analyzePaymentProofImage`, `transcribeAudio`, `dispatchInboundToAiReply`, `upsertCommerceDeal`.

## 3. HALLAZGO CLAVE — backend reutilizable ya existente

Varios "nodos nuevos" del diseño ya tienen motor en wacrm:

| Capacidad del diseño | Ya existe en wacrm |
|---|---|
| Validación de Pago (AI Vision) | `src/lib/ai/payment-proof.ts` → `analyzePaymentProofImage` — **solo OpenAI** (`if provider !== 'openai' return null`) |
| Agente IA | `src/lib/ai/generate.ts` (`generateReply`) + `providers/{openai,anthropic,shared}.ts` + `config.ts` (BYOK cifrado) + `auto-reply.ts` + `context.ts` |
| Consulta RAG | `src/lib/ai/{knowledge,query,embeddings,chunk}.ts` + migración 030 (`ai_knowledge`, pgvector) |
| Transcripción audio | `src/lib/ai/audio-transcription.ts` |
| Entrega de producto / Deal | `src/lib/commerce/sales.ts` (`upsertCommerceDeal`) |
| Etiqueta / Condición / Handoff | ya son nodos del motor actual (`set_tag`, `condition`, `handoff`) |
| Scheduler persistente | patrón `automation_pending_executions` (migración 006) + cron `AUTOMATION_CRON_SECRET` (`timingSafeEqual`) |

- **Proveedores IA**: solo `openai` y `anthropic`. El diseño usa **Groq/Llama** por defecto → Groq es
  API-compatible con OpenAI, así que es un archivo `providers/groq.ts` nuevo (bajo esfuerzo).

## 4. Módulos que NO se deben romper (dependencias transversales)
- **Inbox** (`src/components/inbox/*`, conversaciones/mensajes) — el motor escribe mensajes que aparecen aquí.
- **Webhooks** (Meta + YCloud) — comparten el entry point del motor.
- **Contactos / Tags** — nodos set_tag / condición / actualizar contacto los tocan.
- **Automatizaciones** (`src/lib/automations/*`, tablas `automations`/`automation_steps`/`automation_logs`/
  `automation_pending_executions`, `src/components/automations/automation-builder.tsx` 1614 líneas) y
  **Palabras Clave** — Flujos v3 los ABSORBERÁ en fase tardía (F5); hasta entonces siguen intactos.
- **Campañas / Broadcasts**, **Bots/whatsapp_config** (el "bot" del diseño = la conexión de la cuenta),
  **Storage**, **IA** (auto-reply de Inbox usa el mismo `lib/ai`).

## 5. Variables de entorno relevantes
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`
(AES-256-GCM, cifra tokens/keys IA), `META_APP_SECRET`, `AUTOMATION_CRON_SECRET` (reutilizado por el cron de v3),
`NEXT_PUBLIC_SITE_URL`. Sin variable global de IA (cada cuenta trae su API key, cifrada).
