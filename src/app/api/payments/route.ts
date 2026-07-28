import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { upsertCommerceDeal } from '@/lib/commerce/sales'

interface RegisterPaymentBody {
  contact_id?: string
  conversation_id?: string | null
  amount?: number
  currency?: string | null
  payment_type?: 'normal' | 'upsell' | 'remarketing'
}

/**
 * POST /api/payments (agent+)
 *
 * "Registrar Pago" modal (Video 5) — the manual counterpart to the
 * automatic OCR path in the webhook. Writes the same commerce_events
 * + deals shape (source: 'manual', approval_status: 'manual') so both
 * paths feed one report/pipeline, not two.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as RegisterPaymentBody | null

    const contactId = body?.contact_id
    const amount = body?.amount
    const paymentType = body?.payment_type ?? 'normal'
    if (!contactId || typeof amount !== 'number' || amount <= 0) {
      return NextResponse.json(
        { error: 'contact_id and a positive amount are required' },
        { status: 400 },
      )
    }
    if (!['normal', 'upsell', 'remarketing'].includes(paymentType)) {
      return NextResponse.json({ error: 'Invalid payment_type' }, { status: 400 })
    }

    const { data: contact } = await supabase
      .from('contacts')
      .select('id')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

    let flowId: string | null = null
    if (body?.conversation_id) {
      const { data: run } = await supabase
        .from('flow_runs')
        .select('flow_id')
        .eq('contact_id', contactId)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      flowId = run?.flow_id ?? null
    }

    const currency = body?.currency || 'USD'

    const { data: event, error } = await supabase
      .from('commerce_events')
      .insert({
        account_id: accountId,
        contact_id: contactId,
        conversation_id: body?.conversation_id ?? null,
        flow_id: flowId,
        event_type: 'manual_payment',
        source: 'manual',
        confidence: 1,
        payment_type: paymentType,
        approval_status: 'manual',
        summary: `Pago registrado manualmente (${paymentType})`,
        payload: { amount, currency },
      })
      .select('id')
      .single()
    if (error || !event) {
      console.error('[payments POST] commerce_events insert error:', error)
      return NextResponse.json({ error: 'Failed to register payment' }, { status: 500 })
    }

    await upsertCommerceDeal({
      db: supabase,
      accountId,
      userId,
      contactId,
      conversationId: body?.conversation_id ?? null,
      title: 'Pago registrado manualmente',
      value: amount,
      currency,
      notes: `Registrado manualmente — tipo: ${paymentType}`,
      status: 'won',
      tagName: 'Pago recibido',
      paymentType,
    })

    return NextResponse.json({ success: true, id: event.id })
  } catch (err) {
    return toErrorResponse(err)
  }
}
