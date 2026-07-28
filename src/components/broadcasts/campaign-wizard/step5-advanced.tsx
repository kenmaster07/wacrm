'use client';

import { useEffect, useState } from 'react';
import { Loader2, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { createClient } from '@/lib/supabase/client';
import type { CampaignDraft } from './types';

interface Step5Props {
  draft: CampaignDraft;
  update: (patch: Partial<CampaignDraft>) => void;
  onBack: () => void;
  onLaunch: () => void;
  launching: boolean;
}

export function Step5Advanced({ draft, update, onBack, onLaunch, launching }: Step5Props) {
  const [flows, setFlows] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    createClient()
      .from('flows')
      .select('id, name')
      .eq('status', 'active')
      .order('name')
      .then(({ data }) => setFlows(data ?? []));
  }, []);

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Respuesta Inteligente</p>
            <p className="text-xs text-muted-foreground">
              Si el contacto responde con una palabra clave, dispara un flujo.
            </p>
          </div>
          <Switch
            checked={draft.smart_reply_enabled}
            onCheckedChange={(v) => update({ smart_reply_enabled: v })}
          />
        </div>
        {draft.smart_reply_enabled && (
          <>
            <Input
              value={draft.smart_reply_keywords.join(', ')}
              onChange={(e) =>
                update({
                  smart_reply_keywords: e.target.value.split(',').map((k) => k.trim()).filter(Boolean),
                })
              }
              placeholder="precio, info, quiero, si, yes"
              className="bg-background text-sm"
            />
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Flujo a disparar</Label>
              <select
                value={draft.smart_reply_flow_id ?? ''}
                onChange={(e) => update({ smart_reply_flow_id: e.target.value || null })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">-- Ninguno --</option>
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
        <p className="text-sm font-medium text-foreground">Drip Campaign</p>
        <p className="text-xs text-muted-foreground">
          Pasos de seguimiento después del mensaje principal. Aún no se ejecutan automáticamente —
          guardado como configuración para cuando se conecte el motor de secuencias.
        </p>
        <p className="text-xs text-amber-500">Próximamente</p>
      </div>

      <div className="space-y-1.5 md:col-span-2">
        <Label className="text-xs text-muted-foreground">Webhook al completar (opcional)</Label>
        <Input
          value={draft.completion_webhook_url ?? ''}
          onChange={(e) => update({ completion_webhook_url: e.target.value || null })}
          placeholder="https://tu-endpoint.com/webhook"
          className="bg-muted text-sm"
        />
        <p className="text-xs text-muted-foreground">
          Cuando la campaña termine (completada, fallida o cancelada), se enviará un POST con las
          estadísticas a esta URL.
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-500 md:col-span-2">
        El envío comenzará inmediatamente al lanzar. No se puede deshacer una vez iniciado.
      </div>

      <div className="flex justify-between border-t border-border pt-4 md:col-span-2">
        <Button variant="outline" onClick={onBack} className="border-border text-foreground hover:bg-muted">
          Atrás
        </Button>
        <Button
          onClick={onLaunch}
          disabled={launching}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {launching ? <Loader2 className="size-4 animate-spin" /> : <Rocket className="size-4" />}
          Lanzar campaña
        </Button>
      </div>
    </div>
  );
}
