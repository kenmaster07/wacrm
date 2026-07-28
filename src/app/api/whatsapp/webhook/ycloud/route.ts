import { NextResponse, after } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import { sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils'
import { verifyYCloudWebhookSignature } from '@/lib/whatsapp/webhook-signature'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { SendMessageError } from '@/lib/whatsapp/send-message'
import { runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToFlows } from '@/lib/flows/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { dispatchCampaignSmartReply } from '@/lib/campaigns/smart-reply'

/**
 * YCloud webhook — separate endpoint from the Meta webhook
 * (`/api/whatsapp/webhook`) because the payload shape, signing scheme,
 * and per-account secret model are all different. An account's saved
 * `whatsapp_config.provider` determines which URL it's told to paste
 * into its provider's console (Meta → App Dashboard, YCloud → this
 * route); nothing here touches the Meta webhook.
 *
 * Handles two YCloud event types relevant to coexistence:
 *   - whatsapp.inbound_message.received — a customer's message. Mirrors
 *     the Meta webhook's inbound handling: find/create contact +
 *     conversation, insert the message, dispatch flows / automations /
 *     AI auto-reply.
 *   - whatsapp.smb.message.echoes — a message the business SENT from
 *     the WhatsApp Business App on the phone (not through this CRM).
 *     This is what makes coexistence show up in both places: we mirror
 *     it into `messages` as an agent-sent message so it appears in the
 *     inbox thread, but we do NOT dispatch flows/automations/AI for it
 *     (a human already handled this conversation turn from their phone).
 *
 * Other event types (status updates, etc.) are acknowledged and ignored
 * for now — a narrower scope than the Meta webhook until coexistence
 * is validated against a live account.
 */
export const maxDuration = 60

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}

interface YCloudMediaField {
  link?: string
  id?: string
  mime_type?: string
  caption?: string
  filename?: string
}

/** Fields shared by both the inbound-message and echo payloads. */
export interface YCloudMessageContent {
  id: string
  wamid?: string
  from: string
  to: string
  sendTime?: string
  type: string
  text?: { body?: string }
  image?: YCloudMediaField
  video?: YCloudMediaField
  audio?: YCloudMediaField
  document?: YCloudMediaField
  customerProfile?: { name?: string; username?: string }
}

interface YCloudWebhookBody {
  id: string
  type: string
  whatsappInboundMessage?: YCloudMessageContent
  whatsappMessage?: YCloudMessageContent
}

const ALLOWED_CONTENT_TYPES = new Set([
  'text',
  'image',
  'document',
  'audio',
  'video',
  'location',
  'template',
  'interactive',
])

export function parseYCloudContent(msg: YCloudMessageContent): {
  contentType: string
  contentText: string | null
  mediaUrl: string | null
} {
  const contentType = ALLOWED_CONTENT_TYPES.has(msg.type) ? msg.type : 'text'

  if (msg.type === 'text') {
    return { contentType, contentText: msg.text?.body ?? null, mediaUrl: null }
  }

  const media = msg.image ?? msg.video ?? msg.audio ?? msg.document
  if (media) {
    return {
      contentType,
      contentText: media.caption ?? null,
      // YCloud returns a directly-fetchable link (short-lived without
      // auth per their docs; needs the API key after ~30 days). Stored
      // as-is for now — a proxy/refresh step is a follow-up if links
      // expire before the inbox renders them.
      mediaUrl: media.link ?? null,
    }
  }

  return { contentType: 'text', contentText: null, mediaUrl: null }
}

/** Mirrors the Meta webhook's local helper of the same purpose — kept
 *  duplicated (not extracted) so this file has zero coupling to the
 *  Meta route while both providers stabilize. */
async function flagBroadcastReplyIfAny(accountId: string, contactId: string) {
  try {
    const db = supabaseAdmin()
    const { data: recs, error } = await db
      .from('broadcast_recipients')
      .select('id, status, broadcast_id, broadcasts!inner(account_id)')
      .eq('contact_id', contactId)
      .eq('broadcasts.account_id', accountId)
      .in('status', ['sent', 'delivered', 'read'])
      .order('created_at', { ascending: false })
      .limit(1)
    if (error || !recs || recs.length === 0) return
    const row = recs[0]
    await db
      .from('broadcast_recipients')
      .update({ status: 'replied', replied_at: new Date().toISOString() })
      .eq('id', row.id)
  } catch (err) {
    console.error('[ycloud webhook] flagBroadcastReplyIfAny failed:', err)
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text()
  const signatureHeader = request.headers.get('YCloud-Signature')

  let body: YCloudWebhookBody
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  // The business phone number this event is for — used ONLY as a
  // lookup key to find which account's config (and per-account
  // webhook_secret) applies. Reading it before verification is safe;
  // no side effect runs on this data until the signature check passes
  // below.
  const msg = body.whatsappInboundMessage ?? body.whatsappMessage
  const businessNumber =
    body.whatsappInboundMessage?.to ?? body.whatsappMessage?.from
  if (!msg || !businessNumber) {
    // Unrecognised or irrelevant event shape — ack so YCloud doesn't retry.
    return NextResponse.json({ status: 'ignored' }, { status: 200 })
  }

  const phoneNumberId = sanitizePhoneForMeta(businessNumber)
  const { data: config, error: configError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('*')
    .eq('provider', 'ycloud')
    .eq('phone_number_id', phoneNumberId)
    .maybeSingle()

  if (configError || !config) {
    console.error('[ycloud webhook] no config found for number:', phoneNumberId)
    return NextResponse.json({ status: 'ignored' }, { status: 200 })
  }

  let webhookSecret: string | null = null
  try {
    webhookSecret = config.webhook_secret
      ? decrypt(config.webhook_secret)
      : null
  } catch (err) {
    console.error('[ycloud webhook] failed to decrypt webhook_secret:', err)
  }

  if (!verifyYCloudWebhookSignature(rawBody, signatureHeader, webhookSecret)) {
    console.warn('[ycloud webhook] rejected request with invalid signature')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  // Ack fast, process after — same rationale as the Meta webhook: this
  // MUST use `after()` (not a detached promise) so a serverless runtime
  // keeps the function alive until DB writes complete.
  after(async () => {
    try {
      if (body.type === 'whatsapp.inbound_message.received') {
        await processInboundMessage(msg, config)
      } else if (body.type === 'whatsapp.smb.message.echoes') {
        await processEcho(msg, config)
      }
      // Other event types (status updates, etc.) are acknowledged but
      // not yet handled — narrower scope until validated live.
    } catch (err) {
      console.error('[ycloud webhook] processing failed:', err)
    }
  })

  return NextResponse.json({ status: 'received' }, { status: 200 })
}

/**
 * A customer's inbound message. Mirrors the Meta webhook's
 * `processMessage`: resolve contact + conversation, insert the message,
 * dispatch flows / automations / AI auto-reply.
 */
async function processInboundMessage(
  msg: YCloudMessageContent,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: any,
) {
  const db = supabaseAdmin()
  const customerName =
    msg.customerProfile?.name || msg.customerProfile?.username || msg.from

  let resolved
  try {
    resolved = await resolveConversationByPhone(
      db,
      config.account_id,
      msg.from,
      customerName,
    )
  } catch (err) {
    if (err instanceof SendMessageError) {
      console.error('[ycloud webhook] resolveConversationByPhone:', err.message)
    } else {
      console.error('[ycloud webhook] resolveConversationByPhone failed:', err)
    }
    return
  }
  const { conversationId, contactId, contactCreated } = resolved

  const { contentType, contentText, mediaUrl } = parseYCloudContent(msg)

  const { count: priorCount } = await db
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
  const isFirstInboundMessage = (priorCount ?? 0) === 0

  const { data: conv } = await db
    .from('conversations')
    .select('unread_count')
    .eq('id', conversationId)
    .maybeSingle()

  const { error: msgError } = await db.from('messages').insert({
    conversation_id: conversationId,
    sender_type: 'customer',
    content_type: contentType,
    content_text: contentText,
    media_url: mediaUrl,
    message_id: msg.wamid ?? msg.id,
    status: 'delivered',
    created_at: msg.sendTime ? new Date(msg.sendTime).toISOString() : new Date().toISOString(),
  })
  if (msgError) {
    console.error('[ycloud webhook] message insert failed:', msgError)
    return
  }

  await db
    .from('conversations')
    .update({
      last_message_text: contentText || `[${msg.type}]`,
      last_message_at: new Date().toISOString(),
      unread_count: (conv?.unread_count || 0) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)

  await flagBroadcastReplyIfAny(config.account_id, contactId)

  const flowResult = await dispatchInboundToFlows({
    accountId: config.account_id,
    userId: config.user_id,
    contactId,
    conversationId,
    message: {
      kind: 'text',
      text: contentText ?? '',
      meta_message_id: msg.wamid ?? msg.id,
    },
    isFirstInboundMessage,
  })
  const flowConsumed = flowResult.consumed

  const inboundText = contentText ?? ''
  const automationTriggers: (
    | 'new_contact_created'
    | 'first_inbound_message'
    | 'new_message_received'
    | 'keyword_match'
  )[] = []
  if (!flowConsumed) {
    automationTriggers.push('new_message_received', 'keyword_match')
  }
  if (contactCreated) automationTriggers.unshift('new_contact_created')
  if (isFirstInboundMessage) automationTriggers.unshift('first_inbound_message')
  for (const triggerType of automationTriggers) {
    runAutomationsForTrigger({
      accountId: config.account_id,
      triggerType,
      contactId,
      context: { message_text: inboundText, conversation_id: conversationId },
    }).catch((err) => console.error('[ycloud webhook] automations dispatch failed:', err))
  }

  if (!flowConsumed && inboundText.trim()) {
    await dispatchInboundToAiReply({
      accountId: config.account_id,
      conversationId,
      contactId,
      configOwnerUserId: config.user_id,
    })
  }

  if (!flowConsumed && inboundText.trim()) {
    await dispatchCampaignSmartReply({
      db,
      accountId: config.account_id,
      contactId,
      conversationId,
      messageText: inboundText,
      triggeredByUserId: config.user_id,
    })
  }

  await dispatchWebhookEvent(db, config.account_id, 'message.received', {
    conversation_id: conversationId,
    contact_id: contactId,
    whatsapp_message_id: msg.wamid ?? msg.id,
    content_type: contentType,
    text: contentText,
  })
}

/**
 * Coexistence echo: the business sent this message from the WhatsApp
 * Business App on the phone, not through this CRM. We mirror it into
 * `messages` as an agent-sent message (same convention as a manual
 * inbox send — see `send-message.ts`) so both surfaces show the same
 * thread. No flows / automations / AI dispatch: a human already
 * answered this turn from their phone.
 */
async function processEcho(
  msg: YCloudMessageContent,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: any,
) {
  const db = supabaseAdmin()
  // The echo's customer is `to` (business → customer), the mirror image
  // of an inbound message's `from`.
  const customerName = msg.customerProfile?.username || msg.to

  let resolved
  try {
    resolved = await resolveConversationByPhone(
      db,
      config.account_id,
      msg.to,
      customerName,
    )
  } catch (err) {
    if (err instanceof SendMessageError) {
      console.error('[ycloud webhook] echo resolveConversationByPhone:', err.message)
    } else {
      console.error('[ycloud webhook] echo resolveConversationByPhone failed:', err)
    }
    return
  }
  const { conversationId } = resolved

  const { contentType, contentText, mediaUrl } = parseYCloudContent(msg)

  const { error: msgError } = await db.from('messages').insert({
    conversation_id: conversationId,
    sender_type: 'agent',
    content_type: contentType,
    content_text: contentText,
    media_url: mediaUrl,
    message_id: msg.wamid ?? msg.id,
    status: 'sent',
    created_at: msg.sendTime ? new Date(msg.sendTime).toISOString() : new Date().toISOString(),
  })
  if (msgError) {
    console.error('[ycloud webhook] echo message insert failed:', msgError)
    return
  }

  // Mirrors the manual-send convention (send-message.ts): bump the
  // preview fields, leave unread_count untouched — this is an outbound
  // message, not something the account needs to "catch up on".
  await db
    .from('conversations')
    .update({
      last_message_text: contentText || `[${msg.type}]`,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)
}
