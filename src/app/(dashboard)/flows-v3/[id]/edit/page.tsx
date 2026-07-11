'use client';

/**
 * Editor de Flujos v3 (andamiaje F0).
 *
 * Monta el canvas ligado al store y una barra superior mínima para PROBAR el
 * andamiaje: añadir nodos, deshacer/rehacer, copiar/pegar. En F0 NO persiste
 * (las rutas API `/api/flows-v3/*` y el autoguardado llegan en F1). El diseño
 * completo de la barra (Volver, nombre editable, estado, Simular, Publicar,
 * Guardar) y la librería/inspector/simulador llegan en F1+.
 */

import Link from 'next/link';
import { ArrowLeft, Plus, Redo2, Undo2, Copy, ClipboardPaste, Trash2 } from 'lucide-react';

import { isFlowsV3Enabled } from '@/lib/flows-v3/feature-flag';
import { Button } from '@/components/ui/button';
import { FlowCanvas } from '@/components/flows-v3/flow-canvas';
import { useFlowEditorStore } from '@/components/flows-v3/use-flow-editor-store';
import type { FlowV3NodeType } from '@/lib/flows-v3/types';

const QUICK_ADD: { type: FlowV3NodeType; label: string }[] = [
  { type: 'inicio', label: 'Inicio' },
  { type: 'contenido', label: 'Contenido' },
  { type: 'menu', label: 'Menú' },
  { type: 'finalizar', label: 'Finalizar' },
];

export default function FlowV3EditorPage() {
  const addNode = useFlowEditorStore((s) => s.addNode);
  const undo = useFlowEditorStore((s) => s.undo);
  const redo = useFlowEditorStore((s) => s.redo);
  const copySelected = useFlowEditorStore((s) => s.copySelected);
  const paste = useFlowEditorStore((s) => s.paste);
  const removeSelected = useFlowEditorStore((s) => s.removeSelected);
  const nodeCount = useFlowEditorStore((s) => s.nodes.length);

  if (!isFlowsV3Enabled()) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          El módulo Flujos v3 no está habilitado en este entorno.
        </p>
        <Link href="/flows" className="text-sm text-primary hover:opacity-80">
          ← Ir a Flujos
        </Link>
      </div>
    );
  }

  const handleAdd = (type: FlowV3NodeType) => {
    // Posición escalonada para que los nodos nuevos no se apilen.
    addNode(type, { x: 80 + nodeCount * 40, y: 80 + nodeCount * 30 });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Barra superior mínima (provisional F0) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <Button variant="ghost" size="sm" render={<Link href="/flows-v3" />}>
          <ArrowLeft className="h-4 w-4" />
          Volver
        </Button>
        <span className="mx-1 text-sm font-semibold text-foreground">
          Editor de prueba
        </span>
        <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
          v3 · andamiaje
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {QUICK_ADD.map((n) => (
            <Button key={n.type} variant="outline" size="sm" onClick={() => handleAdd(n.type)}>
              <Plus className="h-3.5 w-3.5" />
              {n.label}
            </Button>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          <Button variant="ghost" size="icon-sm" onClick={undo} title="Deshacer">
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={redo} title="Rehacer">
            <Redo2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={copySelected} title="Copiar selección">
            <Copy className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => paste()} title="Pegar">
            <ClipboardPaste className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={removeSelected}
            title="Eliminar selección"
            className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Lienzo */}
      <div className="relative min-h-0 flex-1">
        <FlowCanvas />
      </div>
    </div>
  );
}
