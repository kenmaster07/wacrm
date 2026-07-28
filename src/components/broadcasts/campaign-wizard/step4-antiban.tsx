'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { StepProps } from './types';

const PRESETS: { label: string; min: number; max: number }[] = [
  { label: 'Rápido', min: 15, max: 30 },
  { label: 'Normal', min: 30, max: 90 },
  { label: 'Seguro', min: 60, max: 120 },
  { label: 'Muy seguro', min: 120, max: 240 },
];

export function Step4AntiBan({ draft, update, onNext, onBack }: StepProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label className="text-foreground">Delay entre mensajes (segundos)</Label>
        <div className="grid grid-cols-4 gap-2">
          {PRESETS.map((p) => {
            const active = draft.delay_min_seconds === p.min && draft.delay_max_seconds === p.max;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => update({ delay_min_seconds: p.min, delay_max_seconds: p.max })}
                className={`rounded-lg border p-2.5 text-center text-xs transition-colors ${
                  active
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <p className="font-medium">{p.label}</p>
                <p className="text-[10px] text-muted-foreground">
                  {p.min}-{p.max}s
                </p>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Mín (s)</Label>
            <Input
              type="number"
              min={1}
              value={draft.delay_min_seconds}
              onChange={(e) => update({ delay_min_seconds: Number(e.target.value) })}
              className="bg-muted text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Máx (s)</Label>
            <Input
              type="number"
              min={draft.delay_min_seconds}
              value={draft.delay_max_seconds}
              onChange={(e) => update({ delay_max_seconds: Number(e.target.value) })}
              className="bg-muted text-sm"
            />
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Límite diario de envíos (0 = sin límite)</Label>
        <Input
          type="number"
          min={0}
          value={draft.daily_limit}
          onChange={(e) => update({ daily_limit: Number(e.target.value) })}
          className="bg-muted text-sm"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Horario de envío (UTC)</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="time"
            value={draft.send_window_start ?? ''}
            onChange={(e) => update({ send_window_start: e.target.value || null })}
            className="bg-muted text-sm"
          />
          <Input
            type="time"
            value={draft.send_window_end ?? ''}
            onChange={(e) => update({ send_window_end: e.target.value || null })}
            className="bg-muted text-sm"
          />
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="mb-1.5 font-medium text-foreground">Resumen de campaña</p>
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          <li>Nombre: {draft.name || '—'}</li>
          <li>Cards de mensaje: {draft.message_cards.filter((c) => c.text.trim()).length}</li>
          <li>Segmento: {draft.segment_type}</li>
          <li>
            Delay: {draft.delay_min_seconds}-{draft.delay_max_seconds}s · Límite diario:{' '}
            {draft.daily_limit || 'sin límite'}
          </li>
        </ul>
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
