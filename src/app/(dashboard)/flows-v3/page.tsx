'use client';

/**
 * Administración de Flujos v3 (fase del editor).
 *
 * Alcance de esta fase: crear un flujo y listar los existentes para abrir el
 * editor. La administración completa (KPIs, carpetas, filtros, plantillas,
 * duplicar/mover/compartir) es F5 — fuera de alcance aquí.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Loader2, Plus, Workflow, Pencil } from 'lucide-react';

import { isFlowsV3Enabled } from '@/lib/flows-v3/feature-flag';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface FlowV3ListItem {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'archived';
  updated_at: string;
}

const STATUS_LABEL: Record<FlowV3ListItem['status'], string> = {
  draft: 'Borrador',
  active: 'Activo',
  archived: 'Archivado',
};

export default function FlowsV3Page() {
  const router = useRouter();
  const [flows, setFlows] = useState<FlowV3ListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!isFlowsV3Enabled()) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/flows-v3');
        if (!res.ok) throw new Error(`Failed: ${res.status}`);
        const json = (await res.json()) as { flows: FlowV3ListItem[] };
        if (!cancelled) setFlows(json.flows ?? []);
      } catch (err) {
        console.error(err);
        if (!cancelled) toast.error('No se pudieron cargar los flujos.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreate() {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const res = await fetch('/api/flows-v3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `No se pudo crear (${res.status})`);
      }
      const json = (await res.json()) as { flow: FlowV3ListItem };
      router.push(`/flows-v3/${json.flow.id}/edit`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear el flujo.');
    } finally {
      setCreating(false);
    }
  }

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

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">Flujos</h1>
            <span className="inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
              v3
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Constructor visual de flujos de WhatsApp.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Crear flujo
        </Button>
      </header>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : flows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Workflow className="h-6 w-6 text-muted-foreground" />
          </div>
          <h2 className="mt-4 text-base font-medium text-foreground">
            Aún no hay flujos
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Crea tu primer flujo para abrir el editor visual.
          </p>
          <Button className="mt-5" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Crear flujo
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {flows.map((flow) => (
            <div
              key={flow.id}
              className="flex flex-col rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Workflow className="h-4 w-4 shrink-0 text-primary" />
                  <h3 className="truncate text-sm font-semibold text-foreground">
                    {flow.name}
                  </h3>
                </div>
                <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                  {STATUS_LABEL[flow.status]}
                </span>
              </div>
              <div className="mt-4 flex items-center justify-end border-t border-border pt-3">
                <Button
                  variant="ghost"
                  size="sm"
                  render={<Link href={`/flows-v3/${flow.id}/edit`} />}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>Crear un flujo nuevo</DialogTitle>
          </DialogHeader>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="ej. Menú de bienvenida"
            className="bg-muted"
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreate();
            }}
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={!newName.trim() || creating}>
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Crear y abrir editor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
