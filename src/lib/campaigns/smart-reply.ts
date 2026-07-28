import type { SupabaseClient } from '@supabase/supabase-js'
import { matchesKeywordTrigger, triggerFlowManually } from '@/lib/flows/engine'

/** How far back a campaign send still "counts" as the thing the
 *  customer is replying to. A reply on day 8 is just a normal
 *  message, not a campaign response. */
const ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

export type SmartReplyOutcome = 'triggered' | 'no_campaign' | 'no_match' | 'skip'

/**
 * ChatPro Video 08 Step 5 "Respuesta Inteligente": when a contact who
 * recently received a campaign message replies with one of that
 * campaign's keywords, fire the configured flow — reusing
 * `triggerFlowManually` (built for Video 04's manual-trigger feature)
 * so a keyword-matched campaign reply is indistinguishable downstream
 * from an agent clicking "Seleccionar Flujo" by hand. Reuses the
 * flow engine's own `matchesKeywordTrigger` rather than a second
 * keyword matcher.
 *
 * Called from each inbound webhook (Meta/YCloud/Baileys) only when a
 * Flow did NOT already consume the message — same gating as
 * automations dispatch, so a campaign reply never double-fires two
 * independent automations for one inbound message.
 */
export async function dispatchCampaignSmartReply(args: {
  db: SupabaseClient
  accountId: string
  contactId: string
  conversationId: string
  messageText: string
  triggeredByUserId: string
}): Promise<SmartReplyOutcome> {
  const { db, accountId, contactId, conversationId, messageText, triggeredByUserId } = args
  if (!messageText.trim()) return 'skip'

  try {
    const cutoff = new Date(Date.now() - ATTRIBUTION_WINDOW_MS).toISOString()

    const { data: recipientRows } = await db
      .from('broadcast_recipients')
      .select(
        'sent_at, broadcast:broadcasts!inner(id, account_id, smart_reply_enabled, smart_reply_keywords, smart_reply_flow_id)',
      )
      .eq('contact_id', contactId)
      .in('status', ['sent', 'delivered', 'read', 'replied'])
      .gte('sent_at', cutoff)
      .order('sent_at', { ascending: false })
      .limit(10)

    if (!recipientRows || recipientRows.length === 0) return 'no_campaign'

    for (const row of recipientRows) {
      const campaign = Array.isArray(row.broadcast) ? row.broadcast[0] : row.broadcast
      if (
        !campaign ||
        campaign.account_id !== accountId ||
        !campaign.smart_reply_enabled ||
        !campaign.smart_reply_flow_id
      ) {
        continue
      }
      const keywords: string[] = campaign.smart_reply_keywords ?? []
      if (keywords.length === 0) continue
      if (!matchesKeywordTrigger(messageText, { keywords, match_type: 'contains' })) continue

      const result = await triggerFlowManually({
        accountId,
        flowId: campaign.smart_reply_flow_id,
        contactId,
        conversationId,
        triggeredByUserId,
      })
      return result.outcome === 'started' ? 'triggered' : 'skip'
    }

    return 'no_match'
  } catch (err) {
    console.error('[campaigns] dispatchCampaignSmartReply failed:', err)
    return 'skip'
  }
}
