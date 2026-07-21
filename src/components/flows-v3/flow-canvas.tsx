'use client';

/**
 * Canvas v3 — editor visual con @xyflow/react ligado al store zustand.
 *
 * Renderiza cada nodo con su color/icono y un puerto de salida por cada
 * salida tipada (menú → uno por opción; condición → sí/no; espera-respuesta →
 * respondió/sin respuesta). Un arrastre genera UN solo paso de undo
 * (`onNodeDragStart` → commitHistory). El viewport se persiste solo en
 * movimientos del usuario (`onMoveEnd` con evento real), no en el `fitView`
 * programático — y se restaura desde el grafo guardado (`defaultViewport`).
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
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { cn } from '@/lib/utils';
import {
  NODE_LABEL,
  acceptsInput,
  nodeColors,
  outputPorts,
  summarize,
} from '@/lib/flows-v3/node-catalog';
import { NODE_ICON } from './node-icons';
import {
  useFlowEditorStore,
  type FlowNode,
  type FlowNodeData,
} from './use-flow-editor-store';

function portColor(kind: string | undefined, fallback: string): string {
  switch (kind) {
    case 'success':
      return 'oklch(0.62 0.13 162)';
    case 'error':
      return 'oklch(0.6 0.2 20)';
    case 'warning':
      return 'oklch(0.72 0.15 65)';
    default:
      return fallback;
  }
}

function FlowNodeCard({ id, data, selected }: NodeProps<FlowNode>) {
  const d = data as FlowNodeData;
  const entryNodeId = useFlowEditorStore((s) => s.entryNodeId);
  const isEntry = entryNodeId === id;
  const c = nodeColors(d.nodeType);
  const Icon = NODE_ICON[d.nodeType];
  const summary = summarize({ id, type: d.nodeType, config: d.config });
  const ports = outputPorts({ id, type: d.nodeType, config: d.config });
  const hasInput = acceptsInput(d.nodeType);
  const isMultiPort = ports.length > 1;

  return (
    <div
      style={
        {
          borderColor: selected ? c.solid : undefined,
          boxShadow: selected ? `0 0 0 1px ${c.solid}` : undefined,
        } as React.CSSProperties
      }
      className={cn(
        'relative min-w-[200px] max-w-[260px] rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors',
        selected ? 'border-[color:var(--primary)]' : 'border-border',
      )}
    >
      {hasInput && (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-border !bg-card"
          style={{ borderColor: c.ring }}
        />
      )}

      <div className="flex items-center gap-2">
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-md"
          style={{ background: c.soft, color: c.solid }}
        >
          <Icon size={14} />
        </span>
        <span
          className="truncate text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: c.text }}
        >
          {NODE_LABEL[d.nodeType]}
        </span>
        {isEntry && (
          <span className="ml-auto rounded border border-emerald-600/40 bg-emerald-500/10 px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wider text-emerald-300">
            Entrada
          </span>
        )}
      </div>

      {summary && (
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {summary}
        </p>
      )}

      {/* Puerto único: handle flotante a la derecha. */}
      {!isMultiPort && ports.length === 1 && (
        <Handle
          type="source"
          id={ports[0].id}
          position={Position.Right}
          className="!size-2.5 !border-2 !bg-card"
          style={{ borderColor: c.solid }}
        />
      )}

      {/* Múltiples puertos: una fila por salida, con su handle y etiqueta. */}
      {isMultiPort && (
        <div className="mt-2.5 flex flex-col gap-1 border-t border-border pt-2.5">
          {ports.map((p) => (
            <div
              key={p.id}
              className="relative flex items-center justify-between gap-2 rounded px-1 py-0.5 text-[11px] text-muted-foreground"
            >
              <span className="truncate" title={p.label}>
                {p.label}
              </span>
              <Handle
                type="source"
                id={p.id}
                position={Position.Right}
                className="!relative !right-auto !top-auto !size-2.5 !translate-x-[14px] !transform-none !border-2 !bg-card"
                style={{ borderColor: portColor(p.kind, c.solid) }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const NODE_TYPES = { flowNode: FlowNodeCard };

function FlowCanvasInner({ onEditNode }: { onEditNode: (id: string) => void }) {
  const nodes = useFlowEditorStore((s) => s.nodes);
  const edges = useFlowEditorStore((s) => s.edges);
  const viewport = useFlowEditorStore((s) => s.viewport);
  const onNodesChange = useFlowEditorStore((s) => s.onNodesChange);
  const onEdgesChange = useFlowEditorStore((s) => s.onEdgesChange);
  const onConnect = useFlowEditorStore((s) => s.onConnect);
  const commitHistory = useFlowEditorStore((s) => s.commitHistory);
  const setSelectedNodeIds = useFlowEditorStore((s) => s.setSelectedNodeIds);
  const setViewport = useFlowEditorStore((s) => s.setViewport);

  const onSelectionChange = useCallback(
    ({ nodes: selected }: { nodes: FlowNode[] }) => {
      setSelectedNodeIds(selected.map((n) => n.id));
    },
    [setSelectedNodeIds],
  );

  // Un snapshot de historial por arrastre (no por frame).
  const onNodeDragStart = useCallback(() => {
    commitHistory();
  }, [commitHistory]);

  const onNodeDoubleClick = useCallback(
    (_e: React.MouseEvent, node: FlowNode) => {
      onEditNode(node.id);
    },
    [onEditNode],
  );

  // Solo persistir el viewport en movimientos DEL USUARIO. El `fitView`
  // programático llega con event nulo → se ignora (evita marcar dirty al cargar).
  const onMoveEnd = useCallback(
    (event: MouseEvent | TouchEvent | null, vp: Viewport) => {
      if (event) setViewport(vp);
    },
    [setViewport],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      defaultViewport={viewport}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onSelectionChange={onSelectionChange}
      onNodeDragStart={onNodeDragStart}
      onNodeDoubleClick={onNodeDoubleClick}
      onMoveEnd={onMoveEnd}
      // El borrado por teclado lo maneja el shell (removeSelected) para limpiar
      // edges y actualizar el historial; desactivamos el borrado nativo.
      deleteKeyCode={null}
      minZoom={0.2}
      maxZoom={1.5}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--border)" />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeStrokeWidth={0}
        nodeBorderRadius={3}
        nodeColor={(n) =>
          nodeColors((n.data as FlowNodeData).nodeType).solid
        }
      />
    </ReactFlow>
  );
}

export function FlowCanvas({ onEditNode }: { onEditNode: (id: string) => void }) {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner onEditNode={onEditNode} />
    </ReactFlowProvider>
  );
}
