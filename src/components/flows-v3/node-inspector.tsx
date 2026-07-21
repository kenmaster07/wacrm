'use client';

/**
 * Inspector de nodo — panel lateral (Sheet) que edita la config del nodo
 * seleccionado, con un formulario por tipo (6 en esta fase). Cada cambio va
 * al store vía `updateNodeConfig` (que abre un paso de undo). Los `option_id`
 * del menú son ESTABLES: editar la etiqueta NUNCA cambia el id del puerto.
 */

import { Trash2 } from 'lucide-react';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { NODE_BLURB, NODE_LABEL, nodeColors } from '@/lib/flows-v3/node-catalog';
import { NODE_ICON } from './node-icons';
import { useFlowEditorStore, type FlowNode } from './use-flow-editor-store';
import type { FlowV3NodeType } from '@/lib/flows-v3/types';

interface MenuOption {
  option_id: string;
  label: string;
}

export function NodeInspector({
  nodeId,
  onClose,
}: {
  nodeId: string | null;
  onClose: () => void;
}) {
  const node = useFlowEditorStore((s) =>
    nodeId ? s.nodes.find((n) => n.id === nodeId) ?? null : null,
  );
  const entryNodeId = useFlowEditorStore((s) => s.entryNodeId);
  const updateNodeConfig = useFlowEditorStore((s) => s.updateNodeConfig);
  const pruneDanglingEdges = useFlowEditorStore((s) => s.pruneDanglingEdges);
  const setEntryNode = useFlowEditorStore((s) => s.setEntryNode);
  const removeNode = useFlowEditorStore((s) => s.removeNode);

  const open = !!node;

  const update = (patch: Record<string, unknown>) => {
    if (node) updateNodeConfig(node.id, patch);
  };

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 border-l border-border bg-popover p-0 sm:max-w-md"
      >
        {node && (
          <InspectorBody
            node={node}
            isEntry={entryNodeId === node.id}
            onUpdate={update}
            onPrune={pruneDanglingEdges}
            onSetEntry={() => setEntryNode(node.id)}
            onDelete={() => {
              removeNode(node.id);
              onClose();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function InspectorBody({
  node,
  isEntry,
  onUpdate,
  onPrune,
  onSetEntry,
  onDelete,
}: {
  node: FlowNode;
  isEntry: boolean;
  onUpdate: (patch: Record<string, unknown>) => void;
  onPrune: () => void;
  onSetEntry: () => void;
  onDelete: () => void;
}) {
  const type = node.data.nodeType;
  const c = nodeColors(type);
  const Icon = NODE_ICON[type];
  const canBeEntry = type === 'inicio';

  return (
    <>
      <SheetHeader className="flex-row items-center gap-3 space-y-0 border-b border-border px-5 py-4">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-lg"
          style={{ background: c.soft, color: c.solid }}
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-[11px] font-semibold uppercase tracking-wider">
            <span style={{ color: c.text }}>{NODE_LABEL[type]}</span>
            {isEntry && (
              <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-300">
                Entrada
              </span>
            )}
          </SheetTitle>
          <SheetDescription className="mt-0.5 text-xs text-muted-foreground">
            {NODE_BLURB[type] ?? 'Configura este nodo.'}
          </SheetDescription>
        </div>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <NodeForm type={type} config={node.data.config} onUpdate={onUpdate} onPrune={onPrune} />
      </div>

      <SheetFooter className="flex-row items-center justify-between gap-2 border-t border-border px-5 py-3">
        {canBeEntry && !isEntry ? (
          <Button variant="ghost" size="sm" onClick={onSetEntry}>
            Marcar como entrada
          </Button>
        ) : (
          <span />
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Eliminar nodo
        </Button>
      </SheetFooter>
    </>
  );
}

function NodeForm({
  type,
  config,
  onUpdate,
  onPrune,
}: {
  type: FlowV3NodeType;
  config: Record<string, unknown>;
  onUpdate: (patch: Record<string, unknown>) => void;
  onPrune: () => void;
}) {
  switch (type) {
    case 'inicio':
      return (
        <p className="text-xs text-muted-foreground">
          El nodo de Inicio es el punto de entrada del flujo. No tiene
          configuración; conéctalo al primer nodo que debe ejecutarse.
        </p>
      );

    case 'finalizar':
      return (
        <p className="text-xs text-muted-foreground">
          Nodo final. Cuando el flujo llega aquí, la ejecución termina. No
          requiere configuración.
        </p>
      );

    case 'contenido':
      return (
        <Field label="Mensaje que se envía al cliente">
          <Textarea
            value={(config.text as string) ?? ''}
            onChange={(e) => onUpdate({ text: e.target.value })}
            rows={4}
            placeholder="Escribe el mensaje…"
            className="bg-muted"
          />
        </Field>
      );

    case 'menu':
      return <MenuForm config={config} onUpdate={onUpdate} onPrune={onPrune} />;

    case 'espera':
      return <EsperaForm config={config} onUpdate={onUpdate} />;

    case 'condicion':
      return <CondicionForm config={config} onUpdate={onUpdate} />;

    default:
      return (
        <p className="text-xs text-muted-foreground">
          Este tipo de nodo se configura en una fase posterior.
        </p>
      );
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

// ---- Menú ----
function MenuForm({
  config,
  onUpdate,
  onPrune,
}: {
  config: Record<string, unknown>;
  onUpdate: (patch: Record<string, unknown>) => void;
  onPrune: () => void;
}) {
  const options: MenuOption[] = Array.isArray(config.options)
    ? (config.options as MenuOption[])
    : [];

  const setOptions = (next: MenuOption[]) => onUpdate({ options: next });

  const addOption = () => {
    const existing = new Set(options.map((o) => o.option_id));
    let n = options.length + 1;
    let id = `opcion_${n}`;
    while (existing.has(id)) {
      n += 1;
      id = `opcion_${n}`;
    }
    setOptions([...options, { option_id: id, label: `Opción ${n}` }]);
  };

  const updateLabel = (idx: number, label: string) => {
    // El option_id NO cambia al editar la etiqueta (puerto estable).
    setOptions(options.map((o, i) => (i === idx ? { ...o, label } : o)));
  };

  const removeOption = (idx: number) => {
    setOptions(options.filter((_, i) => i !== idx));
    // Limpia el edge del puerto borrado (tras el update de config).
    onPrune();
  };

  return (
    <>
      <Field label="Texto del menú">
        <Textarea
          value={(config.body_text as string) ?? ''}
          onChange={(e) => onUpdate({ body_text: e.target.value })}
          rows={3}
          placeholder="¿Cómo deseas continuar? Elige una opción:"
          className="bg-muted"
        />
      </Field>

      <div className="space-y-2">
        <Label className="text-xs text-muted-foreground">
          Opciones (cada una crea una salida propia)
        </Label>
        <div className="flex flex-col gap-2">
          {options.map((o, i) => (
            <div key={o.option_id} className="flex items-center gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded bg-muted text-[11px] font-medium text-muted-foreground">
                {i + 1}
              </span>
              <Input
                value={o.label}
                onChange={(e) => updateLabel(i, e.target.value)}
                placeholder="Etiqueta de la opción"
                className="bg-muted"
              />
              {options.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeOption(i)}
                  className="shrink-0 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  aria-label="Quitar opción"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={addOption}>
          Añadir opción
        </Button>
      </div>
    </>
  );
}

// ---- Espera ----
function EsperaForm({
  config,
  onUpdate,
}: {
  config: Record<string, unknown>;
  onUpdate: (patch: Record<string, unknown>) => void;
}) {
  const mode = config.wait_mode === 'reply' ? 'reply' : 'fixed';
  return (
    <>
      <Field label="Tipo de espera">
        <Select value={mode} onValueChange={(v) => onUpdate({ wait_mode: v })}>
          <SelectTrigger className="bg-muted">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fixed">Esperar un tiempo fijo</SelectItem>
            <SelectItem value="reply">Esperar la respuesta del cliente</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      {mode === 'fixed' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cantidad">
            <Input
              type="number"
              min={1}
              value={(config.wait_amount as number) ?? 1}
              onChange={(e) =>
                onUpdate({ wait_amount: Math.max(1, Number(e.target.value) || 0) })
              }
              className="bg-muted"
            />
          </Field>
          <Field label="Unidad">
            <Select
              value={(config.wait_unit as string) ?? 'minutes'}
              onValueChange={(v) => onUpdate({ wait_unit: v })}
            >
              <SelectTrigger className="bg-muted">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="minutes">Minutos</SelectItem>
                <SelectItem value="hours">Horas</SelectItem>
                <SelectItem value="days">Días</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      )}

      {mode === 'reply' && (
        <p className="text-xs text-muted-foreground">
          El flujo se detiene hasta que el cliente responda. Usa las salidas
          <strong className="text-foreground"> Respondió</strong> y
          <strong className="text-foreground"> Sin respuesta</strong> para
          ramificar.
        </p>
      )}
    </>
  );
}

// ---- Condición ----
function CondicionForm({
  config,
  onUpdate,
}: {
  config: Record<string, unknown>;
  onUpdate: (patch: Record<string, unknown>) => void;
}) {
  const subject = (config.subject as string) ?? 'var';
  const operator = (config.operator as string) ?? 'equals';
  const showValue = operator === 'equals' || operator === 'contains';

  return (
    <>
      <Field label="Comparar">
        <Select value={subject} onValueChange={(v) => onUpdate({ subject: v })}>
          <SelectTrigger className="bg-muted">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="var">Una variable capturada</SelectItem>
            <SelectItem value="tag">Una etiqueta del contacto</SelectItem>
            <SelectItem value="contact_field">Un campo del contacto</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <Field
        label={
          subject === 'var'
            ? 'Nombre de la variable'
            : subject === 'tag'
              ? 'Identificador de la etiqueta'
              : 'Campo del contacto'
        }
      >
        <Input
          value={(config.subject_key as string) ?? ''}
          onChange={(e) => onUpdate({ subject_key: e.target.value })}
          placeholder={subject === 'var' ? 'ej. correo' : ''}
          className="bg-muted font-mono text-xs"
        />
      </Field>

      <Field label="Operador">
        <Select value={operator} onValueChange={(v) => onUpdate({ operator: v })}>
          <SelectTrigger className="bg-muted">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="present">Está presente</SelectItem>
            <SelectItem value="absent">No está presente</SelectItem>
            <SelectItem value="equals">Es igual a</SelectItem>
            <SelectItem value="contains">Contiene</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      {showValue && (
        <Field label="Valor de comparación">
          <Input
            value={(config.value as string) ?? ''}
            onChange={(e) => onUpdate({ value: e.target.value })}
            className="bg-muted"
          />
        </Field>
      )}

      <p className="text-xs text-muted-foreground">
        Conecta la salida <strong className="text-foreground">Sí</strong> y la
        salida <strong className="text-foreground">No</strong> a los nodos
        correspondientes.
      </p>
    </>
  );
}
