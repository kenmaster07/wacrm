"use client"

import { Users, MessageSquare, TrendingUp } from 'lucide-react'
import type { PeriodSummary } from '@/lib/dashboard/types'
import { Skeleton } from './skeleton'

interface PeriodSummaryPanelProps {
  data: PeriodSummary | null
  loading: boolean
  days: number
}

/** ChatPro Video 1's "Resumen del período" panel, alongside the main
 *  chart — new contacts, total interactions, daily average. */
export function PeriodSummaryPanel({ data, loading, days }: PeriodSummaryPanelProps) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="text-sm font-semibold text-foreground">Resumen del período</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Últimos {days} días</p>

      {loading || !data ? (
        <Skeleton className="mt-4 h-[140px] w-full" />
      ) : (
        <div className="mt-4 space-y-3">
          <Row icon={Users} label="Contactos nuevos" value={data.newContacts} />
          <Row icon={MessageSquare} label="Interacciones" value={data.interactions} />
          <Row
            icon={TrendingUp}
            label="Promedio diario"
            value={data.dailyAverage}
            valueFormatted
          />
        </div>
      )}
    </section>
  )
}

function Row({
  icon: Icon,
  label,
  value,
  valueFormatted,
}: {
  icon: typeof Users
  label: string
  value: number
  valueFormatted?: boolean
}) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="h-4 w-4" />
        {label}
      </div>
      <span className="text-sm font-semibold text-foreground tabular-nums">
        {valueFormatted ? value.toFixed(1) : value}
      </span>
    </div>
  )
}
