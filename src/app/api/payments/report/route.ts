import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

interface EventRow {
  id: string
  contact_id: string | null
  flow_id: string | null
  payment_type: 'normal' | 'upsell' | 'remarketing'
  approval_status: 'approved' | 'rejected' | 'manual' | null
  created_at: string
  payload: { amount?: number | null; currency?: string | null } | null
}

/**
 * GET /api/payments/report?flow_id=  — Reporte de Ventas (Video 1/2/
 * 5/6/10 recurring shape): Normal/Upsell/Remarketing counts+amounts,
 * total recaudado, and a contact-level detail table. Currency
 * conversion ("+27 tipos" in the source video) is a genuine gap —
 * would need an FX-rate provider integration, not built here.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const url = new URL(request.url)
    const flowId = url.searchParams.get('flow_id')

    let query = supabase
      .from('commerce_events')
      .select('id, contact_id, flow_id, payment_type, approval_status, created_at, payload')
      .eq('account_id', accountId)
      .in('event_type', ['payment_proof_received', 'manual_payment'])
      .in('approval_status', ['approved', 'manual'])
      .order('created_at', { ascending: false })
      .limit(500)
    if (flowId) query = query.eq('flow_id', flowId)

    const { data, error } = await query
    if (error) return NextResponse.json({ error: 'Failed to load report' }, { status: 500 })
    const rows = (data ?? []) as EventRow[]

    const byType = { normal: { count: 0, amount: 0 }, upsell: { count: 0, amount: 0 }, remarketing: { count: 0, amount: 0 } }
    let totalCount = 0
    let totalAmount = 0
    for (const row of rows) {
      const amount = Number(row.payload?.amount ?? 0)
      byType[row.payment_type].count += 1
      byType[row.payment_type].amount += amount
      totalCount += 1
      totalAmount += amount
    }

    const contactIds = [...new Set(rows.map((r) => r.contact_id).filter(Boolean))] as string[]
    const flowIds = [...new Set(rows.map((r) => r.flow_id).filter(Boolean))] as string[]
    const [{ data: contacts }, { data: flows }] = await Promise.all([
      contactIds.length
        ? supabase.from('contacts').select('id, name, phone').in('id', contactIds)
        : Promise.resolve({ data: [] }),
      flowIds.length
        ? supabase.from('flows').select('id, name').in('id', flowIds)
        : Promise.resolve({ data: [] }),
    ])
    const contactById = new Map((contacts ?? []).map((c) => [c.id as string, c]))
    const flowById = new Map((flows ?? []).map((f) => [f.id as string, f.name as string]))

    const detail = rows.map((row) => {
      const contact = row.contact_id ? contactById.get(row.contact_id) : null
      return {
        event_id: row.id,
        contact_name: contact?.name || contact?.phone || 'Desconocido',
        flow_name: row.flow_id ? (flowById.get(row.flow_id) ?? 'Flujo eliminado') : '—',
        payment_type: row.payment_type,
        amount: row.payload?.amount ?? 0,
        currency: row.payload?.currency ?? 'USD',
        status: row.approval_status,
        date: row.created_at,
      }
    })

    return NextResponse.json({
      normal: byType.normal,
      upsell: byType.upsell,
      remarketing: byType.remarketing,
      total: { count: totalCount, amount: totalAmount },
      contacts: detail,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
