'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { Step1Info } from '@/components/broadcasts/campaign-wizard/step1-info';
import { Step2Message } from '@/components/broadcasts/campaign-wizard/step2-message';
import { Step3Audience } from '@/components/broadcasts/campaign-wizard/step3-audience';
import { Step4AntiBan } from '@/components/broadcasts/campaign-wizard/step4-antiban';
import { Step5Advanced } from '@/components/broadcasts/campaign-wizard/step5-advanced';
import {
  EMPTY_CAMPAIGN_DRAFT,
  type CampaignDraft,
} from '@/components/broadcasts/campaign-wizard/types';

const steps = [
  { label: 'Información' },
  { label: 'Mensaje' },
  { label: 'Audiencia' },
  { label: 'Config' },
  { label: 'Avanzado' },
] as const;

/**
 * "Campaña Inteligente" — ChatPro Video 8 parity. Separate entry point
 * from `/broadcasts/new` (the existing approved-template wizard): this
 * one sends free-text `message_cards` (with variables + spintax), so
 * it's for the "Conversación activa" segment or providers without the
 * Meta 24h-session/template restriction (YCloud coexistence, the
 * unofficial Baileys QR link) — Step 3 warns when the chosen segment
 * risks hitting that platform limit.
 */
export default function NewCampaignPage() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(0);
  const [draft, setDraft] = useState<CampaignDraft>({ id: '', ...EMPTY_CAMPAIGN_DRAFT });
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);

  const update = useCallback((patch: Partial<CampaignDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const persist = useCallback(async (current: CampaignDraft): Promise<string | null> => {
    if (!current.id) {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: current.name }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo crear la campaña');
        return null;
      }
      current = { ...current, id: payload.id };
      setDraft(current);
    }

    const res = await fetch(`/api/campaigns/${current.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: current.name,
        campaign_type: current.campaign_type,
        message_cards: current.message_cards.filter((c) => c.text.trim()),
        segment_type: current.segment_type,
        segment_tag_id: current.segment_tag_id,
        segment_flow_id: current.segment_flow_id,
        respect_opt_out: current.respect_opt_out,
        delay_min_seconds: current.delay_min_seconds,
        delay_max_seconds: current.delay_max_seconds,
        daily_limit: current.daily_limit,
        send_window_start: current.send_window_start,
        send_window_end: current.send_window_end,
        smart_reply_enabled: current.smart_reply_enabled,
        smart_reply_keywords: current.smart_reply_keywords,
        smart_reply_flow_id: current.smart_reply_flow_id,
        completion_webhook_url: current.completion_webhook_url,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(payload?.error ?? 'No se pudo guardar la campaña');
      return null;
    }
    return current.id;
  }, []);

  const saveAndAdvance = useCallback(
    async (nextStep: number) => {
      setSaving(true);
      const id = await persist(draft);
      setSaving(false);
      if (id) setCurrentStep(nextStep);
    },
    [draft, persist],
  );

  const handleLaunch = useCallback(async () => {
    setLaunching(true);
    const id = await persist(draft);
    if (!id) {
      setLaunching(false);
      return;
    }
    const res = await fetch(`/api/campaigns/${id}/launch`, { method: 'POST' });
    const payload = await res.json().catch(() => ({}));
    setLaunching(false);
    if (!res.ok) {
      toast.error(payload?.error ?? 'No se pudo lanzar la campaña');
      return;
    }
    toast.success(`Campaña lanzada — ${payload.recipient_count} destinatarios`);
    router.push('/broadcasts');
  }, [draft, persist, router]);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Nueva Campaña Inteligente</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Mensaje libre con variables, audiencia segmentada, ritmo anti-baneo y respuesta
          inteligente.
        </p>
      </div>

      <div className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isActive = index === currentStep;
          const isCompleted = index < currentStep;
          return (
            <div key={step.label} className="flex flex-1 items-center">
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition-all ${
                    isCompleted
                      ? 'bg-primary text-primary-foreground'
                      : isActive
                        ? 'border-2 border-primary bg-primary/10 text-primary'
                        : 'border border-border bg-muted text-muted-foreground'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : index + 1}
                </div>
                <span
                  className={`hidden text-sm font-medium sm:block ${
                    isActive ? 'text-foreground' : isCompleted ? 'text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {step.label}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div className={`mx-3 h-px flex-1 ${index < currentStep ? 'bg-primary' : 'bg-muted'}`} />
              )}
            </div>
          );
        })}
      </div>

      <div
        className="relative min-h-[400px] transition-opacity"
        style={{ opacity: saving || launching ? 0.6 : 1, pointerEvents: saving || launching ? 'none' : 'auto' }}
      >
        {currentStep === 0 && (
          <Step1Info
            draft={draft}
            update={update}
            onNext={() => saveAndAdvance(1)}
            onBack={() => router.push('/broadcasts')}
          />
        )}
        {currentStep === 1 && (
          <Step2Message draft={draft} update={update} onNext={() => saveAndAdvance(2)} onBack={() => setCurrentStep(0)} />
        )}
        {currentStep === 2 && (
          <Step3Audience draft={draft} update={update} onNext={() => saveAndAdvance(3)} onBack={() => setCurrentStep(1)} />
        )}
        {currentStep === 3 && (
          <Step4AntiBan draft={draft} update={update} onNext={() => saveAndAdvance(4)} onBack={() => setCurrentStep(2)} />
        )}
        {currentStep === 4 && (
          <Step5Advanced
            draft={draft}
            update={update}
            onBack={() => setCurrentStep(3)}
            onLaunch={handleLaunch}
            launching={launching}
          />
        )}
      </div>
    </div>
  );
}
