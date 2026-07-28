'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { StepProps } from './types';

const TYPES: { id: StepProps['draft']['campaign_type']; label: string; wired: boolean }[] = [
  { id: 'broadcast', label: 'Broadcast', wired: true },
  { id: 'sequence', label: 'Secuencia', wired: false },
  { id: 'ab_test', label: 'A/B Test', wired: false },
];

export function Step1Info({ draft, update, onNext, onBack }: StepProps) {
  const canContinue = draft.name.trim().length > 0;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <Label className="text-foreground">Nombre de la campaña *</Label>
        <Input
          value={draft.name}
          onChange={(e) => update({ name: e.target.value })}
          placeholder="ej. Reactivación clientes julio"
          className="bg-muted"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-foreground">Tipo de campaña</Label>
        <div className="grid grid-cols-3 gap-2">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={!t.wired}
              onClick={() => update({ campaign_type: t.id })}
              className={`rounded-lg border p-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                draft.campaign_type === t.id
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-muted/40 text-foreground hover:bg-muted'
              }`}
            >
              {t.label}
              {!t.wired && <span className="mt-0.5 block text-[10px] text-muted-foreground">próximamente</span>}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Podrás elegir la audiencia y el ritmo de envío en los siguientes pasos.
      </p>

      <div className="flex justify-between border-t border-border pt-4">
        <Button variant="outline" onClick={onBack} className="border-border text-foreground hover:bg-muted">
          Cancelar
        </Button>
        <Button
          onClick={onNext}
          disabled={!canContinue}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          Siguiente
        </Button>
      </div>
    </div>
  );
}
