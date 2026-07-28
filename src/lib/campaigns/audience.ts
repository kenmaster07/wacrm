import type { SupabaseClient } from '@supabase/supabase-js'

export type CampaignSegmentType = 'all' | 'active_conversation' | 'inactive_30d' | 'by_tag'

export interface AudienceFilter {
  segmentType: CampaignSegmentType
  segmentTagId?: string | null
  /** Sub-filter within `by_tag`: contact must also have a flow_run for this flow. */
  segmentFlowId?: string | null
  respectOptOut: boolean
}

/**
 * Shared audience resolver — the wizard's Step 3 "Calcular alcance"
 * button and the launch step (`launch.ts`) both call this so the
 * estimate a user sees is exactly what gets messaged, instead of the
 * two independently-reimplemented estimates the old broadcast wizard
 * had (step2/step4 each computed their own count).
 *
 * "active_conversation" == contacts with a message in the last 24h —
 * deliberately the same window as WhatsApp's customer-service session
 * window, so this segment is exactly "who I'm currently allowed to
 * free-text message" on Meta/YCloud without an approved template.
 */
export async function resolveAudienceContactIds(
  db: SupabaseClient,
  accountId: string,
  filter: AudienceFilter,
): Promise<string[]> {
  let contactIds: string[]

  switch (filter.segmentType) {
    case 'active_conversation': {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const { data } = await db
        .from('conversations')
        .select('contact_id')
        .eq('account_id', accountId)
        .gte('last_message_at', cutoff)
      contactIds = [...new Set((data ?? []).map((r) => r.contact_id as string))]
      break
    }
    case 'inactive_30d': {
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      const [{ data: all }, { data: recent }] = await Promise.all([
        db.from('contacts').select('id').eq('account_id', accountId),
        db
          .from('conversations')
          .select('contact_id')
          .eq('account_id', accountId)
          .gte('last_message_at', cutoff),
      ])
      const recentIds = new Set((recent ?? []).map((r) => r.contact_id as string))
      contactIds = (all ?? []).map((c) => c.id as string).filter((id) => !recentIds.has(id))
      break
    }
    case 'by_tag': {
      if (!filter.segmentTagId) {
        contactIds = []
        break
      }
      const { data: tagged } = await db
        .from('contact_tags')
        .select('contact_id')
        .eq('tag_id', filter.segmentTagId)
      let ids = [...new Set((tagged ?? []).map((r) => r.contact_id as string))]

      if (filter.segmentFlowId && ids.length > 0) {
        const { data: ran } = await db
          .from('flow_runs')
          .select('contact_id')
          .eq('flow_id', filter.segmentFlowId)
          .in('contact_id', ids)
        const ranIds = new Set((ran ?? []).map((r) => r.contact_id as string).filter(Boolean))
        ids = ids.filter((id) => ranIds.has(id))
      }
      contactIds = ids
      break
    }
    case 'all':
    default: {
      const { data } = await db.from('contacts').select('id').eq('account_id', accountId)
      contactIds = (data ?? []).map((c) => c.id as string)
      break
    }
  }

  if (filter.respectOptOut && contactIds.length > 0) {
    const { data: optedOut } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', accountId)
      .eq('opted_out', true)
      .in('id', contactIds)
    const excluded = new Set((optedOut ?? []).map((c) => c.id as string))
    contactIds = contactIds.filter((id) => !excluded.has(id))
  }

  return contactIds
}

export async function estimateAudience(
  db: SupabaseClient,
  accountId: string,
  filter: AudienceFilter,
): Promise<number> {
  const ids = await resolveAudienceContactIds(db, accountId, filter)
  return ids.length
}
