'use client';

/**
 * Panel de validación en vivo (no bloqueante). Recalcula los issues cada vez
 * que cambia el grafo. Flota sobre el canvas como una píldora-resumen
 * colapsable: el detalle se expande hacia arriba sin empujar ni reducir el
 * canvas. Los issues con `node_id` son clicables → enfocan/abren ese nodo.
 */

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, CircleAlert, CircleCheck } from 'lucide-react';

import { cn } from '@/lib/utils';
import { validateFlowV3Graph } from '@/lib/flows-v3/validate';
import { useFlowEditorStore } from './use-flow-editor-store';

export function ValidationPanel({
  onFocusNode,
}: {
  onFocusNode?: (id: string) => void;
}) {
  const nodes = useFlowEditorStore((s) => s.nodes);
  const edges = useFlowEditorStore((s) => s.edges);
  const entryNodeId = useFlowEditorStore((s) => s.entryNodeId);

  const issues = useMemo(
    () =>
      validateFlowV3Graph({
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
      }),
    [nodes, edges, entryNodeId],
  );

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  const [open, setOpen] = useState(false);

  if (nodes.length === 0) {
    return (
      <div className="mx-auto w-fit rounded-full border border-border bg-background/90 px-4 py-2 text-xs text-muted-foreground shadow-lg backdrop-blur">
        Añade un nodo de <strong className="text-foreground">Inicio</strong> para
        empezar a construir el flujo.
      </div>
    );
  }

  if (issues.length === 0) {
    return (
      <div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-emerald-600/50 bg-background/90 px-4 py-2 text-xs font-medium text-emerald-300 shadow-lg backdrop-blur">
        <CircleCheck className="h-4 w-4 shrink-0" />
        Sin problemas detectados.
      </div>
    );
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border bg-background/95 shadow-lg backdrop-blur',
        errors.length > 0 ? 'border-red-500/40' : 'border-amber-500/40',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/40"
      >
        <CircleAlert
          className={cn('h-4 w-4', errors.length > 0 ? 'text-red-400' : 'text-amber-400')}
        />
        {errors.length} error{errors.length === 1 ? '' : 'es'}, {warnings.length}{' '}
        advertencia{warnings.length === 1 ? '' : 's'}
        {open ? (
          <ChevronDown className="ml-auto h-3.5 w-3.5" />
        ) : (
          <ChevronUp className="ml-auto h-3.5 w-3.5" />
        )}
      </button>
      {open && (
      <div className="flex max-h-48 flex-col gap-1 overflow-y-auto border-t border-border/60 p-2">
        {issues.map((issue, i) => {
          const tone =
            issue.severity === 'error' ? 'text-red-300' : 'text-amber-300';
          const clickable = !!issue.node_id && !!onFocusNode;
          const content = (
            <>
              <CircleAlert
                className={cn(
                  'mt-0.5 h-3 w-3 shrink-0',
                  issue.severity === 'error' ? 'text-red-400' : 'text-amber-400',
                )}
              />
              <span className="min-w-0 flex-1">{issue.message}</span>
            </>
          );
          return clickable ? (
            <button
              key={i}
              type="button"
              onClick={() => onFocusNode!(issue.node_id!)}
              className={cn(
                'flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-muted/60',
                tone,
              )}
            >
              {content}
            </button>
          ) : (
            <div
              key={i}
              className={cn('flex items-start gap-2 rounded-md px-2 py-1 text-xs', tone)}
            >
              {content}
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
