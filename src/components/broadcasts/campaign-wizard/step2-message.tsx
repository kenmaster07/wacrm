'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resolveCardForRecipient } from '@/lib/campaigns/message';
import type { StepProps } from './types';

const VARIABLES = ['+nombre', '+saludo', '+tel', '+empresa'];

export function Step2Message({ draft, update, onNext, onBack }: StepProps) {
  const cards = draft.message_cards.length > 0 ? draft.message_cards : [{ text: '' }];
  const [previewSeed, setPreviewSeed] = useState(0);

  const setCard = (i: number, patch: Partial<(typeof cards)[number]>) => {
    const next = cards.map((c, j) => (j === i ? { ...c, ...patch } : c));
    update({ message_cards: next });
  };
  const addCard = () => update({ message_cards: [...cards, { text: '' }] });
  const removeCard = (i: number) => update({ message_cards: cards.filter((_, j) => j !== i) });

  const canContinue = cards.some((c) => c.text.trim().length > 0);

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {cards.length} card{cards.length > 1 ? 's' : ''} · se envían en secuencia
        </p>
        {cards.map((card, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Card {i + 1}</span>
              {cards.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeCard(i)}
                  className="text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            <Textarea
              value={card.text}
              onChange={(e) => setCard(i, { text: e.target.value.slice(0, 1000) })}
              placeholder="hola +nombre, {tenemos una oferta|preparamos algo especial} para ti..."
              className="min-h-[100px] resize-none bg-background text-sm"
            />
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Variables: {VARIABLES.join(' ')} +spintax {'{a|b|c}'}</span>
              <span>{card.text.length}/1000</span>
            </div>
            <Input
              value={card.media_url ?? ''}
              onChange={(e) => setCard(i, { media_url: e.target.value || null })}
              placeholder="URL de imagen (opcional)"
              className="bg-background text-xs"
            />
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          onClick={addCard}
          className="border-border text-foreground hover:bg-muted"
        >
          <Plus className="size-3.5" />
          Añadir card
        </Button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs text-muted-foreground">Vista previa WhatsApp</Label>
          <button
            type="button"
            onClick={() => setPreviewSeed((s) => s + 1)}
            className="text-[11px] text-primary hover:underline"
          >
            Re-sortear spintax
          </button>
        </div>
        <div key={previewSeed} className="space-y-2 rounded-xl bg-[#0b141a] p-4">
          {cards
            .filter((c) => c.text.trim())
            .map((card, i) => {
              const resolved = resolveCardForRecipient(card, {
                nombre: 'Carla',
                tel: '+51999999999',
                empresa: 'Acme',
              });
              return (
                <div
                  key={i}
                  className="ml-auto max-w-[85%] rounded-lg rounded-tr-none bg-[#005c4b] px-3 py-2 text-sm text-white"
                >
                  {resolved.media_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={resolved.media_url} alt="" className="mb-1 max-h-40 rounded" />
                  )}
                  <p className="whitespace-pre-wrap">{resolved.text}</p>
                </div>
              );
            })}
        </div>
      </div>

      <div className="flex justify-between border-t border-border pt-4 md:col-span-2">
        <Button variant="outline" onClick={onBack} className="border-border text-foreground hover:bg-muted">
          Atrás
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
