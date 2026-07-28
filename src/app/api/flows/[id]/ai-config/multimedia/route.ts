import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import type { FlowAiMultimediaTriggerMode } from '@/lib/ai/flow-types'

const ITEM_COLUMNS =
  'id, flow_ai_config_id, media_type, media_url, caption, response_text, trigger_mode, trigger_keywords, position'

async function resolveFlowAndConfigId(
  supabase: Awaited<ReturnType<typeof getCurrentAccount>>['supabase'],
  accountId: string,
  flowId: string,
): Promise<string | null> {
  const { data: flow } = await supabase
    .from('flows')
    .select('id')
    .eq('id', flowId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!flow) return null

  const { data: config } = await supabase
    .from('flow_ai_config')
    .select('id')
    .eq('flow_id', flowId)
    .maybeSingle()
  return config?.id ?? null
}

/**
 * GET /api/flows/[id]/ai-config/multimedia
 *
 * Multimedia tab's item list — ChatPro's 3-trigger-mode media catalog
 * (keywords / always / manual).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { id: flowId } = await context.params

    const configId = await resolveFlowAndConfigId(supabase, accountId, flowId)
    if (!configId) return NextResponse.json({ items: [] })

    const { data, error } = await supabase
      .from('flow_ai_multimedia_items')
      .select(ITEM_COLUMNS)
      .eq('flow_ai_config_id', configId)
      .order('position')
    if (error) {
      console.error('[ai-config/multimedia GET] fetch error:', error)
      return NextResponse.json({ error: 'Failed to load items' }, { status: 500 })
    }
    return NextResponse.json({ items: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

interface MultimediaPostBody {
  media_type: 'image' | 'video' | 'audio' | 'document'
  media_url: string
  caption?: string | null
  response_text?: string | null
  trigger_mode?: FlowAiMultimediaTriggerMode
  trigger_keywords?: string[]
}

/**
 * POST /api/flows/[id]/ai-config/multimedia  (admin+)
 *
 * Limit of 20 items and the 3MB/15MB size caps from the ChatPro spec
 * are enforced by the upload step (media-assets), not here — this
 * route only persists the reference + trigger config. Auto-creates
 * the parent `flow_ai_config` row (defaults, inactive) if the admin
 * adds a media item before touching any other tab.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id: flowId } = await context.params

    const { data: flow } = await supabase
      .from('flows')
      .select('id')
      .eq('id', flowId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as MultimediaPostBody | null
    if (!body?.media_type || !body.media_url) {
      return NextResponse.json(
        { error: 'media_type and media_url are required' },
        { status: 400 },
      )
    }

    let { data: config } = await supabase
      .from('flow_ai_config')
      .select('id')
      .eq('flow_id', flowId)
      .maybeSingle()
    if (!config) {
      const { data: created, error: createErr } = await supabase
        .from('flow_ai_config')
        .insert({ flow_id: flowId, account_id: accountId })
        .select('id')
        .single()
      if (createErr || !created) {
        console.error('[ai-config/multimedia POST] config create error:', createErr)
        return NextResponse.json({ error: 'Failed to create AI config' }, { status: 500 })
      }
      config = created
    }

    const { count } = await supabase
      .from('flow_ai_multimedia_items')
      .select('id', { count: 'exact', head: true })
      .eq('flow_ai_config_id', config.id)
    if ((count ?? 0) >= 20) {
      return NextResponse.json(
        { error: 'Maximum of 20 multimedia items per flow' },
        { status: 422 },
      )
    }

    const { data, error } = await supabase
      .from('flow_ai_multimedia_items')
      .insert({
        flow_ai_config_id: config.id,
        account_id: accountId,
        media_type: body.media_type,
        media_url: body.media_url,
        caption: body.caption ?? null,
        response_text: body.response_text ?? null,
        trigger_mode: body.trigger_mode ?? 'always',
        trigger_keywords: body.trigger_keywords ?? [],
        position: count ?? 0,
      })
      .select(ITEM_COLUMNS)
      .single()
    if (error) {
      console.error('[ai-config/multimedia POST] insert error:', error)
      return NextResponse.json({ error: 'Failed to add item' }, { status: 500 })
    }
    return NextResponse.json({ success: true, item: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
