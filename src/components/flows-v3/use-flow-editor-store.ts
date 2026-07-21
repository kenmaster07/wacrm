'use client';

/**
 * Store del editor de Flujos v3 (zustand).
 *
 * SOLO estado VISUAL/DRAFT del canvas (nodos, edges, viewport, selección,
 * historial, portapapeles). El estado de EJECUCIÓN (runs) NUNCA vive aquí —
 * es server-side (`flow_runs`). Ver docs/flows-v3/implementation-plan.md §1.
 *
 * Los nodos se guardan como nodos de @xyflow/react con `data = {nodeType,
 * config}`; el canvas los renderiza con un único renderer custom que ramifica
 * por `data.nodeType`. Los edges usan `sourceHandle` = el puerto de salida
 * ESTABLE (nunca un índice).
 *
 * `revision` se incrementa en cada mutación (no en copy/markSaved). El
 * autoguardado lo usa para detectar si hubo ediciones mientras un PUT estaba
 * en vuelo (evita que una respuesta antigua marque "guardado" sobre una
 * edición más reciente).
 *
 * Historial (undo/redo): las mutaciones discretas (add/update/remove/connect/
 * paste/setEntry) hacen `commitHistory()` una vez. El ARRASTRE de un nodo se
 * maneja distinto: el canvas llama `commitHistory()` UNA vez en `onNodeDragStart`
 * y luego `onNodesChange` solo aplica las posiciones — así un arrastre completo
 * es exactamente un paso de undo.
 */

import { create } from 'zustand';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Viewport,
  type XYPosition,
} from '@xyflow/react';

import type { FlowV3Graph, FlowV3NodeType } from '@/lib/flows-v3/types';
import { outputPorts } from '@/lib/flows-v3/node-catalog';

/** Datos que viajan en cada nodo de React Flow. */
export interface FlowNodeData extends Record<string, unknown> {
  nodeType: FlowV3NodeType;
  config: Record<string, unknown>;
}

export type FlowNode = Node<FlowNodeData>;
export type FlowEdge = Edge;

interface Snapshot {
  nodes: FlowNode[];
  edges: FlowEdge[];
  entryNodeId: string | null;
}

interface FlowEditorState {
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport: Viewport;
  entryNodeId: string | null;
  selectedNodeIds: string[];
  clipboard: Snapshot | null;
  /** Cambios sin guardar respecto a lo último persistido. */
  dirty: boolean;
  /** Contador monotónico de mutaciones — para detección de staleness en autosave. */
  revision: number;

  // Historial (undo/redo)
  past: Snapshot[];
  future: Snapshot[];

  // ---- Hidratación / serialización ----
  loadGraph: (graph: FlowV3Graph | null) => void;
  toGraph: () => FlowV3Graph;
  markSaved: () => void;

  // ---- Mutaciones de React Flow ----
  onNodesChange: (changes: NodeChange<FlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;

  // ---- Mutaciones de dominio (undoables) ----
  addNode: (
    type: FlowV3NodeType,
    position: XYPosition,
    config?: Record<string, unknown>,
  ) => string;
  updateNodeConfig: (id: string, patch: Record<string, unknown>) => void;
  removeNode: (id: string) => void;
  removeSelected: () => void;
  setEntryNode: (id: string | null) => void;
  /** Elimina edges cuyo puerto de salida ya no existe (p. ej. tras borrar una
   *  opción de menú). No abre un paso de historial propio — se usa como
   *  limpieza inmediatamente después de una mutación que sí lo abrió. */
  pruneDanglingEdges: () => void;

  // ---- Selección / portapapeles ----
  setSelectedNodeIds: (ids: string[]) => void;
  copySelected: () => void;
  paste: (offset?: XYPosition) => void;

  // ---- Historial ----
  commitHistory: () => void;
  undo: () => void;
  redo: () => void;

  setViewport: (viewport: Viewport) => void;
}

const RF_NODE_TYPE = 'flowNode';
const HISTORY_LIMIT = 100;

function snapshot(
  s: Pick<FlowEditorState, 'nodes' | 'edges' | 'entryNodeId'>,
): Snapshot {
  return {
    nodes: s.nodes.map((n) => ({ ...n, data: { ...n.data } })),
    edges: s.edges.map((e) => ({ ...e })),
    entryNodeId: s.entryNodeId,
  };
}

/** Config por defecto de un nodo recién creado, por tipo. */
function defaultConfig(type: FlowV3NodeType): Record<string, unknown> {
  switch (type) {
    case 'contenido':
      return { text: '' };
    case 'menu':
      return {
        body_text: '',
        options: [{ option_id: 'opcion_1', label: 'Opción 1' }],
      };
    case 'espera':
      return { wait_mode: 'fixed', wait_amount: 5, wait_unit: 'minutes' };
    case 'condicion':
      return { subject: 'var', subject_key: '', operator: 'equals', value: '' };
    default:
      return {};
  }
}

export const useFlowEditorStore = create<FlowEditorState>()((set, get) => ({
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  entryNodeId: null,
  selectedNodeIds: [],
  clipboard: null,
  dirty: false,
  revision: 0,
  past: [],
  future: [],

  loadGraph: (graph) => {
    const nodes: FlowNode[] = (graph?.nodes ?? []).map((n) => ({
      id: n.id,
      type: RF_NODE_TYPE,
      position: n.position,
      data: { nodeType: n.type, config: n.config },
    }));
    const edges: FlowEdge[] = (graph?.edges ?? []).map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: e.sourcePort,
      target: e.target,
    }));
    set({
      nodes,
      edges,
      entryNodeId: graph?.entryNodeId ?? null,
      viewport: graph?.viewport ?? { x: 0, y: 0, zoom: 1 },
      selectedNodeIds: [],
      past: [],
      future: [],
      dirty: false,
      revision: 0,
    });
  },

  toGraph: () => {
    const { nodes, edges, entryNodeId, viewport } = get();
    return {
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.data.nodeType,
        config: n.data.config,
        position: n.position,
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        sourcePort: e.sourceHandle ?? 'next',
        target: e.target,
      })),
      entryNodeId,
      viewport,
    };
  },

  markSaved: () => set({ dirty: false }),

  onNodesChange: (changes) => {
    // Solo 'position' (arrastre) y 'remove' cuentan como edición real. Los
    // cambios de 'select'/'dimensions' que React Flow emite al seleccionar o
    // medir no deben marcar el flujo como no guardado (evita autoguardados
    // espurios al solo hacer clic en un nodo).
    const meaningful = changes.some(
      (c) => c.type === 'position' || c.type === 'remove',
    );
    set((s) => ({
      nodes: applyNodeChanges(changes, s.nodes),
      ...(meaningful ? { dirty: true, revision: s.revision + 1 } : {}),
    }));
  },

  onEdgesChange: (changes) =>
    set((s) => ({
      edges: applyEdgeChanges(changes, s.edges),
      dirty: true,
      revision: s.revision + 1,
    })),

  onConnect: (connection) => {
    get().commitHistory();
    set((s) => ({
      edges: addEdge(connection, s.edges),
      dirty: true,
      revision: s.revision + 1,
    }));
  },

  addNode: (type, position, config) => {
    get().commitHistory();
    const id = crypto.randomUUID();
    const node: FlowNode = {
      id,
      type: RF_NODE_TYPE,
      position,
      data: { nodeType: type, config: config ?? defaultConfig(type) },
    };
    set((s) => ({
      nodes: [...s.nodes, node],
      entryNodeId: s.entryNodeId ?? (type === 'inicio' ? id : s.entryNodeId),
      dirty: true,
      revision: s.revision + 1,
    }));
    return id;
  },

  updateNodeConfig: (id, patch) => {
    get().commitHistory();
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id
          ? { ...n, data: { ...n.data, config: { ...n.data.config, ...patch } } }
          : n,
      ),
      dirty: true,
      revision: s.revision + 1,
    }));
  },

  removeNode: (id) => {
    get().commitHistory();
    set((s) => ({
      nodes: s.nodes.filter((n) => n.id !== id),
      edges: s.edges.filter((e) => e.source !== id && e.target !== id),
      entryNodeId: s.entryNodeId === id ? null : s.entryNodeId,
      selectedNodeIds: s.selectedNodeIds.filter((x) => x !== id),
      dirty: true,
      revision: s.revision + 1,
    }));
  },

  removeSelected: () => {
    const { selectedNodeIds } = get();
    if (selectedNodeIds.length === 0) return;
    get().commitHistory();
    const idSet = new Set(selectedNodeIds);
    set((s) => ({
      nodes: s.nodes.filter((n) => !idSet.has(n.id)),
      edges: s.edges.filter((e) => !idSet.has(e.source) && !idSet.has(e.target)),
      entryNodeId: idSet.has(s.entryNodeId ?? '') ? null : s.entryNodeId,
      selectedNodeIds: [],
      dirty: true,
      revision: s.revision + 1,
    }));
  },

  setEntryNode: (id) => {
    get().commitHistory();
    set((s) => ({ entryNodeId: id, dirty: true, revision: s.revision + 1 }));
  },

  pruneDanglingEdges: () =>
    set((s) => {
      const byId = new Map(s.nodes.map((n) => [n.id, n]));
      const edges = s.edges.filter((e) => {
        const src = byId.get(e.source);
        if (!src) return false;
        const ports = outputPorts({
          id: src.id,
          type: src.data.nodeType,
          config: src.data.config,
        });
        return ports.some((p) => p.id === (e.sourceHandle ?? 'next'));
      });
      if (edges.length === s.edges.length) return {};
      return { edges, dirty: true, revision: s.revision + 1 };
    }),

  setSelectedNodeIds: (ids) => set({ selectedNodeIds: ids }),

  copySelected: () => {
    const { nodes, edges, selectedNodeIds } = get();
    if (selectedNodeIds.length === 0) return;
    const idSet = new Set(selectedNodeIds);
    set({
      clipboard: {
        nodes: nodes
          .filter((n) => idSet.has(n.id))
          .map((n) => ({ ...n, data: { ...n.data } })),
        edges: edges
          .filter((e) => idSet.has(e.source) && idSet.has(e.target))
          .map((e) => ({ ...e })),
        entryNodeId: null,
      },
    });
  },

  paste: (offset = { x: 40, y: 40 }) => {
    const { clipboard } = get();
    if (!clipboard || clipboard.nodes.length === 0) return;
    get().commitHistory();
    const idMap = new Map<string, string>();
    const newNodes: FlowNode[] = clipboard.nodes.map((n) => {
      const newId = crypto.randomUUID();
      idMap.set(n.id, newId);
      return {
        ...n,
        id: newId,
        position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
        data: { ...n.data, config: { ...n.data.config } },
        selected: true,
      };
    });
    const newEdges: FlowEdge[] = clipboard.edges.map((e) => ({
      ...e,
      id: crypto.randomUUID(),
      source: idMap.get(e.source) ?? e.source,
      target: idMap.get(e.target) ?? e.target,
    }));
    set((s) => ({
      nodes: [...s.nodes.map((n) => ({ ...n, selected: false })), ...newNodes],
      edges: [...s.edges, ...newEdges],
      selectedNodeIds: newNodes.map((n) => n.id),
      dirty: true,
      revision: s.revision + 1,
    }));
  },

  commitHistory: () =>
    set((s) => ({
      past: [...s.past, snapshot(s)].slice(-HISTORY_LIMIT),
      future: [],
    })),

  undo: () => {
    const { past } = get();
    if (past.length === 0) return;
    set((s) => {
      const prev = s.past[s.past.length - 1];
      return {
        past: s.past.slice(0, -1),
        future: [snapshot(s), ...s.future].slice(0, HISTORY_LIMIT),
        nodes: prev.nodes,
        edges: prev.edges,
        entryNodeId: prev.entryNodeId,
        dirty: true,
        revision: s.revision + 1,
      };
    });
  },

  redo: () => {
    const { future } = get();
    if (future.length === 0) return;
    set((s) => {
      const next = s.future[0];
      return {
        future: s.future.slice(1),
        past: [...s.past, snapshot(s)].slice(-HISTORY_LIMIT),
        nodes: next.nodes,
        edges: next.edges,
        entryNodeId: next.entryNodeId,
        dirty: true,
        revision: s.revision + 1,
      };
    });
  },

  // El canvas llama esto en `onMoveEnd` (pan/zoom terminado), no en cada
  // frame — así un desplazamiento genera un solo cambio de viewport. El
  // viewport se persiste con el resto del grafo (sobrevive a la recarga).
  setViewport: (viewport) =>
    set((s) => ({ viewport, dirty: true, revision: s.revision + 1 })),
}));
