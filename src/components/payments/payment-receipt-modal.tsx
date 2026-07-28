'use client';

import { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, XCircle, PenLine } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ReceiptDetail {
  event: {
    id: string;
    confidence: number;
    payment_type: string;
    approval_status: 'approved' | 'rejected' | 'manual' | null;
    summary: string | null;
    payload: {
      amount?: number | null;
      currency?: string | null;
      paid_at?: string | null;
      reference?: string | null;
      payer_name?: string | null;
      bank_name?: string | null;
    };
    created_at: string;
  };
  contact: { name: string | null; phone: string } | null;
  flow_name: string | null;
}

export function PaymentReceiptModal({
  eventId,
  onOpenChange,
}: {
  eventId: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<ReceiptDetail | null>(null);

  useEffect(() => {
    if (!eventId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDetail(null);
      return;
    }
    setLoading(true);
    fetch(`/api/payments/${eventId}`)
      .then((res) => res.json())
      .then((payload) => setDetail(payload))
      .finally(() => setLoading(false));
  }, [eventId]);

  const status = detail?.event.approval_status;
  const StatusIcon = status === 'approved' ? CheckCircle2 : status === 'rejected' ? XCircle : PenLine;

  return (
    <Dialog open={!!eventId} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">Comprobante de Pago</DialogTitle>
        </DialogHeader>
        {loading || !detail ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-6 animate-spin text-primary" />
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <Field label="Contacto" value={detail.contact?.name || detail.contact?.phone || '—'} />
            <Field label="Teléfono" value={detail.contact?.phone ?? '—'} />
            <Field label="Flujo" value={detail.flow_name ?? '—'} />
            <Field
              label="Monto de comprobante"
              value={
                detail.event.payload.amount != null
                  ? `${detail.event.payload.currency ?? ''} ${detail.event.payload.amount}`
                  : '—'
              }
            />
            <Field label="Banco detectado" value={detail.event.payload.bank_name ?? '—'} />
            <Field label="Titular extraído" value={detail.event.payload.payer_name ?? '—'} />
            <Field label="Referencia" value={detail.event.payload.reference ?? '—'} />
            <Field
              label="Fecha emisión"
              value={
                detail.event.payload.paid_at
                  ? new Date(detail.event.payload.paid_at).toLocaleString('es')
                  : '—'
              }
            />
            <Field label="Fecha proceso" value={new Date(detail.event.created_at).toLocaleString('es')} />
            <Field label="Precisión OCR" value={`${Math.round(detail.event.confidence * 100)}%`} />

            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <StatusIcon
                className={`size-4 ${
                  status === 'approved'
                    ? 'text-primary'
                    : status === 'rejected'
                      ? 'text-red-400'
                      : 'text-amber-500'
                }`}
              />
              <span className="text-foreground">
                {status === 'approved'
                  ? 'Aprobado — validado correctamente'
                  : status === 'rejected'
                    ? 'Rechazado — confianza OCR insuficiente'
                    : 'Registrado manualmente'}
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-border/50 pb-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
