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
 * F0: núcleo utilizable (hidratar/serializar, add/update/remove, conectar,
 * selección, copiar/pegar, undo/redo, dirty). Los formularios por tipo y la
 * validación se conectan en fases posteriores.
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

import type {
  FlowV3Graph,
  FlowV3NodeType,
} from '@/lib/flows-v3/types';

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
  addNode: (type: FlowV3NodeType, position: XYPosition, config?: Record<string, unknown>) => string;
  updateNodeConfig: (id: string, patch: Record<string, unknown>) => void;
  removeSelected: () => void;
  setEntryNode: (id: string | null) => void;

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

function snapshot(s: Pick<FlowEditorState, 'nodes' | 'edges' | 'entryNodeId'>): Snapshot {
  // Copia estructural superficial suficiente para restaurar (los objetos
  // node/edge se reemplazan por identidad en cada mutación, no se mutan).
  return {
    nodes: s.nodes.map((n) => ({ ...n, data: { ...n.data } })),
    edges: s.edges.map((e) => ({ ...e })),
    entryNodeId: s.entryNodeId,
  };
}

export const useFlowEditorStore = create<FlowEditorState>()((set, get) => ({
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  entryNodeId: null,
  selectedNodeIds: [],
  clipboard: null,
  dirty: false,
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

  onNodesChange: (changes) =>
    set((s) => ({ nodes: applyNodeChanges(changes, s.nodes), dirty: true })),

  onEdgesChange: (changes) =>
    set((s) => ({ edges: applyEdgeChanges(changes, s.edges), dirty: true })),

  onConnect: (connection) => {
    get().commitHistory();
    set((s) => ({ edges: addEdge(connection, s.edges), dirty: true }));
  },

  addNode: (type, position, config = {}) => {
    get().commitHistory();
    const id = crypto.randomUUID();
    const node: FlowNode = {
      id,
      type: RF_NODE_TYPE,
      position,
      data: { nodeType: type, config },
    };
    set((s) => ({
      nodes: [...s.nodes, node],
      // El primer nodo `inicio` se marca como entrada automáticamente.
      entryNodeId:
        s.entryNodeId ?? (type === 'inicio' ? id : s.entryNodeId),
      dirty: true,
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
    }));
  },

  removeSelected: () => {
    const { selectedNodeIds } = get();
    if (selectedNodeIds.length === 0) return;
    get().commitHistory();
    const idSet = new Set(selectedNodeIds);
    set((s) => ({
      nodes: s.nodes.filter((n) => !idSet.has(n.id)),
      // Quitar edges colgantes de/hacia los nodos borrados.
      edges: s.edges.filter((e) => !idSet.has(e.source) && !idSet.has(e.target)),
      entryNodeId: idSet.has(s.entryNodeId ?? '') ? null : s.entryNodeId,
      selectedNodeIds: [],
      dirty: true,
    }));
  },

  setEntryNode: (id) => {
    get().commitHistory();
    set({ entryNodeId: id, dirty: true });
  },

  setSelectedNodeIds: (ids) => set({ selectedNodeIds: ids }),

  copySelected: () => {
    const { nodes, edges, selectedNodeIds } = get();
    if (selectedNodeIds.length === 0) return;
    const idSet = new Set(selectedNodeIds);
    set({
      clipboard: {
        nodes: nodes.filter((n) => idSet.has(n.id)).map((n) => ({ ...n, data: { ...n.data } })),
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
    // Reasignar ids nuevos y remapear los edges internos al pegar.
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
      };
    });
  },

  setViewport: (viewport) => set({ viewport }),
}));
