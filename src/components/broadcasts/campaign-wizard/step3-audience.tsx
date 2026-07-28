'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { createClient } from '@/lib/supabase/client';
import type { StepProps } from './types';

const SEGMENTS: { id: StepProps['draft']['segment_type']; label: string }[] = [
  { id: 'all', label: 'Todos los contactos' },
  { id: 'active_conversation', label: 'Conversación activa (24h)' },
  { id: 'inactive_30d', label: 'Inactivos +30 días' },
  { id: 'by_tag', label: 'Por etiquetas' },
];

export function Step3Audience({ draft, update, onNext, onBack }: StepProps) {
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [flows, setFlows] = useState<{ id: string; name: string }[]>([]);
  const [estimating, setEstimating] = useState(false);
  const [estimate, setEstimate] = useState<number | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from('tags')
      .select('id, name')
      .order('name')
      .then(({ data }) => setTags(data ?? []));
    supabase
      .from('flows')
      .select('id, name')
      .eq('status', 'active')
      .order('name')
      .then(({ data }) => setFlows(data ?? []));
  }, []);

  const handleEstimate = useCallback(async () => {
    setEstimating(true);
    try {
      const params = new URLSearchParams({
        segment_type: draft.segment_type,
        respect_opt_out: String(draft.respect_opt_out),
      });
      if (draft.segment_tag_id) params.set('segment_tag_id', draft.segment_tag_id);
      if (draft.segment_flow_id) params.set('segment_flow_id', draft.segment_flow_id);
      const res = await fetch(`/api/campaigns/estimate?${params.toString()}`);
      const payload = await res.json().catch(() => ({}));
      setEstimate(res.ok ? payload.estimated_reach : null);
    } finally {
      setEstimating(false);
    }
  }, [draft.segment_type, draft.segment_tag_id, draft.segment_flow_id, draft.respect_opt_out]);

  return (
    <div className="space-y-5">
      {(draft.segment_type === 'all' || draft.segment_type === 'inactive_30d') && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-500">
          Los contactos fuera de la ventana de 24h de WhatsApp solo pueden recibir mensajes de
          plantilla aprobada — un mensaje libre a este segmento puede fallar. Si tu mensaje es
          texto libre, prefiere &quot;Conversación activa&quot;.
        </p>
      )}

      <div className="space-y-1.5">
        <Label className="text-foreground">Segmento</Label>
        <div className="grid grid-cols-2 gap-2">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                update({ segment_type: s.id });
                setEstimate(null);
              }}
              className={`rounded-lg border p-2.5 text-left text-sm transition-colors ${
                draft.segment_type === s.id
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-muted/40 text-foreground hover:bg-muted'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {draft.segment_type === 'by_tag' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Etiqueta</Label>
            <select
              value={draft.segment_tag_id ?? ''}
              onChange={(e) => update({ segment_tag_id: e.target.value || null })}
              className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              <option value="">Selecciona...</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Filtrar por flujo (opcional)</Label>
            <select
              value={draft.segment_flow_id ?? ''}
              onChange={(e) => update({ segment_flow_id: e.target.value || null })}
              className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              <option value="">Sin filtro</option>
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
        <div>
          <p className="text-sm font-medium text-foreground">Respetar opt-out / lista negra</p>
          <p className="text-xs text-muted-foreground">Excluye contactos que se dieron de baja.</p>
        </div>
        <Switch
          checked={draft.respect_opt_out}
          onCheckedChange={(v) => update({ respect_opt_out: v })}
        />
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-dashed border-border p-3">
        <Users className="size-4 text-muted-foreground" />
        <div className="flex-1">
          {estimate !== null ? (
            <p className="text-sm text-foreground">
              Alcance estimado: <strong>{estimate}</strong> contactos
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Alcance no calculado aún</p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleEstimate}
          disabled={estimating || (draft.segment_type === 'by_tag' && !draft.segment_tag_id)}
          className="border-border text-foreground hover:bg-muted"
        >
          {estimating ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Calcular
        </Button>
      </div>

      <div className="flex justify-between border-t border-border pt-4">
        <Button variant="outline" onClick={onBack} className="border-border text-foreground hover:bg-muted">
          Atrás
        </Button>
        <Button onClick={onNext} className="bg-primary text-primary-foreground hover:bg-primary/90">
          Siguiente
        </Button>
      </div>
    </div>
  );
}
