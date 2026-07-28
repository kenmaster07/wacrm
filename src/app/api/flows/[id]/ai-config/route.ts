import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import type { FewShotExample, FlowAiIntelligenceLevel, FlowAiProvider } from '@/lib/ai/flow-types'

const CONFIG_COLUMNS =
  'id, flow_id, account_id, is_active, system_prompt, provider, model, intelligence_level, ' +
  'temperature, max_tokens, assistant_name, forced_language, welcome_message, ' +
  'negative_instructions, few_shot_examples, memory_window, vision_enabled, ' +
  'escalation_enabled, escalation_keywords, ai_hours_enabled, ai_hours_start, ai_hours_end, ' +
  'voice_enabled, voice_id'

/**
 * GET /api/flows/[id]/ai-config
 *
 * The 8-tab AI configuration panel's read side. Any account member
 * (viewer+) may read — same RLS class as the flow itself.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { id: flowId } = await context.params

    const { data: flow } = await supabase
      .from('flows')
      .select('id')
      .eq('id', flowId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

    const { data, error } = await supabase
      .from('flow_ai_config')
      .select(CONFIG_COLUMNS)
      .eq('flow_id', flowId)
      .maybeSingle()
    if (error) {
      console.error('[flows/ai-config GET] fetch error:', error)
      return NextResponse.json({ error: 'Failed to load AI config' }, { status: 500 })
    }

    if (!data) return NextResponse.json({ configured: false })
    return NextResponse.json({ configured: true, config: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

interface AiConfigPutBody {
  is_active?: boolean
  system_prompt?: string | null
  provider?: FlowAiProvider
  model?: string | null
  intelligence_level?: FlowAiIntelligenceLevel
  temperature?: number
  max_tokens?: number
  assistant_name?: string | null
  forced_language?: string | null
  welcome_message?: string | null
  negative_instructions?: string | null
  few_shot_examples?: FewShotExample[]
  memory_window?: number
  vision_enabled?: boolean
  escalation_enabled?: boolean
  escalation_keywords?: string[]
  ai_hours_enabled?: boolean
  ai_hours_start?: string | null
  ai_hours_end?: string | null
  voice_enabled?: boolean
  voice_id?: string | null
}

const WRITABLE_FIELDS: (keyof AiConfigPutBody)[] = [
  'is_active',
  'system_prompt',
  'provider',
  'model',
  'intelligence_level',
  'temperature',
  'max_tokens',
  'assistant_name',
  'forced_language',
  'welcome_message',
  'negative_instructions',
  'few_shot_examples',
  'memory_window',
  'vision_enabled',
  'escalation_enabled',
  'escalation_keywords',
  'ai_hours_enabled',
  'ai_hours_start',
  'ai_hours_end',
  'voice_enabled',
  'voice_id',
]

/**
 * PUT /api/flows/[id]/ai-config  (admin+)
 *
 * Upserts the flow's AI config — one row per flow. Only the fields
 * present in the body are written (partial update), so each tab in
 * the panel can save independently without clobbering the others.
 */
export async function PUT(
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

    const body = (await request.json().catch(() => null)) as AiConfigPutBody | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    for (const field of WRITABLE_FIELDS) {
      if (field in body) patch[field] = body[field]
    }

    const { data: existing } = await supabase
      .from('flow_ai_config')
      .select('id')
      .eq('flow_id', flowId)
      .maybeSingle()

    if (existing) {
      const { data, error } = await supabase
        .from('flow_ai_config')
        .update(patch)
        .eq('flow_id', flowId)
        .select(CONFIG_COLUMNS)
        .single()
      if (error) {
        console.error('[flows/ai-config PUT] update error:', error)
        return NextResponse.json({ error: 'Failed to save AI config' }, { status: 500 })
      }
      return NextResponse.json({ success: true, config: data })
    }

    const { data, error } = await supabase
      .from('flow_ai_config')
      .insert({ flow_id: flowId, account_id: accountId, ...patch })
      .select(CONFIG_COLUMNS)
      .single()
    if (error) {
      console.error('[flows/ai-config PUT] insert error:', error)
      return NextResponse.json({ error: 'Failed to save AI config' }, { status: 500 })
    }
    return NextResponse.json({ success: true, config: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
