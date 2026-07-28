import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { loadFlowAiConfig } from './flow-config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { generateReply } from './generate'
import { buildSystemPrompt } from './defaults'
import { latestUserMessage } from './query'
import { engineSendText } from '@/lib/flows/meta-send'
import type { ChatMessage } from './types'
import type { FlowAiConfig } from './flow-types'

export type FlowAiReplyOutcome = 'replied' | 'handoff' | 'skip'

interface DispatchFlowAiReplyArgs {
  accountId: string
  flowId: string
  conversationId: string
  contactId: string
  /** Sender-of-record for the outbound send, same convention as
   *  `dispatchInboundToAiReply` — the flow's `user_id`. */
  configOwnerUserId: string
}

/** `start`/`end` are "HH:MM" in UTC — no per-account timezone stored
 *  yet, so a business outside UTC needs to account for the offset when
 *  picking hours. A real timezone field is a natural follow-up. */
function withinAiHours(start: string | null, end: string | null): boolean {
  if (!start || !end) return true
  const now = new Date()
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  const [startH, startM] = start.split(':').map(Number)
  const [endH, endM] = end.split(':').map(Number)
  const startMinutes = startH * 60 + startM
  const endMinutes = endH * 60 + endM
  if (startMinutes <= endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes
  }
  return nowMinutes >= startMinutes || nowMinutes < endMinutes // wraps past midnight
}

function matchesEscalationKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase()
  return keywords.some((k) => k.trim() && lower.includes(k.trim().toLowerCase()))
}

/** The flow-specific slice of the system prompt — name, forced
 *  language, the flow's own prompt text, negative instructions, and
 *  few-shot examples. Handed to `buildSystemPrompt` as `userPrompt` so
 *  the shared scaffold (guidelines + handoff-sentinel instructions)
 *  still applies, same as the account-level auto-reply bot. */
function buildFlowPromptSection(config: FlowAiConfig): string {
  const parts: string[] = []
  if (config.assistantName) parts.push(`Your name is ${config.assistantName}.`)
  if (config.forcedLanguage) {
    parts.push(
      `Always reply in ${config.forcedLanguage}, regardless of what language the customer writes in.`,
    )
  }
  if (config.systemPrompt?.trim()) parts.push(config.systemPrompt.trim())
  if (config.negativeInstructions?.trim()) {
    parts.push(`Never do the following: ${config.negativeInstructions.trim()}`)
  }
  const examples = config.fewShotExamples
    .filter((e) => e.user?.trim() && e.assistant?.trim())
    .map((e) => `Customer: ${e.user.trim()}\nYou: ${e.assistant.trim()}`)
    .join('\n\n')
  if (examples) parts.push(`Example exchanges to match the tone of:\n\n${examples}`)
  return parts.join('\n\n')
}

/**
 * AI fallback for an active flow run whose current node's reply didn't
 * match anything the graph expects. Invoked from the flow engine's
 * fallback branch (`handleReplyForActiveRun` in engine.ts) — a real
 * alternative to blindly reprompting/handing-off when the flow's rigid
 * node graph doesn't cover what the customer actually said, per the
 * ChatPro Video 3 "Prompt" tab ("IA activa en este flujo").
 *
 * Layers the flow's `flow_ai_config` (prompt, persona, memory window,
 * tuning) on top of the account's `ai_configs` (the actual BYO
 * provider key — a flow never stores its own key). Never throws: a
 * failing/slow LLM call must not break the flow engine's fallback
 * path, so any failure degrades to 'skip' (the caller's existing
 * reprompt/handoff policy takes over unchanged).
 */
export async function dispatchFlowAiReply(
  args: DispatchFlowAiReplyArgs,
): Promise<FlowAiReplyOutcome> {
  const { accountId, flowId, conversationId, contactId, configOwnerUserId } = args
  try {
    const db = supabaseAdmin()

    const flowConfig = await loadFlowAiConfig(db, flowId)
    if (!flowConfig) return 'skip'

    if (
      flowConfig.aiHoursEnabled &&
      !withinAiHours(flowConfig.aiHoursStart, flowConfig.aiHoursEnd)
    ) {
      return 'skip'
    }

    // requireActive:false — the flow's own `is_active` (checked above)
    // is the gate here, independent of the account's draft/auto-reply
    // master switch. Only the key/provider/embeddings key are needed.
    const accountConfig = await loadAiConfig(db, accountId, { requireActive: false })
    if (!accountConfig) {
      console.warn(
        `[flow ai] flow ${flowId} has AI active but account ${accountId} has no ai_configs key saved — skipping.`,
      )
      return 'skip'
    }

    const messages = await buildConversationContext(db, conversationId)
    if (messages.length === 0) return 'skip'

    if (flowConfig.escalationEnabled) {
      const lastCustomerText = latestUserMessage(messages)
      if (
        lastCustomerText &&
        matchesEscalationKeyword(lastCustomerText, flowConfig.escalationKeywords)
      ) {
        return 'handoff'
      }
    }

    // Only the account's actually-configured provider has a usable
    // key today. A flow selecting a different provider than the
    // account's falls through to the normal fallback policy rather
    // than firing a request with a mismatched key — full per-flow
    // key/provider selection is Video 09's scope (multi-provider +
    // key rotation).
    const effectiveProvider =
      flowConfig.provider === 'auto' || flowConfig.provider === accountConfig.provider
        ? accountConfig.provider
        : null
    if (!effectiveProvider) {
      console.warn(
        `[flow ai] flow ${flowId} selected provider "${flowConfig.provider}" but account is configured for "${accountConfig.provider}" — skipping until multi-provider keys land.`,
      )
      return 'skip'
    }

    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      accountConfig,
      latestUserMessage(messages),
    )
    const systemPrompt = buildSystemPrompt({
      userPrompt: buildFlowPromptSection(flowConfig),
      mode: 'auto_reply',
      knowledge,
    })

    // "Memoria": window of recent exchanges, not raw message count —
    // an exchange is roughly a user+assistant pair, so *2.
    const windowedMessages: ChatMessage[] = messages.slice(-flowConfig.memoryWindow * 2)

    const { text, handoff } = await generateReply({
      config: {
        ...accountConfig,
        provider: effectiveProvider,
        model: flowConfig.model || accountConfig.model,
      },
      systemPrompt,
      messages: windowedMessages,
      temperature: flowConfig.temperature,
      maxTokens: flowConfig.maxTokens,
    })

    if (handoff || !text) return 'handoff'

    await engineSendText({
      accountId,
      userId: configOwnerUserId,
      conversationId,
      contactId,
      text,
    })
    return 'replied'
  } catch (err) {
    console.error('[flow ai] dispatchFlowAiReply failed:', err)
    return 'skip'
  }
}
