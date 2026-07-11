'use client';

/**
 * Canvas v3 (andamiaje F0).
 *
 * React Flow ligado al store zustand (`useFlowEditorStore`). En F0 renderiza
 * el grafo con un nodo custom mínimo + fondo/controles/minimap; los renderers
 * ricos por tipo, la librería lateral, el inspector y el simulador llegan en
 * F1+. El estado de EJECUCIÓN nunca toca este componente.
 */

import { useCallback } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { cn } from '@/lib/utils';
import {
  useFlowEditorStore,
  type FlowNode,
  type FlowNodeData,
} from './use-flow-editor-store';

// Etiquetas legibles por tipo (provisional; en F1 se centraliza con iconos/colores).
const NODE_LABEL: Record<string, string> = {
  inicio: 'Inicio',
  contenido: 'Contenido',
  menu: 'Menú',
  espera: 'Espera',
  finalizar: 'Finalizar',
  condicion: 'Condición',
  set_variable: 'Asignar variable',
  etiqueta: 'Etiqueta',
  actualizar_contacto: 'Actualizar contacto',
  notificacion: 'Notificación',
  http: 'Petición HTTP',
  agente_ia: 'Agente IA',
  agente_ventas: 'Agente de ventas',
  consulta_rag: 'Consulta RAG',
  pase_humano: 'Pase a humano',
  validacion_pago: 'Validación de pago',
  remarketing: 'Remarketing',
  entrega: 'Entrega de producto',
  google_sheets: 'Google Sheets',
};

function FlowNodeCard({ data, selected }: NodeProps<FlowNode>) {
  const d = data as FlowNodeData;
  const isEntry = d.nodeType === 'inicio';
  const isTerminal = d.nodeType === 'finalizar' || d.nodeType === 'pase_humano';
  return (
    <div
      className={cn(
        'min-w-[180px] rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors',
        selected ? 'border-primary' : 'border-border',
      )}
    >
      {!isEntry && (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-border !bg-card"
        />
      )}
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {NODE_LABEL[d.nodeType] ?? d.nodeType}
      </div>
      {!isTerminal && (
        <Handle
          type="source"
          position={Position.Right}
          className="!size-2.5 !border-2 !border-primary/60 !bg-card"
        />
      )}
    </div>
  );
}

const NODE_TYPES = { flowNode: FlowNodeCard };

function FlowCanvasInner() {
  const nodes = useFlowEditorStore((s) => s.nodes);
  const edges = useFlowEditorStore((s) => s.edges);
  const onNodesChange = useFlowEditorStore((s) => s.onNodesChange);
  const onEdgesChange = useFlowEditorStore((s) => s.onEdgesChange);
  const onConnect = useFlowEditorStore((s) => s.onConnect);
  const setSelectedNodeIds = useFlowEditorStore((s) => s.setSelectedNodeIds);

  const onSelectionChange = useCallback(
    ({ nodes: selected }: { nodes: FlowNode[] }) => {
      setSelectedNodeIds(selected.map((n) => n.id));
    },
    [setSelectedNodeIds],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onSelectionChange={onSelectionChange}
      deleteKeyCode={['Backspace', 'Delete']}
      fitView
      proOptions={{ hideAttribution: true }}
      minZoom={0.2}
      maxZoom={1.5}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--border)" />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={0} nodeBorderRadius={3} />
    </ReactFlow>
  );
}

export function FlowCanvas() {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner />
    </ReactFlowProvider>
  );
}
