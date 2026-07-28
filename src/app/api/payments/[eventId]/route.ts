import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

/**
 * GET /api/payments/[eventId] — "Comprobantes de Pago" modal: the
 * AI-Vision-extracted fields (bank, holder name, reference, OCR
 * confidence) for one commerce_events row, plus contact/flow context.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { eventId } = await context.params

    const { data: event, error } = await supabase
      .from('commerce_events')
      .select(
        'id, contact_id, flow_id, event_type, source, confidence, payment_type, approval_status, summary, payload, created_at',
      )
      .eq('id', eventId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error || !event) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const [{ data: contact }, { data: flow }] = await Promise.all([
      event.contact_id
        ? supabase.from('contacts').select('name, phone').eq('id', event.contact_id).maybeSingle()
        : Promise.resolve({ data: null }),
      event.flow_id
        ? supabase.from('flows').select('name').eq('id', event.flow_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])

    return NextResponse.json({
      event,
      contact: contact ?? null,
      flow_name: flow?.name ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
