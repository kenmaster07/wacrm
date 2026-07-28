import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { triggerFlowManually } from '@/lib/flows/engine'

/**
 * POST /api/flows/[id]/trigger
 *
 * Body: { contact_id: string }
 *
 * ChatPro Video 4 parity ("Seleccionar Flujo"): starts a flow for a
 * specific contact from the inbox contact panel, bypassing the
 * keyword/first-inbound entry matching entirely. Useful for leads
 * that arrive without typing a trigger keyword (referrals, fan-page
 * traffic, manual imports).
 *
 * Finds-or-creates the contact's conversation (same convention as
 * `/api/whatsapp/send`'s contact_id path), then delegates to the
 * engine's `triggerFlowManually`, which reuses the exact same
 * run/advance machinery as an inbound-triggered flow.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: flowId } = await context.params

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', user.id)
    .maybeSingle()
  const accountId = profile?.account_id as string | undefined
  if (!accountId) {
    return NextResponse.json(
      { error: 'Your profile is not linked to an account.' },
      { status: 403 },
    )
  }

  const body = await request.json().catch(() => null)
  const contactId = body?.contact_id as string | undefined
  if (!contactId) {
    return NextResponse.json({ error: 'contact_id is required' }, { status: 400 })
  }

  // Ownership via RLS — caller's client. Confirms the contact belongs
  // to this account before we touch anything with the admin client.
  const { data: contact } = await supabase
    .from('contacts')
    .select('id')
    .eq('id', contactId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!contact) {
    return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  }

  const conversationId = await findOrCreateConversation(
    supabase,
    accountId,
    user.id,
    contactId,
  )
  if (!conversationId) {
    return NextResponse.json(
      { error: 'Failed to open a conversation for this contact' },
      { status: 500 },
    )
  }

  const result = await triggerFlowManually({
    accountId,
    flowId,
    contactId,
    conversationId,
    triggeredByUserId: user.id,
  })

  switch (result.outcome) {
    case 'started':
      return NextResponse.json({ success: true, flow_run_id: result.flow_run_id })
    case 'already_active':
      return NextResponse.json(
        {
          error: 'This contact already has an active flow running.',
          active_flow_name: result.active_flow_name,
        },
        { status: 409 },
      )
    case 'flow_not_active':
      return NextResponse.json(
        { error: 'Only active flows can be triggered.' },
        { status: 422 },
      )
    case 'no_entry_node':
      return NextResponse.json(
        { error: 'This flow has no entry node configured.' },
        { status: 422 },
      )
    case 'flow_not_found':
    default:
      return NextResponse.json({ error: 'Flow not found' }, { status: 404 })
  }
}

type RouteSupabase = Awaited<ReturnType<typeof createClient>>

// Mirrors `findOrCreateConversation` in /api/whatsapp/send — one
// conversation per (account, contact), created under the caller's
// RLS (agent-membership policy the caller already satisfies).
async function findOrCreateConversation(
  supabase: RouteSupabase,
  accountId: string,
  userId: string,
  contactId: string,
): Promise<string | null> {
  const { data: existing } = await supabase
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .maybeSingle()
  if (existing) return existing.id

  const { data: created, error } = await supabase
    .from('conversations')
    .insert({ account_id: accountId, user_id: userId, contact_id: contactId })
    .select('id')
    .single()
  if (error) {
    console.error('[flows/trigger] conversation create error:', error.message)
    return null
  }
  return created.id
}
