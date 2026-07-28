"use client"

import { Clock3 } from 'lucide-react'
import type { HourlyDistributionPoint } from '@/lib/dashboard/types'
import { BarChart } from '@/components/tremor/bar-chart'
import { EmptyState } from './empty-state'
import { Skeleton } from './skeleton'

interface HourlyDistributionChartProps {
  data: HourlyDistributionPoint[] | null
  loading: boolean
}

const CATEGORY = 'Mensajes'

/** ChatPro Video 1's hourly-distribution bar chart — "at what time do
 *  customers actually write in", last 7 days. */
export function HourlyDistributionChart({ data, loading }: HourlyDistributionChartProps) {
  const hasData = (data ?? []).some((p) => p.count > 0)

  const chartData =
    data?.map((p) => ({
      hour: `${String(p.hour).padStart(2, '0')}h`,
      [CATEGORY]: p.count,
    })) ?? []

  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold text-foreground">Distribución por hora</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Mensajes de clientes por hora del día, últimos 7 días
        </p>
      </header>
      <div className="p-5">
        {loading || !data ? (
          <Skeleton className="h-[220px] w-full" />
        ) : !hasData ? (
          <EmptyState
            icon={Clock3}
            title="Aún no hay mensajes en este período"
            hint="Este gráfico se llena a medida que los clientes escriben."
          />
        ) : (
          <BarChart
            data={chartData}
            index="hour"
            categories={[CATEGORY]}
            colors={['violet']}
            showLegend={false}
            yAxisWidth={40}
            className="h-[220px]"
          />
        )}
      </div>
    </section>
  )
}
