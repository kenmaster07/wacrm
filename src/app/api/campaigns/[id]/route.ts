import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

const ALL_COLUMNS =
  'id, name, campaign_type, event_trigger, status, template_name, template_language, ' +
  'message_cards, segment_type, segment_tag_id, segment_flow_id, respect_opt_out, ' +
  'delay_min_seconds, delay_max_seconds, daily_limit, send_window_start, send_window_end, ' +
  'smart_reply_enabled, smart_reply_keywords, smart_reply_flow_id, drip_campaign_steps, ' +
  'completion_webhook_url, total_recipients, sent_count, delivered_count, read_count, ' +
  'replied_count, failed_count, created_at'

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await context.params
    const { data, error } = await supabase
      .from('broadcasts')
      .select(ALL_COLUMNS)
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })
    return NextResponse.json({ campaign: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

interface CampaignPatchBody {
  name?: string
  campaign_type?: 'broadcast' | 'sequence' | 'ab_test'
  event_trigger?: string | null
  template_name?: string | null
  template_language?: string | null
  message_cards?: { text: string; media_url?: string | null }[]
  segment_type?: 'all' | 'active_conversation' | 'inactive_30d' | 'by_tag'
  segment_tag_id?: string | null
  segment_flow_id?: string | null
  respect_opt_out?: boolean
  delay_min_seconds?: number
  delay_max_seconds?: number
  daily_limit?: number
  send_window_start?: string | null
  send_window_end?: string | null
  smart_reply_enabled?: boolean
  smart_reply_keywords?: string[]
  smart_reply_flow_id?: string | null
  drip_campaign_steps?: unknown[]
  completion_webhook_url?: string | null
}

const WRITABLE_FIELDS: (keyof CampaignPatchBody)[] = [
  'name',
  'campaign_type',
  'event_trigger',
  'template_name',
  'template_language',
  'message_cards',
  'segment_type',
  'segment_tag_id',
  'segment_flow_id',
  'respect_opt_out',
  'delay_min_seconds',
  'delay_max_seconds',
  'daily_limit',
  'send_window_start',
  'send_window_end',
  'smart_reply_enabled',
  'smart_reply_keywords',
  'smart_reply_flow_id',
  'drip_campaign_steps',
  'completion_webhook_url',
]

/** PUT /api/campaigns/[id] — partial update, one wizard step at a time.
 *  Only editable while the campaign is still `draft` — once launched
 *  the recipient list is already materialized, so changing the
 *  audience/message underneath it would desync `broadcast_recipients`. */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await context.params

    const { data: existing } = await supabase
      .from('broadcasts')
      .select('id, status')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!existing) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })
    if (existing.status !== 'draft') {
      return NextResponse.json(
        { error: 'Only draft campaigns can be edited' },
        { status: 422 },
      )
    }

    const body = (await request.json().catch(() => null)) as CampaignPatchBody | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    for (const field of WRITABLE_FIELDS) {
      if (field in body) patch[field] = body[field]
    }
    if (
      patch.delay_min_seconds !== undefined &&
      patch.delay_max_seconds !== undefined &&
      (patch.delay_min_seconds as number) > (patch.delay_max_seconds as number)
    ) {
      return NextResponse.json(
        { error: 'delay_min_seconds cannot exceed delay_max_seconds' },
        { status: 400 },
      )
    }

    const { data, error } = await supabase
      .from('broadcasts')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select(ALL_COLUMNS)
      .single()
    if (error) {
      console.error('[campaigns/[id] PUT] update error:', error)
      return NextResponse.json({ error: 'Failed to save campaign' }, { status: 500 })
    }
    return NextResponse.json({ success: true, campaign: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await context.params
    const { error } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
      .eq('status', 'draft')
    if (error) return NextResponse.json({ error: 'Failed to delete campaign' }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
