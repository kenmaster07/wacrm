# ESPECIFICACIÓN TÉCNICA: NUEVO MÓDULO FLUJOS WACRM (v2)

> **Estado de este documento (v2):** la Sección 1 (auditoría) es un reflejo EXACTO y verificado del código real de wacrm (leído directamente de los archivos fuente y las migraciones SQL). Las Secciones 2–9 ahora están basadas en la **investigación real de SendyPRO Flujos** (`docs/research/flows/investigacion-grover.md`, generada por Claude Extension inspeccionando la cuenta real de SendyPRO vía DevTools/Network — endpoint `GET /flowbuilder/flow/{id}`, 6 tipos de nodo confirmados por API). Cada elemento de diseño está etiquetado como **[SendyPRO — observado]** (viene directo de la investigación), **[SendyPRO — inferido]** (visto en UI pero no confirmado en el JSON real) o **[wacrm — original]** (propuesta mía, no viene de SendyPRO, marcada explícitamente para que decidas si la quieres). La investigación original se cortó antes de completar su propia propuesta de schema SQL (sección 9 de ese documento quedó vacía) — el diseño de tablas de este documento es propio, informado por el JSON real que sí describieron.

---

## 1. AUDITORÍA ACTUAL DE WACRM

### 1.1 Qué es wacrm

CRM autoalojable para WhatsApp. Next.js 16 (App Router, Turbopack) + Supabase (Postgres + Auth + Storage + Realtime). Multi-tenant: cada usuario pertenece a una `account` (empresa), y prácticamente todas las tablas de datos están scoped por `account_id` con Row Level Security (RLS).

`package.json` (raíz `wacrm/`):
```
"next": "16.2.6"
"react": "19.2.4" / "react-dom": "19.2.4"
"@supabase/ssr": "^0.12.0"
"@supabase/supabase-js": "^2.107.0"
"@xyflow/react": "^12.11.0"       ← canvas visual de Flujos (React Flow)
"@dagrejs/dagre": "^3.0.0"        ← auto-layout del canvas
"@base-ui/react": "^1.6.0"        ← primitives headless (Menu, Select, Dialog, Accordion, Sheet…)
"@dnd-kit/*": drag & drop (pipelines kanban, list reordering)
"sonner": toasts
"lucide-react": iconos
"recharts": gráficos (dashboard)
"date-fns": fechas
"tailwindcss": "^4" (+ tailwind-merge, tw-animate-css)
"typescript": "^6"
"vitest": "^4" ← test runner (unit tests en *.test.ts junto al código)
```
Scripts: `dev` (`next dev`), `build`, `start`, `lint` (eslint), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `format` (prettier).

Node >= 20 requerido. **Next.js 16 en este repo tiene diferencias de API frente a versiones anteriores — cualquier código nuevo debe seguir las convenciones que ya usa el repo (ver `AGENTS.md` en la raíz), no asumir Next 13/14.**

### 1.2 Estructura de carpetas (relevante)

```
wacrm/
├── src/
│   ├── app/
│   │   ├── (auth)/                    # login, signup, forgot-password
│   │   ├── (dashboard)/                # layout autenticado + todas las páginas de la app
│   │   │   ├── flows/
│   │   │   │   ├── page.tsx            # lista de flujos + modal "crear/plantilla"
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx        # shell del editor (carga flow+nodes, monta FlowEditorShell)
│   │   │   │       └── runs/page.tsx   # historial de ejecuciones de ESE flujo
│   │   │   ├── inbox/ contacts/ pipelines/ broadcasts/ automations/ agents/ settings/ dashboard/ notifications/
│   │   ├── api/
│   │   │   ├── flows/                  # ver 1.5 (rutas exactas)
│   │   │   ├── automations/ contacts/ whatsapp/ ai/ account/ v1/ (API pública) …
│   │   └── join/[token]/               # aceptar invitación a cuenta
│   ├── components/
│   │   ├── flows/                      # TODO el módulo de Flujos actual (ver 1.4)
│   │   ├── automations/ inbox/ contacts/ pipelines/ broadcasts/ agents/ settings/ layout/
│   │   └── ui/                         # design system: Button, Card, Dialog, Select, DropdownMenu,
│   │                                   #   Accordion, Sheet, Badge, Input, Textarea, Alert… (shadcn-style)
│   ├── lib/
│   │   ├── flows/                      # TODO el motor/validación/tipos de Flujos actual (ver 1.6)
│   │   ├── automations/ whatsapp/ ai/ supabase/ storage/ webhooks/ auth/ contacts/ dashboard/ inbox/ api-keys/
│   │   └── utils.ts                    # `cn()` (clsx + tailwind-merge)
│   ├── hooks/                          # use-auth, use-can (permisos por rol), etc.
│   └── types/                          # tipos globales compartidos
├── supabase/
│   └── migrations/                     # 001…031, SQL puro, idempotente (`IF NOT EXISTS` / DROP+CREATE)
├── docs/                               # public-api.md, (este archivo)
├── .env.local.example                  # plantilla de variables de entorno documentadas
└── AGENTS.md                           # advertencia: Next.js de este repo tiene breaking changes vs training data
```

### 1.3 Convenciones de código (verificadas en el repo, no genéricas)

- **TypeScript estricto**, sin `any` salvo casos aislados y comentados (p. ej. clientes admin de Supabase tipados como `SupabaseClient` con un `any` documentado por limitación de tipos).
- **Comentarios de bloque explicando el "por qué"**, no el "qué" — cada archivo de `lib/flows` y `components/flows` tiene un header JSDoc explicando decisiones de diseño (ver ejemplos completos en 1.4/1.6). El código nuevo debe mantener ese estilo.
- **Server-side Supabase con dos clientes**:
  - `src/lib/supabase/server.ts` → `createClient()` async, usa cookies de la request, respeta RLS (rol `authenticated`). Se usa para verificar identidad/ownership.
  - `src/lib/flows/admin-client.ts` (mismo patrón en `lib/automations/admin-client.ts`) → cliente `service_role` singleton lazy, **bypassa RLS**. Se usa para escrituras del motor/engine y para operaciones donde el ownership ya se validó con el cliente RLS.
  - `src/lib/supabase/client.ts` → cliente browser singleton (`createBrowserClient`), usado en componentes `"use client"`.
- **Patrón estándar de una API route** (visto en las 6 rutas de `/api/flows/*`): función `requireUser()` / `requireOwnership()` al inicio que devuelve `{ok:true, userId, supabase}` o `{ok:false, status, body}`; luego el handler usa el cliente RLS para la lectura de ownership y el cliente admin para la escritura real. Respuestas siempre `NextResponse.json(...)` con `status` explícito.
- **Multi-tenancy**: casi toda tabla de negocio tiene `account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE`. La función Postgres `is_account_member(target_account_id, min_role)` (`SECURITY DEFINER`, definida en `017_account_sharing.sql`) es la que usan TODAS las políticas RLS para chequear pertenencia + rol mínimo (jerarquía `owner > admin > agent > viewer`).
- **Migraciones**: un archivo por número correlativo en `supabase/migrations/NNN_descripcion.sql`, siempre idempotente (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `DROP POLICY IF EXISTS` + `CREATE POLICY`). El siguiente número disponible es **`032`**.
- **JSONB para configuración flexible por fila** (node config, trigger config, fallback policy) en vez de columnas rígidas — el shape se valida en TypeScript (discriminated unions en `types.ts`) y en `validate.ts` en tiempo de guardado/activación, no con CHECK constraints de Postgres (excepto el `node_type` enum en sí).
- **Edges dentro del config, no en tabla aparte** — decisión explícita documentada en `010_flows.sql`: cada nodo lleva su propio `next_node_key` (o array de ellos) dentro de `config` JSONB en vez de una tabla `flow_edges`. Razón: el runner solo necesita "dado nodo X, ¿a dónde va la respuesta Y?" — un lookup de una fila, no un join.
- **Tests unitarios junto al código** (`*.test.ts` co-localizado, no en carpeta `__tests__` separada), usando `vitest`. Los módulos puros de `lib/flows` (`validate.ts`, `edges.ts`, `layout.ts`, `engine.ts`, `fallback.ts`) exportan funciones puras específicamente para ser testeadas sin mocks de Supabase/Meta.
- **Componentes UI**: sistema de diseño propio en `src/components/ui/*` sobre `@base-ui/react` (headless), estilado con Tailwind v4 + variables CSS oklch (tema claro/oscuro vía `data-mode` en `<html>`, 5 acentos de color vía `data-theme`). Todo en español (la UI completa de wacrm fue traducida a español en una sesión previa — mantener esa convención en cualquier UI nueva).

### 1.4 Módulo de Flujos actual — componentes React

Ubicación: `src/components/flows/`

| Archivo | Responsabilidad |
|---|---|
| `flow-editor-shell.tsx` | Shell que decide vista Canvas ⇄ Lista (toggle persistido en `localStorage`, forzado a Lista en móvil). Monta `<FlowEditorProvider>` una sola vez y renderiza header + panel de validación una sola vez para ambas vistas. |
| `flow-editor-state.tsx` | **Fuente única de verdad** del estado del editor. Exporta `<FlowEditorProvider>` + hook `useFlowEditor()`. Contiene: estado (`BuilderState`), `dirty`/`saving`/`activating`, mutaciones de nodos (`addNode`, `updateNode`, `updateNodeConfig`, `updateNodePosition(s)`, `removeNode`), acciones (`save` → `PUT /api/flows/[id]`, `setStatus` → `POST /api/flows/[id]/activate`, `deleteFlow` → `DELETE /api/flows/[id]`), validación en vivo (`useMemo` sobre `validateFlowForActivation`), y el mecanismo cross-view "flash" (resaltar un nodo al hacer clic en un issue del validador). |
| `flow-builder.tsx` | Vista Lista: panel de disparador (`TriggerPanel`), selector de nodo de entrada (`EntryPicker`), tarjetas de nodo colapsables (`NodeCard`) con menú "Añadir nodo" agrupado por categoría (`AddNodeButton`). |
| `flow-canvas.tsx` | Vista Canvas (`@xyflow/react`): tarjetas de nodo arrastrables, minimap, controles de zoom, auto-layout con `dagre` en el primer render de un flujo nuevo, side-sheet de edición al hacer clic en un nodo, drag-to-connect entre handles para wirear `next_node_key`, borrado con Backspace/Delete que también limpia referencias entrantes. |
| `shared.tsx` | Metadatos compartidos entre ambas vistas: `NODE_META` (label, icono lucide, color, blurb, categoría por `node_type`), `NODE_CATEGORIES` (`messaging` / `logic` / `flow`), `nodeColors()` (sistema de color oklch por tipo), `getNodeMeta()`, `NodeIconChip`, `slugify()`, `summarizeNode()` (preview de una línea por tarjeta). |
| `validation-panel.tsx` | Barra inferior fija que lista errores/warnings de `validateFlowForActivation`; issues con `node_key` son clicables (dispara el "flash"). |
| `header.tsx` | Toolbar del editor: nombre/descripción inline-editables, chip de estado (Borrador/Activo/Archivado), botones Ejecuciones / Eliminar / Activar-Pausar / Guardar. |
| `forms/node-config-form.tsx` | Dispatcher por `node_type` → formulario específico (uno por tipo: start, send_message, send_buttons, send_list, send_media, collect_input, condition, set_tag, handoff, end). Incluye el picker de subida de archivo para `send_media` (usa `uploadAccountMedia` → bucket `flow-media`). |
| `forms/fields.tsx` | Campos reutilizados por todos los formularios: `TextRow`, `NextNodeRow`, `NodeKeySelect` (selector de nodo destino con icono). |

**Bug reciente ya corregido** (contexto para quien continúe el trabajo): el menú "Añadir nodo" en `flow-builder.tsx` y `flow-canvas.tsx` usaba un `<div>` para agrupar categorías en vez de `<DropdownMenuGroup>`, lo cual rompía Base UI (`MenuGroupContext is missing`) y colgaba toda la página al abrir el menú. Cualquier nuevo menú agrupado en el módulo debe envolver sus `DropdownMenuLabel` + items dentro de `<DropdownMenuGroup>`.

### 1.5 Rutas API actuales de Flujos (exactas)

Todas bajo `src/app/api/flows/`, runtime Node.js (no edge), autenticación por cookie de sesión Supabase salvo el cron.

| Método | Path | Función |
|---|---|---|
| `GET` | `/api/flows` | Lista los flujos del caller (`requireUser`, cliente RLS, `.order('created_at', desc)`). |
| `POST` | `/api/flows` | Crea un flujo. Dos modos: (a) `{template_slug}` → clona una plantilla estática (`getFlowTemplate`) insertando `flows` + `flow_nodes` vía cliente admin, con rollback del flow si falla la inserción de nodos; (b) `{name, trigger_type?, trigger_config?}` → flujo vacío en `draft`. Resuelve `account_id` desde `profiles.account_id` del caller (403 si el perfil no tiene cuenta vinculada). |
| `GET` | `/api/flows/[id]` | `requireOwnership` (RLS) → devuelve `{flow, nodes}` en paralelo (`Promise.all`). |
| `PUT` | `/api/flows/[id]` | Actualiza cabecera del flujo (name/description/trigger/entry/fallback, solo los campos presentes en el body) + reemplaza el grafo completo de nodos (delete-then-insert, no transaccional — el runner tolera lecturas a medio editar). Devuelve el estado recién releído. |
| `DELETE` | `/api/flows/[id]` | Hard delete; CASCADE limpia `flow_nodes`/`flow_runs`/`flow_run_events`. |
| `POST` | `/api/flows/[id]/activate` | Body `{status}`. Si `status==='active'`, corre `validateFlowForActivation` con cliente admin y **rechaza con 422 + `{issues}`** si hay algún error de severidad `error`. `draft`/`archived` son incondicionales. |
| `GET` | `/api/flows/[id]/runs` | Últimas 50 ejecuciones (`flow_runs`) + su timeline de eventos (`flow_run_events`), con el contacto embebido. Usado por la página de historial. |
| `GET` | `/api/flows/templates` | Galería estática (slug, name, description, icon, trigger_type, node_count) sin el payload completo de nodos. |
| `GET` | `/api/flows/cron` | Barrido de `flow_runs` activos vencidos (`fallback_policy.on_timeout_hours`) → `status='timed_out'`. Auth por header `x-cron-secret` comparado con `AUTOMATION_CRON_SECRET` vía `timingSafeEqual` (constant-time). Pensado para un pinger externo (Vercel Cron / GitHub Actions), no expuesto a usuarios. |

**Gap identificado (no existe hoy, y sí existe en Automatizaciones — `/api/automations/[id]/duplicate`):** no hay endpoint para duplicar un flujo propio (solo clonar una plantilla estática). Ver Sección 5.

### 1.6 Motor de ejecución (`src/lib/flows/`) — exacto

| Archivo | Contenido |
|---|---|
| `types.ts` | Union discriminada `FlowNodeConfig` por `node_type`: `StartNodeConfig`, `SendMessageNodeConfig`, `SendButtonsNodeConfig`, `SendListNodeConfig`, `SendMediaNodeConfig`, `CollectInputNodeConfig`, `ConditionNodeConfig` (`subject: var|tag|contact_field`, `operator: equals|contains|present|absent`), `SetTagNodeConfig`, `HandoffNodeConfig`, `EndNodeConfig`. Filas DB (`FlowRow`, `FlowNodeRow`, `FlowRunRow`). Política de fallback (`FlowFallbackPolicy`). Tipos de entrada/salida del motor (`DispatchInboundInput/Result`). Helper `assertNever` para exhaustividad de switch. |
| `engine.ts` (1117 líneas) | **Único entry point**: `dispatchInboundToFlows(input)`, llamado por el webhook de WhatsApp (Meta y YCloud) en cada mensaje entrante. Decide: ¿hay un run activo para este contacto? → avanzarlo; si no, ¿algún flujo activo matchea el trigger? → iniciar uno. Idempotencia por `meta_message_id` (evita reprocesar reintentos de Meta). Concurrencia: UPDATE optimista con precondición sobre `current_node_key` + índice único parcial `idx_one_active_run_per_contact` (catchea inserts concurrentes por `23505`). Ejecutores por nodo: auto-avanzan (`start`, `send_message`, `send_media`, `condition`, `set_tag`) vs. suspenden esperando input (`send_buttons`, `send_list`, `collect_input`) vs. terminan (`handoff`, `end`). Interpolación simple `{{vars.x}}` en textos. |
| `validate.ts` (793 líneas) | `validateFlowForActivation(flow, nodes)` → `ValidationIssue[]` (`severity: error|warning`, `scope: flow|trigger|node`). Reglas: trigger sano, nodo de entrada existe, cada `next_node_key` resuelve, `node_key` únicos, límites de la API de Meta (≤3 botones, título ≤20 chars, ≤10 filas de lista total, título de fila ≤24, descripción ≤72, body ≤1024 — constantes en `INTERACTIVE_LIMITS` de `src/lib/whatsapp/meta-api.ts`), alcanzabilidad BFS desde el nodo de entrada (`reachableFromEntry`, exportada). |
| `edges.ts` (420 líneas) | Puro, sin React ni Supabase — testeable en aislamiento. `deriveCanvasEdges(nodes)` → lista de `{id, source, target, sourceHandle, label}` para pintar el canvas. `outgoingSlots(node)` → slots de salida por tipo (usado para renderizar un Handle por slot). `applyEdgeConnection(node, sourceHandle, targetKey)` → patch de config al conectar un edge en el canvas. `unlinkNodeReferences(nodes, deletedKey)` → limpia referencias colgantes al borrar un nodo. |
| `fallback.ts` | `resolveFallbackPolicy(raw)` (merge con defaults tolerante a JSONB parcial/legado) + `decideFallback({policy, reprompt_count})` → `reprompt | handoff | end | ignore`. |
| `templates.ts` (304 líneas) | 3 plantillas estáticas en memoria (`welcome_menu`, `faq_bot`, `lead_capture`) — no hay tabla de plantillas en DB; se edita en código fuente. |
| `admin-client.ts` | Cliente `service_role` singleton lazy (17 líneas, mismo patrón que `lib/automations/admin-client.ts`). |
| `meta-send.ts` (434 líneas) | Envío desde el motor hacia WhatsApp: `engineSendText`, `engineSendInteractiveButtons`, `engineSendInteractiveList`, `engineSendMedia`. Cada uno: resuelve `contacts.phone` + `whatsapp_config` por `account_id`, desencripta el token (`decrypt()` de `lib/whatsapp/encryption.ts`), reintenta variantes de número de teléfono ante error "recipient not allowed", persiste el `whatsapp_message_id` devuelto. Delega el payload real a `src/lib/whatsapp/meta-api.ts`. |

### 1.7 Tablas PostgreSQL de Flujos (schema exacto vigente)

Definidas en `010_flows.sql` (base), extendidas por `012` (RPC de contador), `016` (`send_media` + bucket), `017_account_sharing.sql` (tenancy por `account_id`, políticas RLS reescritas):

```sql
-- flows
id                  UUID PK DEFAULT uuid_generate_v4()
account_id          UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE   -- añadido en 017
user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE  -- autor
name                TEXT NOT NULL
description         TEXT
status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived'))
trigger_type        TEXT NOT NULL CHECK (trigger_type IN ('keyword','first_inbound_message','manual'))
trigger_config      JSONB NOT NULL DEFAULT '{}'
entry_node_id       TEXT                          -- referencia a flow_nodes.node_key (string, no UUID)
fallback_policy     JSONB NOT NULL DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_timeout_hours":24,"on_exhaust":"handoff"}'
execution_count     INTEGER NOT NULL DEFAULT 0
last_executed_at    TIMESTAMPTZ
created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()  -- trigger set_updated_at

-- flow_nodes
id            UUID PK
flow_id       UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE
node_key      TEXT NOT NULL             -- string estable, no UUID; UNIQUE(flow_id, node_key)
node_type     TEXT NOT NULL CHECK (IN start, send_buttons, send_list, send_message,
                                       send_media, collect_input, condition, set_tag,
                                       handoff, http_fetch, end)  -- 'http_fetch' está en el CHECK
                                                                   -- desde 016 pero SIN implementación
                                                                   -- en engine/validate/types (reservado)
config        JSONB NOT NULL DEFAULT '{}'
position_x    INTEGER NOT NULL DEFAULT 0
position_y    INTEGER NOT NULL DEFAULT 0
created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()

-- flow_runs
id                      UUID PK
flow_id                 UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE
account_id              UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE  -- añadido en 017
user_id                 UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
contact_id              UUID REFERENCES contacts(id) ON DELETE SET NULL
conversation_id         UUID REFERENCES conversations(id) ON DELETE SET NULL
status                  TEXT NOT NULL DEFAULT 'active' CHECK (IN active, completed,
                                 handed_off, timed_out, paused_by_agent, failed)
current_node_key        TEXT
last_prompt_message_id  UUID REFERENCES messages(id) ON DELETE SET NULL
vars                    JSONB NOT NULL DEFAULT '{}'
reprompt_count          INTEGER NOT NULL DEFAULT 0
started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
last_advanced_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
ended_at                TIMESTAMPTZ
end_reason              TEXT
-- UNIQUE INDEX parcial: idx_one_active_run_per_contact ON (account_id, contact_id) WHERE status='active'

-- flow_run_events (append-only)
id             UUID PK
flow_run_id    UUID NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE
event_type     TEXT NOT NULL CHECK (IN started, node_entered, message_sent, reply_received,
                                        fallback_fired, handoff, timeout, error, completed)
node_key       TEXT
payload        JSONB NOT NULL DEFAULT '{}'
created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
```

RLS: `flows`/`flow_runs`/`flow_nodes`/`flow_run_events` usan `is_account_member(account_id[, 'agent'])` (ver 1.3). El runner escribe siempre con el cliente `service_role` (bypass RLS) porque corre fuera del contexto de un usuario autenticado (webhook).

`flow-media` (Supabase Storage bucket, público, 16 MB máx, creado en `016_flow_media.sql`): path `flow-media/{auth.uid()}/<timestamp>-<basename>.<ext>`, RLS de storage.objects por primer segmento de path = `auth.uid()`.

### 1.8 Tablas relacionadas (para FKs / joins del nuevo módulo)

```sql
accounts(id, name, owner_user_id, created_at, updated_at)
profiles(id, user_id, account_id, account_role ENUM(owner,admin,agent,viewer), full_name, email, avatar_url, ...)
contacts(id, account_id, user_id, phone, name, email, company, avatar_url, ...)
conversations(id, account_id, user_id, contact_id, status(open|pending|closed), assigned_agent_id, last_message_text, last_message_at, unread_count, ...)
messages(id, conversation_id, sender_type(customer|agent|bot), content_type(text|image|document|audio|video|location|template|interactive), content_text, media_url, message_id, interactive_reply_id, status, created_at)
tags(id, account_id, user_id, name, color)
contact_tags(id, contact_id, tag_id)  -- M2M
whatsapp_config(id, account_id, user_id, provider('meta'|'ycloud'), phone_number_id, waba_id, access_token(encrypted), verify_token, ycloud_from, webhook_secret(encrypted), status, registered_at, ...)
```

### 1.9 Variables de entorno relevantes (`.env.local.example`)

```
NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY   # requeridas
SUPABASE_SERVICE_ROLE_KEY                                   # requerida — bypass RLS server-side
ENCRYPTION_KEY                                               # AES-256-GCM, 64 hex chars — cifra tokens/secrets
META_APP_SECRET                                              # verifica firma HMAC del webhook Meta
AUTOMATION_CRON_SECRET                                       # header x-cron-secret en /api/automations/cron y /api/flows/cron
NEXT_PUBLIC_SITE_URL                                         # opcional, URL canónica
```
No hay variable de entorno global para IA — cada cuenta pega su propia API key (OpenAI/Anthropic) en Ajustes, cifrada con `ENCRYPTION_KEY` (ver `src/lib/ai/`). **El nuevo nodo `ai_generate` (Sección 3) debe reusar esa infraestructura BYOK existente, no inventar una nueva.**

---

## 2. CAMBIOS NECESARIOS

1. **No crear tablas paralelas "v2"** — el schema actual (`flows`/`flow_nodes`/`flow_runs`/`flow_run_events`) ya es sólido, multi-tenant, y con RLS correcta. La estrategia recomendada es **extender in-place** vía migración aditiva `032_flows_v2_advanced_nodes.sql`: ampliar el CHECK de `flow_nodes.node_type`, agregar tablas nuevas solo para lo que genuinamente no existe (programación de reanudación, ver 3.2).
2. **Mantener la migración `flow_run_events` como bitácora**, no reemplazarla — es la base de la nueva vista de analítica por nodo (Sección 3.3).
3. **`http_fetch` ya está reservado en el CHECK constraint desde 2016** pero nunca se implementó — el nuevo nodo HTTP (Sección 3.1) debe llamarse **`http_request`** (no reusar `http_fetch`, que puede tener supuestos distintos en el nombre) y quitar `http_fetch` del CHECK si se confirma que no se usa en ningún dato existente (verificar con `SELECT DISTINCT node_type FROM flow_nodes` antes de quitarlo; si hay filas, dejarlo y simplemente no exponerlo en el builder nuevo).
4. **`isAutoAdvancing` / `isSuspending` / `isTerminal`** en `engine.ts` necesitan una cuarta categoría: nodos que **programan una reanudación futura** (`wait`) — no auto-avanzan síncronamente, no esperan input del cliente, no terminan el run.
5. **El motor sigue siendo síncrono dentro del request del webhook** para todos los nodos actuales — el nuevo nodo `wait` es el primer caso que requiere salir de ese modelo (persistir y reanudar por cron), igual que ya hace Automatizaciones con `automation_pending_executions` (mismo patrón, replicado).
6. **El editor visual (canvas + lista) no necesita rediseño de arquitectura** — el patrón "dispatcher por `node_type`" en `NodeConfigForm`, `NODE_META`, `outgoingSlots`, `applyEdgeConnection`, `patchedConfigWithoutKey` ya está diseñado para que agregar un tipo de nodo sea: (a) un caso más en cada switch, (b) una entrada más en `NODE_META`/`NODE_HUE`, (c) un formulario nuevo. No hay necesidad de tocar `flow-editor-shell.tsx`, `flow-editor-state.tsx` ni el canvas/lista en sí.
7. **Falta paridad con Automatizaciones**: duplicar un flujo propio (`POST /api/flows/[id]/duplicate`, ya existe el equivalente en automations).
8. **Falta analítica por nodo** (funnel/drop-off) — hoy solo existe el historial crudo de runs (`/flows/[id]/runs`), sin agregación visual por paso.

---

## 3. TABLAS POSTGRESQL

### 3.1 Modificar: `flow_nodes.node_type` CHECK

```sql
ALTER TABLE flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start', 'send_buttons', 'send_list', 'send_message', 'send_media',
    'collect_input', 'condition', 'set_tag', 'handoff',
    'wait', 'http_request', 'ai_generate', 'random_split', 'go_to_flow',
    'end'
  ));
```

### 3.2 Nueva tabla: `flow_pending_resumes`

Mirrors exacto de `automation_pending_executions` (mismo patrón ya probado en producción para Automatizaciones), adaptado a los nombres de columna de Flujos:

```sql
CREATE TABLE IF NOT EXISTS flow_pending_resumes (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  flow_run_id       UUID NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
  account_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  node_key          TEXT NOT NULL,        -- el nodo 'wait' donde se suspendió
  resume_node_key   TEXT NOT NULL,        -- a dónde avanzar cuando venza (config.next_node_key del wait)
  status            TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'running', 'done', 'failed')),
  run_at            TIMESTAMPTZ NOT NULL, -- momento en que debe reanudarse
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_flow_pending_resumes_due
  ON flow_pending_resumes(run_at) WHERE status = 'pending';

ALTER TABLE flow_pending_resumes ENABLE ROW LEVEL SECURITY;
-- Sin políticas SELECT/INSERT/UPDATE/DELETE para 'authenticated' — acceso
-- exclusivamente server-side vía service_role, igual que
-- automation_pending_executions (ver 006_automations.sql).
```

### 3.3 Nueva vista: `flow_node_funnel` (analítica de embudo por nodo)

```sql
CREATE OR REPLACE VIEW flow_node_funnel WITH (security_invoker = true) AS
SELECT
  fn.flow_id,
  fn.node_key,
  fn.node_type,
  COUNT(*) FILTER (WHERE ev.event_type = 'node_entered')    AS entered_count,
  COUNT(*) FILTER (WHERE ev.event_type = 'fallback_fired')  AS fallback_count,
  COUNT(*) FILTER (WHERE ev.event_type = 'error')           AS error_count
FROM flow_nodes fn
LEFT JOIN (
  SELECT fre.node_key, fr.flow_id, fre.event_type
  FROM flow_run_events fre
  JOIN flow_runs fr ON fr.id = fre.flow_run_id
) ev ON ev.flow_id = fn.flow_id AND ev.node_key = fn.node_key
GROUP BY fn.flow_id, fn.node_key, fn.node_type;
```
`security_invoker = true` hace que la vista respete la RLS del caller sobre `flow_nodes`/`flow_runs`/`flow_run_events` en vez de correr con los privilegios del creador de la vista — necesario en Postgres 15+/Supabase moderno.

### 3.4 Índices adicionales recomendados

```sql
-- Soporta el cron de reanudación y el join de la vista de embudo.
CREATE INDEX IF NOT EXISTS idx_flow_run_events_flow_lookup
  ON flow_run_events(flow_run_id, node_key);
```

### 3.5 Migración de datos

No aplica migración de datos de filas existentes — es 100% aditivo (nuevos valores de enum, tabla nueva, vista nueva). Los flujos/nodos ya creados con los `node_type` actuales siguen funcionando sin cambios. **No hay necesidad de backfill.**

---

## 4. COMPONENTES REACT NUEVOS

Todos bajo `src/components/flows/` (mismo árbol existente, no una carpeta paralela `/components/FlowBuilder/` — seguir la convención real del repo).

| Componente | Ubicación | Qué hace |
|---|---|---|
| `WaitNodeFields` | `forms/node-config-form.tsx` (nuevo `case "wait":`) | Input numérico "esperar X minutos/horas/días" (selector de unidad) + `NextNodeRow` para el destino tras la espera. |
| `HttpRequestNodeFields` | `forms/node-config-form.tsx` (`case "http_request":`) | Método (Select GET/POST/PUT/PATCH/DELETE), URL (Input, soporta `{{vars.x}}`), headers (editor clave-valor simple), body (Textarea JSON, solo si método≠GET), "guardar respuesta en variable" (Input var_key), `NextNodeRow` para éxito + `NextNodeRow` opcional para error. |
| `AiGenerateNodeFields` | `forms/node-config-form.tsx` (`case "ai_generate":`) | Textarea de prompt (interpolable), Input var_key destino, `NextNodeRow`. Reutiliza el mismo patrón visual de `collect_input`. |
| `RandomSplitNodeFields` | `forms/node-config-form.tsx` (`case "random_split":`) | Lista de ramas (peso % + `NodeKeySelect` destino), botón "añadir rama", validación de que los pesos sumen 100 (delegada a `validate.ts`). |
| `GoToFlowNodeFields` | `forms/node-config-form.tsx` (`case "go_to_flow":`) | Select que lista los OTROS flujos activos de la cuenta (`GET /api/flows`, filtrar `status==='active' && id !== current`) como destino. Nodo terminal para efectos de `outgoingSlots` del flujo actual (no tiene next_node_key propio). |
| `FlowAnalyticsPanel` | `flow-analytics-panel.tsx` (nuevo archivo) | Tabla/barra de embudo: por cada nodo (en el orden del grafo desde la entrada), `entered_count` → `fallback_count` → `error_count`, con % de caída respecto al nodo anterior. Consume `GET /api/flows/[id]/analytics`. Se monta como una pestaña adicional en `flows/[id]/runs/page.tsx` o como sección nueva en el editor (decisión de UX libre, mantener el mismo look de `Card`/`Alert` que el resto del módulo). |

### 4.1 Extensiones a archivos existentes (no nuevos, pero imprescindibles)

- **`shared.tsx`**: agregar 5 entradas a `NODE_META` (label, icon de `lucide-react`, color, blurb, category) y 5 entradas a `NODE_HUE`. Sugerido: `wait` → categoría `flow`, icono `Clock`; `http_request` → categoría `logic`, icono `Globe`; `ai_generate` → categoría `logic`, icono `Sparkles`; `random_split` → categoría `logic`, icono `Shuffle`; `go_to_flow` → categoría `flow`, icono `ArrowRightToLine`.
- **`node-config-form.tsx`**: 5 `case` nuevos en el switch de `NodeConfigForm` (patrón ya establecido, ver 1.4).
- **`lib/flows/edges.ts`**: agregar los 5 tipos a `outgoingSlots()`, `deriveCanvasEdges()`, `applyEdgeConnection()`, `patchedConfigWithoutKey()` (cada función ya es un switch exhaustivo por `node_type` — TypeScript marcará qué falta si `FlowNodeType` se extiende primero).

---

## 5. RUTAS API NUEVAS

Todas bajo `src/app/api/flows/`, mismo patrón `requireOwnership`/`requireUser` + cliente admin para escritura (ver 1.3/1.5).

| Método | Path | Parámetros | Body | Response | Función |
|---|---|---|---|---|---|
| `POST` | `/api/flows/[id]/duplicate` | `id` (flow a clonar) | — | `201 {flow}` | Clona `flows` (nuevo `id`, `name` = `"{original} (copia)"`, `status: 'draft'`) + todos sus `flow_nodes` (mismos `node_key`, ya que son strings estables por flujo — no requieren rewrite). Mirror exacto de `POST /api/automations/[id]/duplicate`. |
| `GET` | `/api/flows/[id]/analytics` | `id` | — | `200 {nodes: FunnelRow[]}` donde `FunnelRow = {node_key, node_type, entered_count, fallback_count, error_count, drop_off_pct}` | Lee `flow_node_funnel` filtrando por `flow_id`, calcula `drop_off_pct` en JS (requiere el orden del grafo desde `reachableFromEntry` para saber "nodo anterior"). |
| `GET` | `/api/flows/resume-cron` | — (query none) | — | `200 {resumed: number}` | Mirror de `/api/flows/cron`: auth por `x-cron-secret` (mismo `AUTOMATION_CRON_SECRET`), busca `flow_pending_resumes` con `status='pending' AND run_at <= now()`, para cada una recarga el `flow_run`, valida que siga `active` y en el mismo `node_key`, llama `advanceFromNodeKey(db, run, resume_node_key, nodes)`, marca la fila `done` (o `failed` si el run ya no aplica). |

**Sin cambios** en `PUT /api/flows/[id]` — el body ya acepta `nodes: Array<{node_key, node_type, config, ...}>` como `string`/`Record<string,unknown>` genéricos; simplemente empezará a aceptar los 5 `node_type` nuevos sin tocar el route handler.

---

## 6. SERVICIOS/UTILITIES

Todos bajo `src/lib/flows/` (mismo árbol, mismas convenciones de 1.6 — funciones puras exportadas y testeadas con vitest donde sea posible).

| Archivo | Contenido |
|---|---|
| `http-node.ts` (nuevo) | `executeHttpRequestNode(cfg: HttpRequestNodeConfig, vars): Promise<{ok:boolean, value:unknown}>`. Interpola `{{vars.x}}` en `url`/`body`/headers. **Guardas de seguridad obligatorias (SSRF):** rechazar URLs cuyo host resuelva a rangos privados/loopback/link-local (`127.0.0.1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`), solo `http`/`https`, timeout configurable (default 8000ms, cap duro 15000ms), tamaño máximo de respuesta leído (p. ej. 256 KB), parseo de la respuesta como JSON si el `content-type` lo indica, si no como texto plano. |
| `ai-node.ts` (nuevo) | `executeAiGenerateNode(cfg: AiGenerateNodeConfig, accountId, vars): Promise<string>`. **Reutiliza la infraestructura BYOK ya existente en `src/lib/ai/`** (la misma que usa el auto-reply de Inbox) — no crear un cliente de IA nuevo ni pedir una API key nueva. Interpola el prompt, cap de `max_tokens`, timeout vía `AI_REQUEST_TIMEOUT_MS` (ya existe como env var opcional). Falla no-fatal (como `set_tag`): en error, loguea evento `error` y avanza igual con el var vacío. |
| `resume-scheduler.ts` (nuevo) | `scheduleResume(db, {flowRunId, accountId, nodeKey, resumeNodeKey, runAt}): Promise<void>` — INSERT en `flow_pending_resumes`. `runDuePendingResumes(db, now): Promise<{resumed:number}>` — la lógica pura que usa la ruta `resume-cron` (extraída para poder testear con vitest sin levantar la ruta HTTP, igual que el resto del motor). |
| `engine.ts` (extender, no reescribir) | Agregar `isScheduled(node_type)` (nueva categoría, solo `wait`). Agregar 5 `case` nuevos en `advanceFromNodeKey`: `wait` → llama `scheduleResume` y `return {outcome:'advanced'}` sin tocar `current_node_key` (el nodo `wait` queda como "nodo actual" hasta que el cron lo resuelva); `http_request` → llama `executeHttpRequestNode`, guarda en `vars[cfg.save_response_as]`, avanza a `next_node_key` o `on_error_next_node_key`; `ai_generate` → llama `executeAiGenerateNode`, guarda en vars, avanza; `random_split` → pick ponderado (`Math.random()` contra pesos normalizados) entre `branches[].next_node_key`; `go_to_flow` → recarga `flow_nodes` del flujo destino, actualiza `flow_runs.flow_id` al destino, continúa `advanceFromNodeKey` desde el `entry_node_id` del flujo destino (loguear evento `node_entered` con `{jumped_from_flow_id}`). |
| `validate.ts` (extender) | 5 `case` nuevos en `validateNode()` (mismo estilo de mensajes en español, mismos campos `severity`/`scope`/`node_key`/`field`). Reglas clave: `wait` requiere `wait_minutes > 0` y `next_node_key` válido; `http_request` requiere `url` no vacía y que empiece con `http://`/`https://`, `method` válido; `ai_generate` requiere `prompt_template` no vacío y `save_response_as` válido (mismo regex que `collect_input.var_key`); `random_split` requiere ≥2 `branches`, cada una con `next_node_key` válido, pesos > 0; `go_to_flow` requiere `target_flow_id` que exista y no sea el propio flujo (evitar auto-referencia directa — los ciclos indirectos quedan fuera de alcance de v1, igual que en el motor actual). |
| `types.ts` (extender) | 5 interfaces nuevas + extender el union `FlowNodeConfig` y `FlowNodeType` (ver bloque de abajo). |

### 6.1 Tipos TypeScript nuevos (exactos, para `types.ts`)

```ts
export interface WaitNodeConfig {
  wait_minutes: number;       // entero > 0; el formulario ofrece minutos/horas/días y convierte a minutos
  next_node_key: string;
}

export interface HttpRequestNodeConfig {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;                          // soporta {{vars.x}}
  headers?: Record<string, string>;
  body?: string;                        // plantilla JSON/texto, interpolada; ignorado si method === "GET"
  timeout_ms?: number;                  // default 8000, cap 15000
  save_response_as: string;             // vars key, mismo regex que collect_input.var_key
  next_node_key: string;
  on_error_next_node_key?: string;      // si falla/timeout; si no está, cae a next_node_key igual
}

export interface AiGenerateNodeConfig {
  prompt_template: string;              // interpola {{vars.x}}
  save_response_as: string;
  max_tokens?: number;
  next_node_key: string;
}

export interface RandomSplitNodeConfig {
  branches: Array<{ weight: number; next_node_key: string }>; // weight > 0, se normalizan al evaluar
}

export interface GoToFlowNodeConfig {
  target_flow_id: string;               // UUID de otro flow de la misma cuenta
}
```

Extender:
```ts
export type FlowNodeConfig =
  | { node_type: "start"; config: StartNodeConfig }
  | { node_type: "send_message"; config: SendMessageNodeConfig }
  | { node_type: "send_buttons"; config: SendButtonsNodeConfig }
  | { node_type: "send_list"; config: SendListNodeConfig }
  | { node_type: "send_media"; config: SendMediaNodeConfig }
  | { node_type: "collect_input"; config: CollectInputNodeConfig }
  | { node_type: "condition"; config: ConditionNodeConfig }
  | { node_type: "set_tag"; config: SetTagNodeConfig }
  | { node_type: "handoff"; config: HandoffNodeConfig }
  | { node_type: "wait"; config: WaitNodeConfig }
  | { node_type: "http_request"; config: HttpRequestNodeConfig }
  | { node_type: "ai_generate"; config: AiGenerateNodeConfig }
  | { node_type: "random_split"; config: RandomSplitNodeConfig }
  | { node_type: "go_to_flow"; config: GoToFlowNodeConfig }
  | { node_type: "end"; config: EndNodeConfig };
```

---

## 7. INTEGRACIONES

- **Supabase Storage**: sin cambios, no se necesita bucket nuevo (los 5 nodos nuevos no manejan archivos).
- **WhatsApp (Meta / YCloud)**: sin cambios — los nodos nuevos no envían mensajes directamente (excepto indirectamente vía `go_to_flow`, que reusa el motor existente).
- **IA**: reusar `src/lib/ai/*` (BYOK por cuenta, ya cifrado con `ENCRYPTION_KEY`). No agregar proveedor ni variable de entorno nueva.
- **Cron / scheduler**: `GET /api/flows/resume-cron` debe correr con la misma cadencia que `GET /api/flows/cron` (recomendado cada 1–5 min vía Vercel Cron / GitHub Actions / pinger externo — documentar en `docs/` igual que `docs/automations-and-cron.md` si existe un equivalente). Reusa `AUTOMATION_CRON_SECRET`, no crear un secreto nuevo.
- **Realtime**: opcional — si se quiere que el Inbox muestre en vivo "esperando N horas" para un contacto en un nodo `wait`, agregar `flow_pending_resumes` a la publicación `supabase_realtime` (mismo patrón que `flow_runs` en `010_flows.sql`). No es un requisito para el criterio de aceptación mínimo.
- **Analítica (`flow_node_funnel`)**: se lee vía el cliente RLS normal (la vista tiene `security_invoker`), no requiere el cliente admin desde la ruta API si el usuario ya es miembro de la cuenta dueña del flujo.

---

## 8. ORDEN DE IMPLEMENTACIÓN

1. **Migración `032_flows_v2_advanced_nodes.sql`** (Sección 3 completa: CHECK ampliado, `flow_pending_resumes`, vista `flow_node_funnel`, índice adicional). Correr y verificar en Supabase local/staging antes de tocar código.
2. **`types.ts`**: agregar las 5 interfaces + extender `FlowNodeConfig`/`FlowNodeType`. Esto hace que TypeScript marque (vía exhaustividad) TODOS los switches que faltan actualizar en el resto de la base — úsalo como checklist.
3. **`lib/flows/edges.ts`**: completar los switches (`outgoingSlots`, `deriveCanvasEdges`, `applyEdgeConnection`, `patchedConfigWithoutKey`) para los 5 tipos.
4. **`lib/flows/validate.ts`**: agregar los 5 `case` en `validateNode()`.
5. **`lib/flows/http-node.ts`**, **`lib/flows/ai-node.ts`**, **`lib/flows/resume-scheduler.ts`**: implementar los ejecutores puros, con sus propios `*.test.ts`.
6. **`lib/flows/engine.ts`**: agregar `isScheduled`, los 5 `case` en `advanceFromNodeKey`, e integrar los ejecutores del paso 5.
7. **Rutas API**: `POST /api/flows/[id]/duplicate`, `GET /api/flows/[id]/analytics`, `GET /api/flows/resume-cron`.
8. **`shared.tsx`**: `NODE_META` + `NODE_HUE` para los 5 tipos nuevos.
9. **`forms/node-config-form.tsx`**: los 5 formularios nuevos (dispatcher ya existe, solo agregar casos).
10. **`flow-analytics-panel.tsx`**: componente de embudo, consumiendo la ruta del paso 7.
11. **Tests**: correr `npm run test` (vitest) — todos los módulos puros de `lib/flows` deben tener cobertura de los casos nuevos, siguiendo el patrón de los `*.test.ts` ya existentes (`edges.test.ts`, `engine.test.ts`, `validate.test.ts`, `fallback.test.ts`, `layout.test.ts`).
12. **`npm run typecheck` + `npm run lint` + `npm run build`** antes de dar por terminado — el repo no tolera warnings de exhaustividad sin resolver.

---

## 9. CRITERIOS DE ACEPTACIÓN

- [ ] `npm run build` compila sin errores con los 5 tipos de nodo nuevos presentes en al menos un flujo de prueba.
- [ ] Se puede crear, en el editor (Lista Y Canvas), un nodo de cada tipo nuevo (`wait`, `http_request`, `ai_generate`, `random_split`, `go_to_flow`) desde el menú "Añadir nodo", con su formulario correspondiente.
- [ ] `validateFlowForActivation` bloquea la activación de un flujo con cualquiera de los 5 tipos mal configurados (mensajes en español, con `node_key` y `field` correctos).
- [ ] Un flujo activo con un nodo `wait` de "esperar 2 minutos" efectivamente suspende el run, crea una fila en `flow_pending_resumes`, y `GET /api/flows/resume-cron` (con el secreto correcto) lo reanuda pasado el tiempo, avanzando al `next_node_key` configurado.
- [ ] Un nodo `http_request` contra un endpoint de prueba guarda la respuesta en `flow_runs.vars` y el nodo siguiente puede interpolarla con `{{vars.x}}`.
- [ ] Un nodo `http_request` contra una URL privada/localhost es rechazado por la guarda SSRF (no llega a hacer la petición).
- [ ] Un nodo `ai_generate` usa la clave BYOK ya configurada en Ajustes (sin pedir una nueva) y guarda el resultado en vars.
- [ ] Un nodo `random_split` con 2 ramas al 50/50, ejecutado 100 veces en un test, produce una distribución razonablemente equilibrada (test estadístico simple, no exacto).
- [ ] Un nodo `go_to_flow` transfiere correctamente la ejecución a otro flujo de la misma cuenta y el `flow_run.flow_id` refleja el cambio.
- [ ] `POST /api/flows/[id]/duplicate` crea una copia idéntica en `draft` con un nuevo `id`, mismos `node_key`.
- [ ] `GET /api/flows/[id]/analytics` devuelve conteos correctos de `entered_count`/`fallback_count`/`error_count` por nodo para un flujo con runs de prueba.
- [ ] Ningún cambio rompe los flujos/nodos/runs existentes (tipos de nodo v1 siguen funcionando exactamente igual — verificado corriendo la suite de tests existente sin modificar sus expectativas).
- [ ] RLS: un usuario de la Cuenta A no puede leer/disparar analítica, duplicar, ni ver `flow_pending_resumes` de un flujo de la Cuenta B.

---

## PROMPT PARA CLAUDE EXTENSION

Copia y pega esto (ajusta la ruta del archivo de notas de Sendypro cuando lo tengas listo):

```
Actúa como ingeniero senior de Next.js 16 + TypeScript + Supabase/Postgres.

Contexto: tienes acceso al repositorio wacrm (Next.js 16, App Router, Supabase,
multi-tenant por account_id + RLS). Voy a reemplazar/mejorar su módulo de
Flujos (WhatsApp chatbot builder) manteniendo TODA la arquitectura, convenciones
y tablas existentes intactas — esto es una EXTENSIÓN aditiva, no una reescritura
desde cero.

Lee estos dos archivos ANTES de escribir una sola línea de código:
1. docs/flows-v2-spec.md  ← especificación técnica completa (auditoría exacta
   del sistema actual + diseño propuesto para 5 nodos nuevos: wait, http_request,
   ai_generate, random_split, go_to_flow — con schemas SQL, tipos TypeScript,
   contratos de funciones, y orden de implementación ya definidos)
2. [RUTA_AL_ARCHIVO_DE_NOTAS_SENDYPRO]  ← si este archivo existe en el repo,
   léelo y AJUSTA/REEMPLAZA las Secciones 3-9 de flows-v2-spec.md con lo que
   sea relevante de ahí (tipos de nodo adicionales, comportamiento distinto,
   UX distinta), mantén la Sección 1 (auditoría) sin cambios porque es un
   hecho verificado del código, no una propuesta.

Genera TODO el código Node.js/TypeScript listo para implementar, respetando
EXACTAMENTE las convenciones ya documentadas en la Sección 1 (patrón
requireOwnership/cliente admin en las rutas API, funciones puras testeables
en lib/flows, mensajes de validación en español, estilo de comentarios "por
qué no qué", node_key como string estable no UUID, edges dentro del config
JSONB no en tabla aparte):

1. Migración SQL (`supabase/migrations/032_flows_v2_advanced_nodes.sql`)
2. Tipos TypeScript (extensión de `src/lib/flows/types.ts`)
3. Extensión de `src/lib/flows/edges.ts`, `validate.ts`, `engine.ts`
4. Nuevos servicios: `http-node.ts`, `ai-node.ts`, `resume-scheduler.ts`
5. Rutas API nuevas: `duplicate`, `analytics`, `resume-cron`
6. Componentes React nuevos/extendidos: `shared.tsx` (NODE_META/NODE_HUE),
   `node-config-form.tsx` (5 formularios), `flow-analytics-panel.tsx`
7. Tests unitarios (vitest) para cada módulo puro nuevo, siguiendo el
   estilo de los `*.test.ts` ya existentes en `src/lib/flows/`
8. Instrucciones de implementación paso a paso (orden exacto, comandos
   a correr: migración → typecheck → build → test)

No inventes convenciones nuevas de código, UI, o nombres de archivo/carpeta
que contradigan lo documentado en la Sección 1 — si algo no está claro,
pregunta antes de asumir.
```
