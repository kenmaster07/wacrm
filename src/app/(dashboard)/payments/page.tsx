'use client';

/**
 * Reporte de Ventas / Pagos — ChatPro Video 5 parity. Reads from
 * commerce_events (both the automatic AI-Vision webhook path and the
 * manual "Registrar Pago" modal in the inbox contact panel feed the
 * same table). Currency conversion ("+27 tipos" in the source video)
 * is a genuine, documented gap — needs an FX-rate provider this app
 * doesn't have.
 */

import { useCallback, useEffect, useState } from 'react';
import { DollarSign, Loader2, Workflow } from 'lucide-react';
import { PaymentReceiptModal } from '@/components/payments/payment-receipt-modal';
import { formatCurrency } from '@/lib/currency';

interface ReportData {
  normal: { count: number; amount: number };
  upsell: { count: number; amount: number };
  remarketing: { count: number; amount: number };
  total: { count: number; amount: number };
  contacts: {
    event_id: string;
    contact_name: string;
    flow_name: string;
    payment_type: string;
    amount: number;
    currency: string;
    status: string;
    date: string;
  }[];
}

interface FlowSummary {
  flow_id: string;
  flow_name: string;
  conversions: number;
  payments: number;
  total: number;
}

export default function PaymentsPage() {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<ReportData | null>(null);
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const fetchReport = useCallback(async (flowId: string | null) => {
    setLoading(true);
    try {
      const url = flowId ? `/api/payments/report?flow_id=${flowId}` : '/api/payments/report';
      const res = await fetch(url);
      const payload = await res.json().catch(() => null);
      if (res.ok) setReport(payload);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/payments/by-flow')
      .then((res) => res.json())
      .then((payload) => setFlows(payload.flows ?? []));
    fetchReport(null);
  }, [fetchReport]);

  const handleSelectFlow = (flowId: string | null) => {
    setSelectedFlowId(flowId);
    fetchReport(flowId);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
          <DollarSign className="h-6 w-6 text-primary" />
          Reporte de Ventas
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pagos detectados automáticamente (IA Vision) y registrados manualmente.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        {/* Pagos por Flujo */}
        <div className="space-y-2 rounded-xl border border-border bg-card/60 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Pagos por Flujo
          </p>
          <button
            onClick={() => handleSelectFlow(null)}
            className={`flex w-full items-center justify-between rounded-lg p-2 text-left text-sm transition-colors ${
              selectedFlowId === null ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted'
            }`}
          >
            Todos los flujos
          </button>
          {flows.length === 0 ? (
            <p className="px-2 text-xs text-muted-foreground">Sin pagos registrados aún.</p>
          ) : (
            flows.map((f) => (
              <button
                key={f.flow_id}
                onClick={() => handleSelectFlow(f.flow_id)}
                className={`w-full rounded-lg p-2 text-left transition-colors ${
                  selectedFlowId === f.flow_id ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
                }`}
              >
                <div className="flex items-center gap-1.5 text-sm text-foreground">
                  <Workflow className="size-3.5" />
                  {f.flow_name}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {f.conversions} conversión{f.conversions !== 1 ? 'es' : ''} · {f.payments} pago
                  {f.payments !== 1 ? 's' : ''}
                </p>
              </button>
            ))
          )}
        </div>

        {/* Report */}
        <div className="space-y-4">
          {loading || !report ? (
            <div className="flex h-64 items-center justify-center">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi label="Normal" count={report.normal.count} amount={report.normal.amount} />
                <Kpi label="Upsell" count={report.upsell.count} amount={report.upsell.amount} />
                <Kpi label="Remarketing" count={report.remarketing.count} amount={report.remarketing.amount} />
                <Kpi label="Total recaudado" count={report.total.count} amount={report.total.amount} highlight />
              </div>

              <div className="overflow-x-auto rounded-xl border border-border bg-card/60">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="p-3 text-left">Contacto</th>
                      <th className="p-3 text-left">Flujo</th>
                      <th className="p-3 text-left">Tipo</th>
                      <th className="p-3 text-left">Total</th>
                      <th className="p-3 text-left">Estado</th>
                      <th className="p-3 text-left">Fecha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.contacts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-muted-foreground">
                          Sin pagos aún.
                        </td>
                      </tr>
                    ) : (
                      report.contacts.map((row) => (
                        <tr
                          key={row.event_id}
                          onClick={() => setSelectedEventId(row.event_id)}
                          className="cursor-pointer border-t border-border/50 hover:bg-muted/40"
                        >
                          <td className="p-3 text-foreground">{row.contact_name}</td>
                          <td className="p-3 text-muted-foreground">{row.flow_name}</td>
                          <td className="p-3 text-muted-foreground capitalize">{row.payment_type}</td>
                          <td className="p-3 text-foreground">{formatCurrency(row.amount, row.currency)}</td>
                          <td className="p-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] ${
                                row.status === 'rejected'
                                  ? 'bg-red-500/15 text-red-400'
                                  : 'bg-primary/15 text-primary'
                              }`}
                            >
                              {row.status === 'approved'
                                ? 'Aprobado'
                                : row.status === 'rejected'
                                  ? 'Rechazado'
                                  : 'Manual'}
                            </span>
                          </td>
                          <td className="p-3 text-muted-foreground">
                            {new Date(row.date).toLocaleString('es')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <PaymentReceiptModal eventId={selectedEventId} onOpenChange={(o) => !o && setSelectedEventId(null)} />
    </div>
  );
}

function Kpi({
  label,
  count,
  amount,
  highlight,
}: {
  label: string;
  count: number;
  amount: number;
  highlight?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? 'border-primary bg-primary/10' : 'border-border bg-card/60'}`}>
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold text-foreground">{count}</p>
      <p className="text-xs text-muted-foreground">{formatCurrency(amount, 'USD')}</p>
    </div>
  );
}
