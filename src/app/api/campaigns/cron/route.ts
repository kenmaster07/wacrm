import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendMessageToConversation, SendMessageError } from '@/lib/whatsapp/send-message'
import { resolveCardForRecipient, type MessageCard } from '@/lib/campaigns/message'
import { postCampaignCompletionWebhook } from '@/lib/campaigns/completion-webhook'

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

interface DueRecipientRow {
  id: string
  broadcast_id: string
  contact_id: string
  scheduled_at: string
}

interface CampaignRow {
  id: string
  account_id: string
  user_id: string
  template_name: string | null
  template_language: string | null
  message_cards: MessageCard[]
  completion_webhook_url: string | null
}

/** Per-tick cap — keeps one cron run inside `maxDuration` regardless
 *  of how many campaigns/recipients are due at once. A due-but-unsent
 *  recipient just waits for the next tick; `scheduled_at` already
 *  encodes the pacing, so a short delay past due time doesn't break
 *  anti-ban spacing (it only ever adds delay, never removes it). */
const BATCH_SIZE = 25

/**
 * Smart Campaign sender (Video 08 Steps 4-5's payoff): sends whatever
 * `broadcast_recipients` rows are due (`scheduled_at <= now()`), one
 * at a time, respecting the pacing `launchCampaign` precomputed.
 *
 * Deliberately reuses `sendMessageToConversation` (the same core the
 * inbox composer and public API use) instead of a campaign-specific
 * Meta client — a smart campaign therefore works over whichever
 * provider the account has connected (Meta, YCloud, or the
 * unofficial Baileys QR link) with zero extra code.
 *
 * Auth: same `AUTOMATION_CRON_SECRET` as `/api/flows/cron` and
 * `/api/automations/cron` — one secret, three independent endpoints.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const now = new Date().toISOString()

  const { data: due, error } = await db
    .from('broadcast_recipients')
    .select('id, broadcast_id, contact_id, scheduled_at')
    .eq('status', 'pending')
    .not('scheduled_at', 'is', null)
    .lte('scheduled_at', now)
    .order('scheduled_at', { ascending: true })
    .limit(BATCH_SIZE)

  if (error) {
    console.error('[campaigns-cron] due-recipient scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!due || due.length === 0) {
    return NextResponse.json({ sent: 0, failed: 0 })
  }
  const dueRows = due as DueRecipientRow[]

  const campaignIds = [...new Set(dueRows.map((r) => r.broadcast_id))]
  const { data: campaigns } = await db
    .from('broadcasts')
    .select(
      'id, account_id, user_id, template_name, template_language, message_cards, completion_webhook_url',
    )
    .in('id', campaignIds)
  const campaignById = new Map(
    ((campaigns ?? []) as CampaignRow[]).map((c) => [c.id, c]),
  )

  let sent = 0
  let failed = 0

  for (const recipient of dueRows) {
    const campaign = campaignById.get(recipient.broadcast_id as string)
    if (!campaign) {
      await db
        .from('broadcast_recipients')
        .update({ status: 'failed', error_message: 'campaign not found' })
        .eq('id', recipient.id)
      failed++
      continue
    }

    try {
      const conversationId = await findOrCreateConversationForContact(
        db,
        campaign.account_id,
        campaign.user_id,
        recipient.contact_id,
      )

      let lastMessageId: string | null = null
      const cards = (campaign.message_cards ?? []) as MessageCard[]

      if (cards.length > 0) {
        const contact = await loadContactVars(db, recipient.contact_id)
        for (const card of cards) {
          const resolved = resolveCardForRecipient(card, contact)
          const result = await sendMessageToConversation(db, campaign.account_id, {
            conversationId,
            messageType: resolved.media_url ? 'image' : 'text',
            contentText: resolved.text || undefined,
            mediaUrl: resolved.media_url ?? undefined,
          })
          lastMessageId = result.messageId
        }
      } else if (campaign.template_name) {
        const result = await sendMessageToConversation(db, campaign.account_id, {
          conversationId,
          messageType: 'template',
          templateName: campaign.template_name,
          templateLanguage: campaign.template_language || 'en_US',
        })
        lastMessageId = result.messageId
      } else {
        throw new Error('campaign has neither message_cards nor template_name')
      }

      await db
        .from('broadcast_recipients')
        .update({
          status: 'sent',
          sent_at: new Date().toISOString(),
          whatsapp_message_id: lastMessageId,
          error_message: null,
        })
        .eq('id', recipient.id)
      sent++
    } catch (err) {
      const message =
        err instanceof SendMessageError ? err.message : err instanceof Error ? err.message : String(err)
      await db
        .from('broadcast_recipients')
        .update({ status: 'failed', error_message: message })
        .eq('id', recipient.id)
      failed++
    }
  }

  // A campaign is done once it has no pending recipients left — check
  // only the campaigns touched this tick (cheap: at most BATCH_SIZE).
  for (const campaignId of campaignIds) {
    const { count } = await db
      .from('broadcast_recipients')
      .select('id', { count: 'exact', head: true })
      .eq('broadcast_id', campaignId)
      .eq('status', 'pending')
    if ((count ?? 0) > 0) continue

    const { data: updated } = await db
      .from('broadcasts')
      .update({ status: 'sent', updated_at: new Date().toISOString() })
      .eq('id', campaignId)
      .eq('status', 'sending')
      .select('id, completion_webhook_url')
      .maybeSingle()
    if (!updated) continue // already finalized by a concurrent tick

    if (updated.completion_webhook_url) {
      const stats = await loadCampaignStats(db, campaignId)
      await postCampaignCompletionWebhook(
        db,
        campaignId,
        updated.completion_webhook_url,
        'completed',
        stats,
      )
    }
  }

  return NextResponse.json({ sent, failed })
}

type Admin = ReturnType<typeof supabaseAdmin>

async function findOrCreateConversationForContact(
  db: Admin,
  accountId: string,
  userId: string,
  contactId: string,
): Promise<string> {
  const { data: existing } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .maybeSingle()
  if (existing) return existing.id

  const { data: created, error } = await db
    .from('conversations')
    .insert({ account_id: accountId, user_id: userId, contact_id: contactId })
    .select('id')
    .single()
  if (error || !created) throw new Error('Failed to create conversation for campaign send')
  return created.id
}

async function loadContactVars(db: Admin, contactId: string) {
  const { data } = await db
    .from('contacts')
    .select('name, phone, company')
    .eq('id', contactId)
    .maybeSingle()
  return { nombre: data?.name ?? null, tel: data?.phone ?? null, empresa: data?.company ?? null }
}

async function loadCampaignStats(db: Admin, campaignId: string) {
  const { data } = await db
    .from('broadcasts')
    .select('sent_count, delivered_count, read_count, replied_count, failed_count')
    .eq('id', campaignId)
    .maybeSingle()
  return {
    sent: data?.sent_count ?? 0,
    delivered: data?.delivered_count ?? 0,
    read: data?.read_count ?? 0,
    responded: data?.replied_count ?? 0,
    failed: data?.failed_count ?? 0,
    optedOut: 0,
    revenue: 0,
  }
}
