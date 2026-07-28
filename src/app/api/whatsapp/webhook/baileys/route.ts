import { NextResponse, after } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { verifyBaileysServiceAuth } from '@/lib/whatsapp/baileys-auth'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { SendMessageError } from '@/lib/whatsapp/send-message'
import { runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToFlows } from '@/lib/flows/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { dispatchCampaignSmartReply } from '@/lib/campaigns/smart-reply'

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

interface BaileysInboundBody {
  account_id: string
  from: string
  message_id: string
  sender_name?: string | null
  text?: string | null
  media_url?: string | null
  media_type?: 'image' | 'video' | 'document' | 'audio' | null
  caption?: string | null
  sent_at?: string | null
}

const ALLOWED_MEDIA_TYPES = new Set(['image', 'video', 'document', 'audio'])

/**
 * POST /api/whatsapp/webhook/baileys
 *
 * Companion service → wacrm push for a customer's inbound message on
 * an unofficial QR-linked session. Mirrors the YCloud webhook's
 * inbound handling exactly (find/create contact + conversation,
 * insert the message, dispatch flows / automations / AI auto-reply)
 * so a Baileys-connected number behaves identically to a Meta/YCloud
 * one everywhere downstream — the flows engine, automations, and
 * inbox don't know or care which provider delivered the message.
 *
 * Auth: Bearer <per-account service token>, same as
 * webhook/baileys-status — see baileys-auth.ts.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as BaileysInboundBody | null
  if (!body?.account_id || !body.from || !body.message_id) {
    return NextResponse.json(
      { error: 'account_id, from, and message_id are required' },
      { status: 400 },
    )
  }

  const db = supabaseAdmin()
  const authorized = await verifyBaileysServiceAuth(
    db,
    body.account_id,
    request.headers.get('Authorization'),
  )
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Ack fast, process after — same rationale as the Meta/YCloud
  // webhooks: this MUST use `after()` so a serverless runtime keeps
  // the function alive until DB writes + dispatch complete.
  after(async () => {
    try {
      await processInboundMessage(body)
    } catch (err) {
      console.error('[baileys webhook] processing failed:', err)
    }
  })

  return NextResponse.json({ status: 'received' })
}

async function processInboundMessage(body: BaileysInboundBody) {
  const db = supabaseAdmin()

  const { data: config } = await db
    .from('whatsapp_config')
    .select('account_id, user_id')
    .eq('account_id', body.account_id)
    .eq('provider', 'baileys_qr')
    .maybeSingle()
  if (!config) {
    console.error('[baileys webhook] no baileys_qr config for account:', body.account_id)
    return
  }

  let resolved
  try {
    resolved = await resolveConversationByPhone(
      db,
      config.account_id,
      body.from,
      body.sender_name,
    )
  } catch (err) {
    if (err instanceof SendMessageError) {
      console.error('[baileys webhook] resolveConversationByPhone:', err.message)
    } else {
      console.error('[baileys webhook] resolveConversationByPhone failed:', err)
    }
    return
  }
  const { conversationId, contactId, contactCreated } = resolved

  const contentType = body.media_type && ALLOWED_MEDIA_TYPES.has(body.media_type)
    ? body.media_type
    : 'text'
  const contentText = contentType === 'text' ? body.text ?? null : body.caption ?? null
  const mediaUrl = contentType === 'text' ? null : body.media_url ?? null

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
    message_id: body.message_id,
    status: 'delivered',
    created_at: body.sent_at ? new Date(body.sent_at).toISOString() : new Date().toISOString(),
  })
  if (msgError) {
    console.error('[baileys webhook] message insert failed:', msgError)
    return
  }

  await db
    .from('conversations')
    .update({
      last_message_text: contentText || `[${contentType}]`,
      last_message_at: new Date().toISOString(),
      unread_count: (conv?.unread_count || 0) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)

  const flowResult = await dispatchInboundToFlows({
    accountId: config.account_id,
    userId: config.user_id,
    contactId,
    conversationId,
    message: {
      kind: 'text',
      text: contentText ?? '',
      meta_message_id: body.message_id,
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
    }).catch((err) => console.error('[baileys webhook] automations dispatch failed:', err))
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
    whatsapp_message_id: body.message_id,
    content_type: contentType,
    text: contentText,
  })
}
