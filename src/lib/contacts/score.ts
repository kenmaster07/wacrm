import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Heuristic 0-100 lead score (ChatPro Video 1's "Directorio de
 * Contactos" concept) — NOT a machine-learned or externally-sourced
 * score, just a documented weighted sum of signals already in this
 * app: engagement volume, recency, deal progress, and tag count.
 * Good enough to sort/prioritize a contact list; not a claim of
 * predictive accuracy.
 *
 * Weights (sum to 100):
 *   - Message engagement: up to 30, log-scaled (10 messages ≈ 23pts,
 *     50 messages ≈ 30pts — diminishing returns past "clearly engaged").
 *   - Recency: up to 25, decays linearly to 0 over 30 days since the
 *     contact's last message.
 *   - Deal progress: won deal = 30, qualified open deal = 22, open
 *     deal = 12, no deal = 0.
 *   - Tags: up to 15, 5 points per tag.
 */
export function computeLeadScore(input: {
  messageCount: number
  daysSinceLastMessage: number | null
  dealStatus: 'open' | 'won' | 'lost' | null
  dealQualified: boolean
  tagCount: number
}): number {
  const engagement = Math.min(30, Math.round(Math.log2(input.messageCount + 1) * 7.5))

  const recency =
    input.daysSinceLastMessage === null
      ? 0
      : Math.max(0, Math.round(25 * (1 - Math.min(input.daysSinceLastMessage, 30) / 30)))

  const deal =
    input.dealStatus === 'won' ? 30 : input.dealStatus === 'open' ? (input.dealQualified ? 22 : 12) : 0

  const tags = Math.min(15, input.tagCount * 5)

  return Math.min(100, engagement + recency + deal + tags)
}

interface ContactAggregate {
  messageCount: number
  lastMessageAt: string | null
  dealStatus: 'open' | 'won' | 'lost' | null
  dealQualified: boolean
  tagCount: number
}

/**
 * Recompute every contact's score for one account — called from
 * `/api/contacts/score-cron`. Client-side aggregation, same documented
 * tradeoff as the rest of `src/lib/dashboard/queries.ts` (acceptable
 * at current scale; would move to SQL RPCs if a tenant outgrows it).
 */
export async function recomputeLeadScores(
  db: SupabaseClient,
  accountId: string,
): Promise<{ updated: number }> {
  const { data: contacts } = await db.from('contacts').select('id').eq('account_id', accountId)
  const contactIds = (contacts ?? []).map((c) => c.id as string)
  if (contactIds.length === 0) return { updated: 0 }

  const aggregates = new Map<string, ContactAggregate>()
  for (const id of contactIds) {
    aggregates.set(id, { messageCount: 0, lastMessageAt: null, dealStatus: null, dealQualified: false, tagCount: 0 })
  }

  const { data: conversations } = await db
    .from('conversations')
    .select('id, contact_id')
    .in('contact_id', contactIds)
  const contactByConversation = new Map(
    (conversations ?? []).map((c) => [c.id as string, c.contact_id as string]),
  )
  const conversationIds = [...contactByConversation.keys()]

  if (conversationIds.length > 0) {
    const { data: messages } = await db
      .from('messages')
      .select('conversation_id, created_at')
      .in('conversation_id', conversationIds)
      .eq('sender_type', 'customer')
    for (const m of (messages ?? []) as { conversation_id: string; created_at: string }[]) {
      const contactId = contactByConversation.get(m.conversation_id)
      const agg = contactId ? aggregates.get(contactId) : undefined
      if (!agg) continue
      agg.messageCount += 1
      if (!agg.lastMessageAt || m.created_at > agg.lastMessageAt) agg.lastMessageAt = m.created_at
    }
  }

  const { data: deals } = await db
    .from('deals')
    .select('contact_id, status, qualified_at, updated_at')
    .in('contact_id', contactIds)
    .order('updated_at', { ascending: false })
  const seenDealContact = new Set<string>()
  for (const d of (deals ?? []) as {
    contact_id: string | null
    status: 'open' | 'won' | 'lost'
    qualified_at: string | null
  }[]) {
    if (!d.contact_id || seenDealContact.has(d.contact_id)) continue
    seenDealContact.add(d.contact_id)
    const agg = aggregates.get(d.contact_id)
    if (!agg) continue
    agg.dealStatus = d.status
    agg.dealQualified = Boolean(d.qualified_at)
  }

  const { data: tags } = await db.from('contact_tags').select('contact_id').in('contact_id', contactIds)
  for (const t of (tags ?? []) as { contact_id: string }[]) {
    const agg = aggregates.get(t.contact_id)
    if (agg) agg.tagCount += 1
  }

  const now = Date.now()
  let updated = 0
  for (const [contactId, agg] of aggregates) {
    const daysSinceLastMessage = agg.lastMessageAt
      ? (now - new Date(agg.lastMessageAt).getTime()) / (1000 * 60 * 60 * 24)
      : null
    const score = computeLeadScore({
      messageCount: agg.messageCount,
      daysSinceLastMessage,
      dealStatus: agg.dealStatus,
      dealQualified: agg.dealQualified,
      tagCount: agg.tagCount,
    })
    const { error } = await db
      .from('contacts')
      .update({ lead_score: score, lead_score_updated_at: new Date().toISOString() })
      .eq('id', contactId)
    if (!error) updated += 1
  }

  return { updated }
}
