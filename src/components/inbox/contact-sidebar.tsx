"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  Plus,
  Zap,
  Send,
  Loader2,
  Link2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { toast } from "sonner";
import { RegisterPaymentModal } from "@/components/payments/register-payment-modal";

interface ContactSidebarProps {
  contact: Contact | null;
}

interface SelectableFlow {
  id: string;
  name: string;
}

interface ActiveRunInfo {
  flow_id: string;
  flow_name: string;
}

interface QuickReply {
  id: string;
  label: string;
  messageType: "text" | "image" | "video" | "document" | "audio";
  contentText?: string;
  mediaUrl?: string;
}

// Content node types that get projected as quick replies — any node
// with a customer-facing message is fair game, no separate config.
const QUICK_REPLY_NODE_TYPES = ["send_message", "send_media"];

export function ContactSidebar({ contact }: ContactSidebarProps) {
  const { accountId } = useAuth();
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  // Automations — "Seleccionar Flujo" (ChatPro Video 4 parity).
  const [activeFlows, setActiveFlows] = useState<SelectableFlow[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState("");
  const [activeRun, setActiveRun] = useState<ActiveRunInfo | null>(null);
  const [triggering, setTriggering] = useState(false);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);

  // "Registrar Pago" modal (Video 5).
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, tags, active flows, and this contact's
    // active run in parallel.
    const [dealsRes, notesRes, tagsRes, flowsRes, runRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
      supabase
        .from("flows")
        .select("id, name")
        .eq("status", "active")
        .order("name"),
      supabase
        .from("flow_runs")
        .select("flow_id, flow:flows(name)")
        .eq("contact_id", contact.id)
        .eq("status", "active")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
    if (flowsRes.data) setActiveFlows(flowsRes.data);

    const run = runRes.data as
      | { flow_id: string; flow: { name: string } | { name: string }[] | null }
      | null;
    if (run) {
      const flowName = Array.isArray(run.flow) ? run.flow[0]?.name : run.flow?.name;
      setActiveRun({ flow_id: run.flow_id, flow_name: flowName ?? "Flujo" });
    } else {
      setActiveRun(null);
      setQuickReplies([]);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  // Quick replies — projected from the active run's flow content
  // nodes. Reloads whenever the linked flow changes.
  useEffect(() => {
    if (!activeRun) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("flow_nodes")
        .select("id, node_key, node_type, config")
        .eq("flow_id", activeRun.flow_id)
        .in("node_type", QUICK_REPLY_NODE_TYPES);
      if (cancelled || !data) return;

      const replies: QuickReply[] = data.map((node) => {
        const cfg = node.config as Record<string, unknown>;
        if (node.node_type === "send_media") {
          const caption = typeof cfg.caption === "string" ? cfg.caption : "";
          return {
            id: node.id,
            label: caption || `Media (${cfg.media_type ?? "archivo"})`,
            messageType: (cfg.media_type as QuickReply["messageType"]) ?? "document",
            mediaUrl: typeof cfg.media_url === "string" ? cfg.media_url : undefined,
            contentText: caption || undefined,
          };
        }
        const text = typeof cfg.text === "string" ? cfg.text : "";
        return {
          id: node.id,
          label: text.slice(0, 60) || node.node_key,
          messageType: "text",
          contentText: text,
        };
      });
      setQuickReplies(replies);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeRun]);

  const handleTriggerFlow = useCallback(async () => {
    if (!contact || !selectedFlowId) return;
    setTriggering(true);
    try {
      const res = await fetch(`/api/flows/${selectedFlowId}/trigger`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact_id: contact.id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? "No se pudo lanzar el flujo");
        return;
      }
      toast.success("Flujo lanzado");
      await fetchContactData();
    } catch {
      toast.error("No se pudo lanzar el flujo");
    } finally {
      setTriggering(false);
    }
  }, [contact, selectedFlowId, fetchContactData]);

  const handleSendQuickReply = useCallback(
    async (reply: QuickReply) => {
      if (!contact) return;
      setSendingReplyId(reply.id);
      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contact_id: contact.id,
            message_type: reply.messageType,
            content_text: reply.contentText,
            media_url: reply.mediaUrl,
          }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(payload?.error ?? "No se pudo enviar el mensaje");
          return;
        }
        toast.success("Mensaje enviado");
      } catch {
        toast.error("No se pudo enviar el mensaje");
      } finally {
        setSendingReplyId(null);
      }
    },
    [contact],
  );

  const handleCopyPhone = useCallback(async () => {
    if (!contact?.phone) return;
    await navigator.clipboard.writeText(contact.phone);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
    }
    setAddingNote(false);
  }, [contact, newNote, accountId]);

  if (!contact) {
    return (
      <div className="flex h-full w-70 items-center justify-center border-l border-border bg-card">
        <p className="text-sm text-muted-foreground">Selecciona una conversación</p>
      </div>
    );
  }

  const displayName = contact.name || contact.phone;
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex h-full w-70 flex-col border-l border-border bg-card">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-semibold text-foreground">
              {contact.avatar_url ? (
                <img
                  src={contact.avatar_url}
                  alt={displayName}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-xs text-muted-foreground">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              <Phone className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 text-left">{contact.phone}</span>
              {copied ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
            </button>

            {contact.email && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Automatizaciones */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Zap className="h-3 w-3" />
              Automatizaciones
            </div>
            <div className="mt-2">
              {activeRun ? (
                <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-primary">
                      {activeRun.flow_name}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Flujo activo para este contacto
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <select
                    value={selectedFlowId}
                    onChange={(e) => setSelectedFlowId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground outline-none focus:border-primary/50"
                  >
                    <option value="">Selecciona un flujo…</option>
                    {activeFlows.map((flow) => (
                      <option key={flow.id} value={flow.id}>
                        {flow.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    className="w-full bg-primary text-xs hover:bg-primary/90"
                    disabled={!selectedFlowId || triggering}
                    onClick={handleTriggerFlow}
                  >
                    {triggering ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Zap className="h-3 w-3" />
                    )}
                    {triggering ? "Lanzando…" : "Seleccionar flujo"}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Links (quick replies) — only meaningful once a flow is
              linked to this contact; the list is a live projection of
              that flow's content nodes. */}
          {activeRun && (
            <>
              <div>
                <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <Link2 className="h-3 w-3" />
                  Links
                </div>
                <div className="mt-2 space-y-2">
                  {quickReplies.length === 0 ? (
                    <p className="px-1 text-xs text-muted-foreground">
                      Este flujo no tiene mensajes de contenido.
                    </p>
                  ) : (
                    quickReplies.map((reply) => (
                      <div
                        key={reply.id}
                        className="rounded-lg bg-muted px-3 py-2"
                      >
                        <p className="line-clamp-2 text-xs text-foreground">
                          {reply.label}
                        </p>
                        <Button
                          size="sm"
                          className="mt-2 h-auto w-full bg-orange-500 py-1 text-[11px] text-white hover:bg-orange-500/90"
                          disabled={sendingReplyId === reply.id}
                          onClick={() => handleSendQuickReply(reply)}
                        >
                          {sendingReplyId === reply.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                          Enviar por WhatsApp
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Divider */}
              <div className="my-4 border-t border-border" />
            </>
          )}

          {/* Tags */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <TagIcon className="h-3 w-3" />
              Etiquetas
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">Sin etiquetas</p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    {tag.name}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Active Deals */}
          <div>
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <DollarSign className="h-3 w-3" />
                Negocios activos
              </div>
              <button
                onClick={() => setPaymentModalOpen(true)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Registrar pago
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">Sin negocios</p>
              ) : (
                deals.map((deal) => (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {deal.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Notes */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <StickyNote className="h-3 w-3" />
              Notas
            </div>
            <div className="mt-2">
              <div className="flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Añadir una nota..."
                  rows={2}
                  className="flex-1 resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
                />
                <Button
                  size="sm"
                  className="h-auto bg-primary px-2 hover:bg-primary/90"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {note.note_text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {format(new Date(note.created_at), "MMM d, yyyy HH:mm")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </ScrollArea>

      <RegisterPaymentModal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        contactId={contact.id}
        contactLabel={displayName}
        onRegistered={fetchContactData}
      />
    </div>
  );
}
