# Flujos v3 — Plan de implementación

> Guía de construcción del nuevo módulo Flujos. Se construye **en paralelo** al módulo actual, detrás de un
> feature flag y en rutas nuevas (`/flows-v3`, `/api/flows-v3/*`, `src/lib/flows-v3/*`,
> `src/components/flows-v3/*`), sin tocar el módulo viejo hasta el cutover (F6). Ver `current-audit.md`
> para el estado del sistema actual y `data-migration-plan.md` / `test-plan.md` para migración y pruebas.

## 0. Decisiones fijadas (por el usuario)
1. Catálogo COMPLETO (17+ nodos) como objetivo comprometido; entregado en fases compilables.
2. Modelo de datos NUEVO y versionado con puertos tipados: **draft visual ≠ versión publicada inmutable ≠
   estado de ejecución**. Los runs en curso se fijan a su versión.
3. El nuevo Flujos ABSORBE Automatizaciones + Palabras Clave (F5).
4. "Bot" = la `whatsapp_config` de la cuenta (sin tabla de bots nueva).

## 1. Principios de arquitectura
- **Separar los tres estados**: (a) `flows.draft_graph` JSONB = grafo visual editable de React Flow
  (nodos con x/y + edges + viewport) — lo que autoguarda el editor; (b) `flow_versions.graph` JSONB =
  snapshot ejecutable INMUTABLE (nodos con config validada + edges normalizados) — lo ÚNICO que lee el motor;
  (c) `flow_runs` = estado de ejecución por contacto, fijado a un `flow_version_id`.
- **Puertos tipados**: cada tipo de nodo declara estáticamente sus puertos de salida. `source_port` es un
  string estable (p.ej. `option_id` de una opción de menú), NUNCA un índice visual. Los edges viven en el
  array `edges` del grafo, no en el config del nodo.
- **Reutilizar backend existente** (`src/lib/ai/*`, `src/lib/commerce/sales.ts`, `meta-send.ts`, patrón de
  scheduler de automations) en vez de reescribirlo.
- **Seguridad**: RLS en toda tabla nueva (`is_account_member`), Zod en cada entrada de API, secretos solo en
  servidor, Storage por `account_id`, guardas SSRF en el nodo HTTP, rate-limit en simulador.

## 2. Modelo de datos (migración `035_flows_v3.sql`, aditiva e idempotente)
> Renumerada de 032→035: ya existían migraciones sin comitear 032/033/034 de otro trabajo previo no
> relacionado con v3. Ver `untracked-api-audit.md`.
| Tabla | Propósito | Campos clave |
|---|---|---|
| `flow_folders` | Carpetas | id, account_id, name, created_at |
| `flows` (extender) | Envoltura editable | + folder_id, whatsapp_config_id (bot), published_version_id, draft_graph JSONB, is_shared, share_slug, trigger_type ampliado, trigger_config JSONB |
| `flow_versions` | Snapshot inmutable | id, flow_id, account_id, version_number, graph JSONB, trigger_type, trigger_config, published_by, published_at, notes |
| `flow_runs` (nuevo/extendido) | Estado de ejecución | + flow_version_id, status ampliado (active/completed/handed_off/paused/timed_out/failed/canceled/dead_letter), current_node_id, vars JSONB, retry_count, last_error, timestamps |
| `flow_run_events` | Auditoría append-only | + event_type ampliado (payment_checked, ai_generated, http_called, job_scheduled, remarketing_stage, canceled, retried, dead_letter) |
| `flow_jobs` | Scheduler persistente | id, flow_run_id, account_id, job_type, node_id, stage_index, scheduled_at, status, payload JSONB; índice parcial `(scheduled_at) WHERE status='pending'` |
| `flow_media_library` | Biblioteca multimedia por flujo | id, account_id, flow_id, storage_path, original_name, mime_type, mode(manual/ai), description |
| `flow_triggers` | Palabras clave unificadas (F5) | id, account_id, flow_id, trigger_type, config JSONB, is_active, activation_count |

Todas con RLS `is_account_member`. Nada del esquema viejo se toca ni se borra en 035.

## 3. Motor v3 (`src/lib/flows-v3/engine.ts`)
- Preserva la firma `dispatchInboundToFlows(input)`. Durante coexistencia, decide v3 vs motor viejo según si
  el flujo activo que matchea el trigger es v3.
- Lee SOLO de `flow_versions.graph`. Ejecutores por categoría:
  - **auto-avance**: inicio, contenido, condición, set_variable, set_tag, actualizar_contacto, notificación,
    http, consulta_rag, agente_ia, entrega, finalizar.
  - **suspende-esperando-respuesta**: menú, agente_ventas, pase_a_humano.
  - **agenda-y-reanuda** (via `flow_jobs`): espera, remarketing, validación_pago (timeout).
- Idempotencia por `meta_message_id`; UPDATE optimista de `current_node_id`; reintentos con `retry_count`,
  `dead_letter` al agotar; cancelable/pausable; cada transición → `flow_run_events`.
- **Validación de Pago**: al entrar → envía "procesando", agenda job de timeout, marca run esperando imagen.
  Imagen entrante para run cuyo nodo actual es pago → `analyzePaymentProofImage` (SOLO servidor) → puerto
  approved/rejected/manual. El webhook Meta ya importa esa función (punto de wiring).
- **Remarketing**: agenda un job por etapa; cada job envía su secuencia; centinela de pago opcional por etapa;
  cancela jobs pendientes si el contacto paga/responde/abandona.
- Scheduler drenado por `GET /api/flows-v3/cron` (reusa `AUTOMATION_CRON_SECRET`). Sin setTimeout de frontend.

## 4. Catálogo de nodos (puertos → backend)
| Nodo | Puertos de salida | Backend |
|---|---|---|
| Inicio | next | nuevo (marcador de entrada) |
| Contenido (Mensaje Chat) | next | `meta-send.ts` + secuencia multi-bloque + delays + variantes rotativas (nuevo) |
| Menú | 1 por opción (`option_id`) + no_reply | `meta-send` interactive (nuevo mapping a puertos) |
| Espera / Temporizador | continue (o replied/timeout si espera respuesta) | `flow_jobs` (nuevo) |
| Condición | true / false | lógica del motor actual |
| Remarketing | paid / not_paid / approved / rejected | `flow_jobs` + `payment-proof` |
| Validación de Pago | approved / rejected / manual / timeout | **`analyzePaymentProofImage`** (extender a más proveedores) |
| Agente IA | next | **`generateReply`** + providers (+ Groq nuevo) |
| Agente de Ventas | converted / continue / handover | `generate.ts` con objetivo/persistencia (wrapper nuevo) |
| Consulta RAG | next (+ found/not_found opcional) | **`query.ts`/`knowledge.ts`** |
| Pase a Humano | terminal (pausa bot) | `conversations.status='pending'` (patrón handoff actual) |
| Asignar Variable (Memory Matrix) | next | nuevo (vars JSONB) |
| Agregar/Quitar Etiqueta | next | `contact_tags` (patrón set_tag) |
| Actualizar Contacto | next | update `contacts` (nuevo) |
| Notificación interna | next | `meta-send` a número fijo (nuevo) |
| Petición HTTP | success / fail | nuevo `http-node.ts` (guardas SSRF) |
| Entrega de producto | next | **`commerce/sales.ts`** `upsertCommerceDeal` |
| Finalizar flujo | terminal | nuevo |
| (Google Sheets) | success / fail | prioridad BAJA — al final / opcional |

## 5. Editor n8n-like (`src/components/flows-v3/`)
- **Store del editor**: dedicado con history stack (undo/redo/copy/paste/multiselect). Recomendado `zustand`
  (dep nueva ligera, patrón n8n); alternativa reducer+Context sin dep. *(Asunción a confirmar.)* El estado de
  ejecución NUNCA vive en el editor.
- Componentes: `flow-editor-shell`, `use-flow-editor-store`, `flow-canvas` (React Flow + renderers por tipo +
  handles tipados por puerto), `node-library-panel`, `node-inspector` (~17 formularios), `simulator-panel`,
  `editor-top-bar`, `validation-panel`, `flow-config-modal`. Autosave con debounce → `PUT` draft_graph; guardado
  manual; Publicar.
- Admin `src/app/(dashboard)/flows-v3/page.tsx`: KPIs, carpetas, buscador, filtro por bot, tabs, tabla con
  acciones (Editar/Duplicar/Mover/Compartir/Archivar/Eliminar/Entregas/IA config/Catálogo), galería de plantillas.

## 6. Rutas API v3 (`/api/flows-v3/*`)
`GET|POST /api/flows-v3`; `GET|PUT|DELETE /api/flows-v3/[id]`; `POST .../[id]/publish` (valida → versión
inmutable → published_version_id, status active); `.../[id]/{pause,duplicate,move,share,archive}`;
`GET .../[id]/{versions,analytics,runs}`; `POST .../[id]/simulate` (dry-run servidor, rate-limited);
`GET /api/flows-v3/cron`; `POST /api/flows-v3/import` + `GET .../[id]/export`; `GET|POST|PUT|DELETE
/api/flows-v3/triggers`. Todas con `requireUser/requireOwnership` + Zod.

## 7. Fases (cada una: compila, pasa lint+typecheck+tests, no rompe el CRM, commit + actualiza `implementation-status.md`)
- **F0 Andamiaje**: los 4 docs + este + status; feature flag; ruta `/flows-v3`; migración 035 (tablas + RLS);
  tipos base (`src/lib/flows-v3/types.ts`); store del editor; canvas vacío. No toca nada viejo.
- **F1 Núcleo + 4 nodos base + publicar/versionar**: Inicio, Contenido, Menú, Finalizar; autosave draft;
  publish→versión; validación; simulador básico; motor v3 ejecuta estos 4 (dispatch gated en paralelo).
- **F2 Lógica y datos**: Condición, Espera (scheduler+cron), Set Variable, Etiquetas, Actualizar Contacto,
  Notificación, HTTP (SSRF).
- **F3 IA**: Agente IA (+ Groq), Consulta RAG, Pase a Humano, Agente de Ventas.
- **F4 Ventas/Pagos**: Validación de Pago (extender proveedores), Remarketing (multi-etapa + centinela +
  cancelación), Entrega de producto.
- **F5 Admin + convergencia**: carpetas, plantillas, import/export, compartir, KPIs, historial de versiones,
  analítica de embudo; ABSORBER Automatizaciones + Keywords (migrar triggers/automatizaciones a flujos).
- **F6 Cutover**: migrar datos de producción, cambiar navegación principal, retirar módulo viejo.

## 8. Feature flag
- Flag por entorno/cuenta (p.ej. `NEXT_PUBLIC_FLOWS_V3=true` para desarrollo, o columna de habilitación por
  cuenta si se prefiere gradual). El sidebar muestra el módulo v3 solo con el flag activo; el módulo viejo
  permanece accesible en `/flows` hasta F6. El motor decide v3 vs viejo por flujo, no globalmente.

## 9. Asunciones a confirmar (no bloquean F0)
(a) `zustand` vs reducer+Context; (b) Google Sheets al final/opcional; (c) Groq en F3; (d) el Simulador llama
IA/HTTP reales (rate-limited) vs. mock.
