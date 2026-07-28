import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { launchCampaign } from '@/lib/campaigns/launch'

interface CampaignDraftRow {
  id: string
  status: string
  template_name: string | null
  message_cards: unknown[]
  segment_type: 'all' | 'active_conversation' | 'inactive_30d' | 'by_tag'
  segment_tag_id: string | null
  segment_flow_id: string | null
  respect_opt_out: boolean
  delay_min_seconds: number
  delay_max_seconds: number
  daily_limit: number
  send_window_start: string | null
  send_window_end: string | null
}

/**
 * POST /api/campaigns/[id]/launch
 *
 * Irreversible once called — the wizard's Step 4 warning ("El envío
 * comenzará inmediatamente. No se puede deshacer") is enforced here,
 * not just copy: this resolves the audience, materializes
 * `broadcast_recipients` with paced `scheduled_at` timestamps, and
 * flips the campaign to `sending`. `/api/campaigns/cron` does the
 * actual sending as rows become due.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await context.params

    const { data: campaignRow } = await supabase
      .from('broadcasts')
      .select(
        'id, status, template_name, message_cards, segment_type, segment_tag_id, segment_flow_id, ' +
          'respect_opt_out, delay_min_seconds, delay_max_seconds, daily_limit, send_window_start, send_window_end',
      )
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    const campaign = campaignRow as unknown as CampaignDraftRow | null
    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })
    if (campaign.status !== 'draft') {
      return NextResponse.json(
        { error: 'Campaign already launched' },
        { status: 422 },
      )
    }
    const hasCards = Array.isArray(campaign.message_cards) && campaign.message_cards.length > 0
    if (!hasCards && !campaign.template_name) {
      return NextResponse.json(
        { error: 'Add at least one message card or select a template before launching' },
        { status: 422 },
      )
    }

    const result = await launchCampaign(
      supabase,
      accountId,
      id,
      {
        segmentType: campaign.segment_type,
        segmentTagId: campaign.segment_tag_id,
        segmentFlowId: campaign.segment_flow_id,
        respectOptOut: campaign.respect_opt_out,
      },
      {
        delayMinSeconds: campaign.delay_min_seconds,
        delayMaxSeconds: campaign.delay_max_seconds,
        dailyLimit: campaign.daily_limit,
        sendWindowStart: campaign.send_window_start,
        sendWindowEnd: campaign.send_window_end,
      },
    )

    if (result.recipientCount === 0) {
      return NextResponse.json(
        { error: 'No recipients matched this audience — campaign was not launched' },
        { status: 422 },
      )
    }
    return NextResponse.json({ success: true, recipient_count: result.recipientCount })
  } catch (err) {
    return toErrorResponse(err)
  }
}
