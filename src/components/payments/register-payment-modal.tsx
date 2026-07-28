'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, DollarSign } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type PaymentType = 'normal' | 'upsell' | 'remarketing';

const TYPES: { id: PaymentType; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'upsell', label: 'Upsell' },
  { id: 'remarketing', label: 'Remarketing' },
];

export function RegisterPaymentModal({
  open,
  onOpenChange,
  contactId,
  conversationId,
  contactLabel,
  onRegistered,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId: string | null;
  conversationId?: string | null;
  contactLabel?: string;
  onRegistered?: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<PaymentType>('normal');
  const [saving, setSaving] = useState(false);

  const handleConfirm = async () => {
    const numericAmount = Number(amount);
    if (!contactId || !numericAmount || numericAmount <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contactId,
          conversation_id: conversationId ?? null,
          amount: numericAmount,
          payment_type: type,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo registrar el pago');
        return;
      }
      toast.success('Pago registrado');
      setAmount('');
      setType('normal');
      onOpenChange(false);
      onRegistered?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-popover-foreground">
            <DollarSign className="size-4 text-primary" />
            Registrar pago
          </DialogTitle>
          {contactLabel && <p className="text-xs text-muted-foreground">{contactLabel}</p>}
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Monto</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="bg-muted text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Tipo de pago</Label>
            <div className="grid grid-cols-3 gap-2">
              {TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setType(t.id)}
                  className={`rounded-lg border p-2 text-center text-xs transition-colors ${
                    type === t.id
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-border text-foreground hover:bg-muted"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={saving}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Confirmar pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
