'use client';

/**
 * Shell del editor de Flujos v3 — canvas a pantalla completa (estilo n8n) con
 * la barra de herramientas y el panel de validación flotando encima, más el
 * inspector y los atajos de teclado. Orquesta el store (hidratación desde el
 * `draft_graph` cargado) y el autoguardado.
 *
 * El canvas es el fondo de toda la vista: se cancela el padding del <main>
 * del dashboard con márgenes negativos y se fija la altura a
 * `100vh - 3.5rem` (alto del header, `h-14`) — mismo patrón que el Inbox.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Loader2,
  Redo2,
  Save,
  Undo2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { FlowV3Graph, FlowV3Status } from '@/lib/flows-v3/types';
import { FlowCanvas } from './flow-canvas';
import { NodeLibrary } from './node-library';
import { NodeInspector } from './node-inspector';
import { ValidationPanel } from './validation-panel';
import { useFlowEditorStore } from './use-flow-editor-store';
import { useAutosaveDraft } from './use-autosave-draft';

const STATUS_LABEL: Record<FlowV3Status, string> = {
  draft: 'Borrador',
  active: 'Activo',
  archived: 'Archivado',
};

export interface EditorFlow {
  id: string;
  name: string;
  status: FlowV3Status;
  draft_graph: FlowV3Graph | null;
}

/** ¿El foco está en un campo de texto? (para no capturar atajos al escribir) */
function isTypingTarget(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    node.isContentEditable
  );
}

export function FlowEditorShell({ flow }: { flow: EditorFlow }) {
  const loadGraph = useFlowEditorStore((s) => s.loadGraph);
  const undo = useFlowEditorStore((s) => s.undo);
  const redo = useFlowEditorStore((s) => s.redo);
  const copySelected = useFlowEditorStore((s) => s.copySelected);
  const paste = useFlowEditorStore((s) => s.paste);
  const removeSelected = useFlowEditorStore((s) => s.removeSelected);
  const canUndo = useFlowEditorStore((s) => s.past.length > 0);
  const canRedo = useFlowEditorStore((s) => s.future.length > 0);
  const dirty = useFlowEditorStore((s) => s.dirty);

  const [inspectorNodeId, setInspectorNodeId] = useState<string | null>(null);
  const [name, setName] = useState(flow.name);

  const { saveState, saveNow } = useAutosaveDraft(flow.id);

  // Hidratar el store una sola vez con el borrador cargado.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    loadGraph(flow.draft_graph);
  }, [flow.draft_graph, loadGraph]);

  // Guardar el nombre (campo aparte del draft_graph) al terminar de editarlo.
  const saveName = useCallback(() => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === flow.name) return;
    void fetch(`/api/flows-v3/${flow.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmed }),
    });
  }, [name, flow.id, flow.name]);

  // Atajos de teclado globales del editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        copySelected();
      } else if (mod && e.key.toLowerCase() === 'v') {
        paste();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, copySelected, paste, removeSelected]);

  return (
    <div className="relative -m-4 h-[calc(100vh-3.5rem)] overflow-hidden sm:-m-6">
      {/* Canvas: fondo principal de toda la vista, sin marco ni padding. */}
      <div className="absolute inset-0">
        <FlowCanvas onEditNode={setInspectorNodeId} />
      </div>

      {/* Barra de herramientas flotante sobre el canvas */}
      <div className="absolute inset-x-0 top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border/60 bg-background/85 px-4 py-2.5 backdrop-blur">
        <Button variant="ghost" size="sm" render={<Link href="/flows-v3" />}>
          <ArrowLeft className="h-4 w-4" />
          Volver
        </Button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label="Nombre del flujo"
          spellCheck={false}
          className="min-w-[120px] max-w-[280px] rounded-md border border-transparent bg-transparent px-2 py-1 text-base font-semibold text-foreground outline-none transition-colors hover:bg-muted focus:border-primary"
        />
        <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {STATUS_LABEL[flow.status]}
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={undo}
            disabled={!canUndo}
            title="Deshacer (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={redo}
            disabled={!canRedo}
            title="Rehacer (Ctrl+Shift+Z)"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
          <span className="mx-1 h-5 w-px bg-border" />
          <NodeLibrary />
          <span className="mx-1 h-5 w-px bg-border" />
          <SaveIndicator dirty={dirty} saveState={saveState} />
          <Button size="sm" onClick={saveNow} disabled={!dirty && saveState !== 'error'}>
            <Save className="h-3.5 w-3.5" />
            Guardar
          </Button>
        </div>
      </div>

      {/* Validación: flotante sobre el canvas (colapsable), no reduce su alto.
          Centrada abajo para no chocar con los Controls (abajo-izquierda) ni
          el MiniMap (abajo-derecha) de React Flow. */}
      <div className="absolute bottom-4 left-1/2 z-10 w-[min(560px,calc(100%-11rem))] -translate-x-1/2">
        <ValidationPanel onFocusNode={setInspectorNodeId} />
      </div>

      <NodeInspector
        nodeId={inspectorNodeId}
        onClose={() => setInspectorNodeId(null)}
      />
    </div>
  );
}

function SaveIndicator({
  dirty,
  saveState,
}: {
  dirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
}) {
  if (saveState === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Guardando…
      </span>
    );
  }
  if (saveState === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-red-400">
        <CircleAlert className="h-3.5 w-3.5" />
        Error al guardar
      </span>
    );
  }
  if (dirty) {
    return (
      <span className={cn('text-xs text-amber-300')}>Cambios sin guardar</span>
    );
  }
  if (saveState === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
        <Check className="h-3.5 w-3.5" />
        Guardado
      </span>
    );
  }
  return null;
}
