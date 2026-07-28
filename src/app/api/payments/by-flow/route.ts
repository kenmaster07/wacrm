import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

interface EventRow {
  flow_id: string | null
  contact_id: string | null
  payload: { amount?: number | null } | null
}

/**
 * GET /api/payments/by-flow — "Pagos por Flujo" panel: every flow
 * with at least one confirmed payment, with conversion + payment
 * counts. Confirmed = approval_status in (approved, manual) — a
 * rejected OCR attempt isn't a conversion.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const { data, error } = await supabase
      .from('commerce_events')
      .select('flow_id, contact_id, payload')
      .eq('account_id', accountId)
      .in('event_type', ['payment_proof_received', 'manual_payment'])
      .in('approval_status', ['approved', 'manual'])
      .not('flow_id', 'is', null)
    if (error) return NextResponse.json({ error: 'Failed to load payments' }, { status: 500 })

    const rows = (data ?? []) as EventRow[]
    const byFlow = new Map<string, { conversions: Set<string>; payments: number; total: number }>()
    for (const row of rows) {
      if (!row.flow_id) continue
      const bucket = byFlow.get(row.flow_id) ?? { conversions: new Set(), payments: 0, total: 0 }
      if (row.contact_id) bucket.conversions.add(row.contact_id)
      bucket.payments += 1
      bucket.total += Number(row.payload?.amount ?? 0)
      byFlow.set(row.flow_id, bucket)
    }

    const flowIds = [...byFlow.keys()]
    const { data: flows } = flowIds.length
      ? await supabase.from('flows').select('id, name').in('id', flowIds)
      : { data: [] }
    const nameById = new Map((flows ?? []).map((f) => [f.id as string, f.name as string]))

    const result = flowIds.map((flowId) => {
      const bucket = byFlow.get(flowId)!
      return {
        flow_id: flowId,
        flow_name: nameById.get(flowId) ?? 'Flujo eliminado',
        conversions: bucket.conversions.size,
        payments: bucket.payments,
        total: bucket.total,
      }
    })

    return NextResponse.json({ flows: result })
  } catch (err) {
    return toErrorResponse(err)
  }
}
