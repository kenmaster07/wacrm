"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Workflow,
  Plus,
  Trash2,
  Pencil,
  Loader2,
  MessageSquare,
  PlayCircle,
  PauseCircle,
  Archive,
  HelpCircle,
  UserPlus,
  FileText,
  MoreVertical,
  Copy,
  Download,
  ArchiveRestore,
  FolderInput,
} from "lucide-react";

import { useCan } from "@/hooks/use-can";
import { Button } from "@/components/ui/button";
import { GatedButton } from "@/components/ui/gated-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Flows list page.
 *
 * Open to every authenticated user. Flows is in soft-GA — the "Beta"
 * chip in the header is the only remaining signal that the surface
 * is new. The previous per-account beta gate was removed in PR #134.
 */

interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: { keywords?: string[] } | Record<string, unknown>;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

const STATUS_LABELS: Record<FlowRow["status"], string> = {
  draft: "Borrador",
  active: "Activo",
  archived: "Archivado",
};

const STATUS_COLORS: Record<FlowRow["status"], string> = {
  draft: "border-border bg-muted text-muted-foreground",
  active: "border-emerald-600/40 bg-emerald-500/10 text-emerald-300",
  archived: "border-border bg-muted/50 text-muted-foreground",
};

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: string;
  node_count: number;
}

const TEMPLATE_ICONS = {
  MessageSquare,
  HelpCircle,
  UserPlus,
} as const;

export default function FlowsPage() {
  const router = useRouter();
  const canCreate = useCan("send-messages");
  const [flows, setFlows] = useState<FlowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [editingFlow, setEditingFlow] = useState<FlowRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<FlowRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyFlowId, setBusyFlowId] = useState<string | null>(null);

  const loadFlows = useCallback(async (cancelled?: () => boolean) => {
    try {
      const [flowsRes, tmplRes] = await Promise.all([
        fetch("/api/flows"),
        fetch("/api/flows/templates"),
      ]);
      if (!flowsRes.ok) {
        throw new Error(`Failed to load flows: ${flowsRes.status}`);
      }
      const flowsJson = (await flowsRes.json()) as { flows: FlowRow[] };
      if (!cancelled?.()) setFlows(flowsJson.flows ?? []);
      // Templates endpoint is forward-looking — if it 404s on an
      // older deployment, gracefully fall through.
      if (tmplRes.ok) {
        const tmplJson = (await tmplRes.json()) as {
          templates: TemplateSummary[];
        };
        if (!cancelled?.()) setTemplates(tmplJson.templates ?? []);
      }
    } catch (err) {
      if (!cancelled?.()) {
        console.error(err);
        toast.error("No se pudieron cargar los flujos.");
      }
    } finally {
      if (!cancelled?.()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadFlows(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadFlows]);

  function openEditDialog(flow: FlowRow) {
    setEditingFlow(flow);
    setEditName(flow.name);
    setEditDescription(flow.description ?? "");
  }

  async function handleCreate() {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          trigger_type: "keyword",
          trigger_config: { keywords: [] },
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `No se pudo crear el flujo (${res.status})`);
      }
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      setNewName("");
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "No se pudo crear el flujo.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleUseTemplate(slug: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template_slug: slug }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Clone failed: ${res.status}`);
      }
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo duplicar";
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }

  async function handleUpdateMeta() {
    if (!editingFlow || !editName.trim()) return;
    setUpdatingMeta(true);
    try {
      const res = await fetch(`/api/flows/${editingFlow.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim() || null,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Update failed: ${res.status}`);
      }
      const json = (await res.json()) as { flow: FlowRow };
      setFlows((prev) =>
        prev.map((flow) => (flow.id === editingFlow.id ? json.flow : flow)),
      );
      setEditingFlow(null);
      toast.success("Flujo actualizado.");
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "No se pudo actualizar el flujo.",
      );
    } finally {
      setUpdatingMeta(false);
    }
  }

  async function handleDuplicate(flow: FlowRow) {
    setBusyFlowId(flow.id);
    try {
      const res = await fetch(`/api/flows/${flow.id}/duplicate`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Duplicate failed: ${res.status}`);
      }
      toast.success("Flujo duplicado.");
      await loadFlows();
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "No se pudo duplicar.");
    } finally {
      setBusyFlowId(null);
    }
  }

  async function handleExport(flow: FlowRow) {
    setBusyFlowId(flow.id);
    try {
      const res = await fetch(`/api/flows/${flow.id}/export`);
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Export failed: ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slugifyFilename(flow.name)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("JSON exportado.");
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "No se pudo exportar.");
    } finally {
      setBusyFlowId(null);
    }
  }

  async function handleArchiveToggle(flow: FlowRow) {
    const nextStatus = flow.status === "archived" ? "draft" : "archived";
    setBusyFlowId(flow.id);
    try {
      const res = await fetch(`/api/flows/${flow.id}/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Status update failed: ${res.status}`);
      }
      const json = (await res.json()) as { flow: FlowRow };
      setFlows((prev) =>
        prev.map((item) => (item.id === flow.id ? json.flow : item)),
      );
      toast.success(
        nextStatus === "archived" ? "Flujo archivado." : "Flujo restaurado.",
      );
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "No se pudo actualizar el estado.",
      );
    } finally {
      setBusyFlowId(null);
    }
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/flows/${pendingDelete.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
      setFlows((prev) => prev.filter((flow) => flow.id !== pendingDelete.id));
      setPendingDelete(null);
      toast.success("Flujo eliminado.");
    } catch (err) {
      console.error(err);
      toast.error("No se pudo eliminar el flujo.");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">Flujos</h1>
            <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
              Beta
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Crea conversaciones de WhatsApp con ramificaciones y botones. Útil
            para menús, preguntas frecuentes y filtrado antes de pasar a un agente humano.
          </p>
        </div>
        <GatedButton
          canAct={canCreate}
          gateReason="crear flujos"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          Nuevo flujo
        </GatedButton>
      </header>

      {flows.length === 0 ? (
        <EmptyState
          onCreate={() => setCreateOpen(true)}
          canCreate={canCreate}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {flows.map((flow) => (
            <FlowCard
              key={flow.id}
              flow={flow}
              onEdit={() => router.push(`/flows/${flow.id}`)}
              onRename={() => openEditDialog(flow)}
              onDuplicate={() => void handleDuplicate(flow)}
              onExport={() => void handleExport(flow)}
              onArchiveToggle={() => void handleArchiveToggle(flow)}
              onMoveToFolder={() =>
                toast.info("Carpetas requiere una migración de base de datos.")
              }
              onDelete={() => setPendingDelete(flow)}
              busy={busyFlowId === flow.id}
            />
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        {/* `sm:max-w-4xl` not `max-w-4xl` — shadcn's DialogContent has
            `sm:max-w-sm` baked into its default classes. Without the
            sm: prefix our override applies at base only and the
            sm-scoped 384px wins at every real desktop breakpoint. */}
        <DialogContent className="sm:max-w-4xl bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>Crear un flujo nuevo</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Empieza desde una plantilla o crea uno desde cero.
            </DialogDescription>
          </DialogHeader>

          {templates.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Empezar desde una plantilla
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {templates.map((t) => {
                  const Icon = TEMPLATE_ICONS[t.icon] ?? FileText;
                  return (
                    <button
                      key={t.slug}
                      type="button"
                      onClick={() => handleUseTemplate(t.slug)}
                      disabled={creating}
                      className="flex flex-col gap-2.5 rounded-lg border border-border bg-background p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted disabled:opacity-50"
                    >
                      <Icon className="h-5 w-5 text-primary" />
                      <span className="text-sm font-semibold text-popover-foreground">
                        {t.name}
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {t.description}
                      </span>
                      <span className="mt-auto border-t border-border pt-2 text-[11px] text-muted-foreground">
                        {t.node_count} {t.node_count === 1 ? "nodo" : "nodos"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              O empieza en blanco
            </p>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="ej. Menú de bienvenida"
              className="bg-muted"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
            />
          </div>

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
              Crear flujo en blanco
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editingFlow}
        onOpenChange={(open) => {
          if (!open) setEditingFlow(null);
        }}
      >
        <DialogContent className="bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>Editar flujo</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Cambia el nombre y la descripcion interna del flujo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Nombre del flujo"
              className="bg-muted"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleUpdateMeta();
              }}
            />
            <Input
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              placeholder="Descripcion interna"
              className="bg-muted"
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setEditingFlow(null)}
              disabled={updatingMeta}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void handleUpdateMeta()}
              disabled={!editName.trim() || updatingMeta}
            >
              {updatingMeta && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!pendingDelete}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent className="bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>Eliminar flujo</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Esto eliminara permanentemente &quot;{pendingDelete?.name}&quot; y sus
              nodos. Las ejecuciones activas terminaran de inmediato.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EmptyState({
  onCreate,
  canCreate,
}: {
  onCreate: () => void;
  canCreate: boolean;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
        <Workflow className="h-6 w-6 text-muted-foreground" />
      </div>
      <h2 className="mt-4 text-base font-medium text-foreground">
        Aún no hay flujos
      </h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        Crea tu primera conversación — un menú de bienvenida, una consulta de pedidos, un bot
        de preguntas frecuentes. Los clientes tocan botones; el bot los dirige a la respuesta
        correcta (o al agente correcto).
      </p>
      <GatedButton
        canAct={canCreate}
        gateReason="crear flujos"
        onClick={onCreate}
        className="mt-5"
      >
        <Plus className="h-4 w-4" />
        Crea tu primer flujo
      </GatedButton>
    </div>
  );
}

function FlowCard({
  flow,
  onEdit,
  onRename,
  onDuplicate,
  onExport,
  onArchiveToggle,
  onMoveToFolder,
  onDelete,
  busy,
}: {
  flow: FlowRow;
  onEdit: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onArchiveToggle: () => void;
  onMoveToFolder: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const triggerSummary = describeTrigger(flow);
  const StatusIcon =
    flow.status === "active"
      ? PlayCircle
      : flow.status === "archived"
        ? Archive
        : PauseCircle;
  return (
    <div className="flex flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:border-border">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Workflow className="h-4 w-4 shrink-0 text-primary" />
          <h3 className="truncate text-sm font-semibold text-foreground">
            {flow.name}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant="outline"
            className={cn(
              "shrink-0 gap-1 text-[10px]",
              STATUS_COLORS[flow.status],
            )}
          >
            <StatusIcon className="h-3 w-3" />
            {STATUS_LABELS[flow.status]}
          </Badge>
          <DropdownMenu>
            <DropdownMenuTrigger
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              disabled={busy}
              aria-label={`Acciones de ${flow.name}`}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MoreVertical className="h-4 w-4" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={onEdit}>
                <Pencil className="h-4 w-4" />
                Abrir editor
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRename}>
                <Pencil className="h-4 w-4" />
                Editar nombre
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onMoveToFolder}>
                <FolderInput className="h-4 w-4" />
                Mover a carpeta
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onDuplicate}>
                <Copy className="h-4 w-4" />
                Duplicar flujo
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExport}>
                <Download className="h-4 w-4" />
                Exportar JSON
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onArchiveToggle}>
                {flow.status === "archived" ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
                {flow.status === "archived" ? "Restaurar" : "Archivar"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={onDelete}
                className="text-red-400 focus:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
                Eliminar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
        {flow.description || triggerSummary}
      </p>

      <div className="mt-4 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <MessageSquare className="h-3 w-3" />
          {flow.execution_count} {flow.execution_count === 1 ? "ejecución" : "ejecuciones"}
        </span>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button variant="ghost" size="sm" onClick={onEdit} disabled={busy}>
          <Pencil className="h-3.5 w-3.5" />
          Editar
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onDuplicate}
          disabled={busy}
        >
          <Copy className="h-3.5 w-3.5" />
          Duplicar
        </Button>
      </div>
    </div>
  );
}

function slugifyFilename(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "flujo"
  );
}

function describeTrigger(flow: FlowRow): string {
  if (flow.trigger_type === "keyword") {
    const keywords = Array.isArray(flow.trigger_config.keywords)
      ? (flow.trigger_config.keywords as string[])
      : [];
    if (keywords.length === 0) return "Se activa por palabra clave (sin definir)";
    return `Se activa con: ${keywords.join(", ")}`;
  }
  if (flow.trigger_type === "first_inbound_message") {
    return "Se activa con el primer mensaje entrante de un contacto";
  }
  return "Activación manual";
}
