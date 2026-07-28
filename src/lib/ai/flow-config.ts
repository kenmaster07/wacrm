import type { SupabaseClient } from '@supabase/supabase-js'
import type { FewShotExample, FlowAiConfig, FlowAiMultimediaItem } from './flow-types'

interface FlowAiConfigRow {
  id: string
  flow_id: string
  account_id: string
  is_active: boolean
  system_prompt: string | null
  provider: FlowAiConfig['provider']
  model: string | null
  intelligence_level: FlowAiConfig['intelligenceLevel']
  temperature: number
  max_tokens: number
  assistant_name: string | null
  forced_language: string | null
  welcome_message: string | null
  negative_instructions: string | null
  few_shot_examples: FewShotExample[]
  memory_window: number
  vision_enabled: boolean
  escalation_enabled: boolean
  escalation_keywords: string[]
  ai_hours_enabled: boolean
  ai_hours_start: string | null
  ai_hours_end: string | null
  voice_enabled: boolean
  voice_id: string | null
}

const CONFIG_COLUMNS =
  'id, flow_id, account_id, is_active, system_prompt, provider, model, intelligence_level, ' +
  'temperature, max_tokens, assistant_name, forced_language, welcome_message, ' +
  'negative_instructions, few_shot_examples, memory_window, vision_enabled, ' +
  'escalation_enabled, escalation_keywords, ai_hours_enabled, ai_hours_start, ai_hours_end, ' +
  'voice_enabled, voice_id'

function rowToConfig(row: FlowAiConfigRow): FlowAiConfig {
  return {
    id: row.id,
    flowId: row.flow_id,
    accountId: row.account_id,
    isActive: row.is_active,
    systemPrompt: row.system_prompt,
    provider: row.provider,
    model: row.model,
    intelligenceLevel: row.intelligence_level,
    temperature: Number(row.temperature),
    maxTokens: row.max_tokens,
    assistantName: row.assistant_name,
    forcedLanguage: row.forced_language,
    welcomeMessage: row.welcome_message,
    negativeInstructions: row.negative_instructions,
    fewShotExamples: Array.isArray(row.few_shot_examples) ? row.few_shot_examples : [],
    memoryWindow: row.memory_window,
    visionEnabled: row.vision_enabled,
    escalationEnabled: row.escalation_enabled,
    escalationKeywords: row.escalation_keywords ?? [],
    aiHoursEnabled: row.ai_hours_enabled,
    aiHoursStart: row.ai_hours_start,
    aiHoursEnd: row.ai_hours_end,
    voiceEnabled: row.voice_enabled,
    voiceId: row.voice_id,
  }
}

/**
 * Load a flow's AI config for *use* by the engine. Returns `null` when
 * there's no row or `is_active` is false — both mean "this flow has no
 * AI fallback", which the engine treats identically (fall through to
 * the normal reprompt/handoff policy).
 */
export async function loadFlowAiConfig(
  db: SupabaseClient,
  flowId: string,
  opts: { requireActive?: boolean } = {},
): Promise<FlowAiConfig | null> {
  const { requireActive = true } = opts
  const { data, error } = await db
    .from('flow_ai_config')
    .select(CONFIG_COLUMNS)
    .eq('flow_id', flowId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null

  const row = data as unknown as FlowAiConfigRow
  if (requireActive && !row.is_active) return null
  return rowToConfig(row)
}

export async function loadFlowAiMultimediaItems(
  db: SupabaseClient,
  flowAiConfigId: string,
): Promise<FlowAiMultimediaItem[]> {
  const { data, error } = await db
    .from('flow_ai_multimedia_items')
    .select('id, flow_ai_config_id, media_type, media_url, caption, response_text, trigger_mode, trigger_keywords, position')
    .eq('flow_ai_config_id', flowAiConfigId)
    .order('position')
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    flowAiConfigId: row.flow_ai_config_id,
    mediaType: row.media_type,
    mediaUrl: row.media_url,
    caption: row.caption,
    responseText: row.response_text,
    triggerMode: row.trigger_mode,
    triggerKeywords: row.trigger_keywords ?? [],
    position: row.position,
  }))
}
