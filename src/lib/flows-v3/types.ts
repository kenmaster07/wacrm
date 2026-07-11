/**
 * Tipos base de Flujos v3.
 *
 * Separación estricta de los tres estados (ver docs/flows-v3/implementation-plan.md):
 *   1. Grafo DRAFT visual  → `FlowV3Graph` (nodos con posición + edges + viewport).
 *      Se guarda en `flows.draft_graph`. Lo edita el editor.
 *   2. Versión PUBLICADA inmutable → `FlowV3CompiledGraph` en `flow_versions.graph`.
 *      Lo único que lee el motor. Los runs se fijan a una versión.
 *   3. Estado de EJECUCIÓN → filas `flow_runs` (no vive en el editor).
 *
 * Puertos de salida TIPADOS: cada tipo de nodo declara sus puertos estáticamente
 * (ver `ports.ts` en F1). El `source_port`/`sourcePort` es un string estable
 * (p.ej. el `option_id` de una opción de menú), NUNCA un índice visual.
 */

// ============================================================
// Catálogo de tipos de nodo (objetivo completo — se implementan por fases)
// ============================================================
export type FlowV3NodeType =
  // Básicos
  | 'inicio'
  | 'contenido'
  | 'menu'
  | 'espera'
  | 'finalizar'
  // Lógica y datos
  | 'condicion'
  | 'set_variable'
  | 'etiqueta'
  | 'actualizar_contacto'
  | 'notificacion'
  | 'http'
  // IA
  | 'agente_ia'
  | 'agente_ventas'
  | 'consulta_rag'
  | 'pase_humano'
  // Ventas / pagos
  | 'validacion_pago'
  | 'remarketing'
  | 'entrega'
  // Integraciones (prioridad baja)
  | 'google_sheets';

/** Categorías para agrupar el catálogo en la librería lateral del editor. */
export type FlowV3NodeCategory =
  | 'basicos'
  | 'automatizacion'
  | 'integraciones';

/** Un puerto de salida de un nodo. `id` es estable y es lo que referencian los edges. */
export interface FlowV3Port {
  id: string;
  label: string;
  /** Tono visual del puerto en el canvas. */
  kind?: 'default' | 'success' | 'error' | 'branch' | 'warning';
}

// ============================================================
// Grafo DRAFT (editable, visual) — lo que maneja el store del editor
// ============================================================
export interface FlowV3NodePosition {
  x: number;
  y: number;
}

export interface FlowV3Node {
  /** UUID generado en cliente (crypto.randomUUID). Estable de por vida del nodo. */
  id: string;
  type: FlowV3NodeType;
  /** Config específica del tipo (shape validado por Zod/validate en cada fase). */
  config: Record<string, unknown>;
  position: FlowV3NodePosition;
}

export interface FlowV3Edge {
  id: string;
  source: string;
  /** Puerto de salida ESTABLE del nodo origen (nunca un índice). */
  sourcePort: string;
  target: string;
}

export interface FlowV3Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface FlowV3Graph {
  nodes: FlowV3Node[];
  edges: FlowV3Edge[];
  entryNodeId: string | null;
  viewport?: FlowV3Viewport;
}

// ============================================================
// Grafo COMPILADO (versión publicada inmutable) — lo que lee el motor
// ============================================================
export interface FlowV3CompiledGraph {
  nodes: FlowV3Node[];
  edges: FlowV3Edge[];
  entryNodeId: string | null;
}

// ============================================================
// Filas de base de datos (migración 032)
// ============================================================
export type FlowV3Status = 'draft' | 'active' | 'archived';

/** Fila de `flows` cuando `schema_version = 3`. */
export interface FlowV3Row {
  id: string;
  account_id: string;
  user_id: string;
  name: string;
  description: string | null;
  status: FlowV3Status;
  schema_version: number;
  folder_id: string | null;
  whatsapp_config_id: string | null;
  published_version_id: string | null;
  draft_graph: FlowV3Graph | null;
  is_shared: boolean;
  share_slug: string | null;
  trigger_type:
    | 'keyword'
    | 'first_inbound_message'
    | 'manual'
    | 'ai_intent'
    | 'catch_all';
  trigger_config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface FlowVersionRow {
  id: string;
  flow_id: string;
  account_id: string;
  version_number: number;
  graph: FlowV3CompiledGraph;
  trigger_type: string;
  trigger_config: Record<string, unknown>;
  published_by: string | null;
  published_at: string;
  notes: string | null;
}

export interface FlowFolderRow {
  id: string;
  account_id: string;
  name: string;
  created_at: string;
}

export type FlowJobType = 'resume_wait' | 'remarketing_stage' | 'payment_timeout';
export type FlowJobStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled';

export interface FlowJobRow {
  id: string;
  flow_run_id: string;
  account_id: string;
  job_type: FlowJobType;
  node_id: string;
  stage_index: number | null;
  scheduled_at: string;
  status: FlowJobStatus;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface FlowTriggerRow {
  id: string;
  account_id: string;
  flow_id: string;
  trigger_type: 'keyword' | 'ai_intent' | 'catch_all' | 'first_inbound' | 'manual';
  config: Record<string, unknown>;
  is_active: boolean;
  activation_count: number;
  last_activated_at: string | null;
  created_at: string;
}

export interface FlowMediaRow {
  id: string;
  account_id: string;
  flow_id: string;
  storage_path: string;
  original_name: string | null;
  mime_type: string | null;
  mode: 'manual' | 'ai';
  description: string | null;
  created_at: string;
}
