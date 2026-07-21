'use client';

/**
 * Librería de nodos — botón "Añadir nodo" con un menú agrupado por categoría.
 *
 * Coloca el nuevo nodo dentro del área visible, calculado de forma pura desde
 * el viewport guardado en el store (sin depender de dimensiones de pantalla):
 * un punto de pantalla fijo cerca del borde superior-izquierdo se convierte a
 * coordenadas de flujo, con un escalonado por número de nodos para que varias
 * inserciones seguidas no se apilen exactamente.
 *
 * IMPORTANTE (Base UI): los grupos usan `DropdownMenuGroup`, no un `<div>` —
 * `DropdownMenuLabel` requiere el contexto de grupo.
 */

import { Plus } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { LIBRARY_GROUPS, NODE_BLURB, NODE_LABEL, nodeColors } from '@/lib/flows-v3/node-catalog';
import { NODE_ICON } from './node-icons';
import { useFlowEditorStore } from './use-flow-editor-store';
import type { FlowV3NodeType } from '@/lib/flows-v3/types';

export function NodeLibrary() {
  const addNode = useFlowEditorStore((s) => s.addNode);

  const handleAdd = (type: FlowV3NodeType) => {
    const { viewport, nodes } = useFlowEditorStore.getState();
    const { x, y, zoom } = viewport;
    // Punto de pantalla cerca del borde superior-izquierdo del lienzo.
    const screenX = 160;
    const screenY = 130;
    const cascade = (nodes.length % 6) * 36;
    const flowX = (screenX - x) / zoom + cascade;
    const flowY = (screenY - y) / zoom + cascade;
    addNode(type, { x: flowX, y: flowY });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        aria-label="Añadir nodo"
      >
        <Plus className="h-3.5 w-3.5" />
        Añadir nodo
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[260px] border-border bg-popover p-1.5">
        {LIBRARY_GROUPS.map((group, i) => (
          <DropdownMenuGroup key={group.category}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.label}
            </DropdownMenuLabel>
            {group.types.map((type) => {
              const Icon = NODE_ICON[type];
              const c = nodeColors(type);
              return (
                <DropdownMenuItem
                  key={type}
                  onClick={() => handleAdd(type)}
                  className="gap-3 py-2"
                >
                  <span
                    className={cn('flex size-7 shrink-0 items-center justify-center rounded-md')}
                    style={{ background: c.soft, color: c.solid }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="flex flex-col">
                    <span className="text-[13px] font-semibold text-popover-foreground">
                      {NODE_LABEL[type]}
                    </span>
                    {NODE_BLURB[type] && (
                      <span className="text-[11.5px] text-muted-foreground">
                        {NODE_BLURB[type]}
                      </span>
                    )}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
