import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMessageToConversation, SendMessageError } from '@/lib/whatsapp/send-message'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import {
  dailyLimitForDay,
  computeWarmupScore,
  TEMPLATES,
  type WarmupTemplate,
  type WarmupMode,
} from './templates'

export interface WarmupSessionRow {
  id: string
  account_id: string
  template: WarmupTemplate
  mode: WarmupMode
  status: 'idle' | 'running' | 'paused' | 'completed'
  day: number
  sent_today: number
  total_sent: number
  send_window_start: string
  send_window_end: string
  pause_weekends: boolean
  last_sent_at: string | null
  last_day_rollover_at: string | null
}

function withinWindow(session: WarmupSessionRow, now: Date): boolean {
  if (session.pause_weekends) {
    const day = now.getUTCDay() // 0 = Sunday, 6 = Saturday
    if (day === 0 || day === 6) return false
  }
  const [startH, startM] = session.send_window_start.split(':').map(Number)
  const [endH, endM] = session.send_window_end.split(':').map(Number)
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  const startMinutes = startH * 60 + startM
  const endMinutes = endH * 60 + endM
  return nowMinutes >= startMinutes && nowMinutes < endMinutes
}

async function rolloverDayIfNeeded(
  db: SupabaseClient,
  session: WarmupSessionRow,
  now: Date,
): Promise<WarmupSessionRow> {
  const today = now.toISOString().slice(0, 10)
  if (session.last_day_rollover_at === today) return session

  // First tick ever, or a new calendar day — advance the day counter
  // (but not past day 1 on the very first tick) and reset the daily
  // counter.
  const isFirstTick = session.last_day_rollover_at === null
  const nextDay = isFirstTick ? session.day : session.day + 1

  const { data } = await db
    .from('warmup_sessions')
    .update({ day: nextDay, sent_today: 0, last_day_rollover_at: today })
    .eq('id', session.id)
    .select('*')
    .single()
  return (data as WarmupSessionRow) ?? { ...session, day: nextDay, sent_today: 0, last_day_rollover_at: today }
}

async function pickRecipient(
  db: SupabaseClient,
  session: WarmupSessionRow,
): Promise<string | null> {
  if (session.mode === 'seed_numbers') {
    const { data } = await db
      .from('warmup_seed_numbers')
      .select('phone')
      .eq('session_id', session.id)
    const phones = (data ?? []).map((r) => r.phone as string)
    if (phones.length === 0) return null
    return phones[Math.floor(Math.random() * phones.length)]
  }

  // my_contacts: random contact from the CRM.
  const { data } = await db
    .from('contacts')
    .select('phone')
    .eq('account_id', session.account_id)
    .limit(200)
  const phones = (data ?? []).map((r) => r.phone as string).filter(Boolean)
  if (phones.length === 0) return null
  return phones[Math.floor(Math.random() * phones.length)]
}

async function pickMessage(
  db: SupabaseClient,
  sessionId: string,
): Promise<{ id: string; text: string; usageCount: number } | null> {
  const { data } = await db
    .from('warmup_messages')
    .select('id, text, usage_count')
    .eq('session_id', sessionId)
    .order('usage_count', { ascending: true })
    .limit(5)
  const candidates = data ?? []
  if (candidates.length === 0) return null
  // Weight toward the least-used end of the pool (already sorted) —
  // random among the 5 least-used rather than always the single
  // least-used, so it doesn't become perfectly predictable.
  const pick = candidates[Math.floor(Math.random() * candidates.length)]
  return { id: pick.id, text: pick.text, usageCount: pick.usage_count }
}

export type WarmupTickOutcome =
  | 'sent'
  | 'skipped_paused'
  | 'skipped_outside_window'
  | 'skipped_daily_limit'
  | 'skipped_no_recipients'
  | 'skipped_no_messages'
  | 'completed'
  | 'failed'

/**
 * One warmup send attempt for a session — called once per due session
 * per cron tick (`/api/warmup/cron`). Picks a recipient (seed number
 * or random CRM contact) and the least-used bank message, sends it
 * through the account's connected provider (Meta/YCloud/Baileys — same
 * provider-agnostic core as campaigns and the inbox), and updates
 * counters/score/day-rollover/alerts.
 */
export async function tickWarmupSession(
  db: SupabaseClient,
  sessionRow: WarmupSessionRow,
): Promise<WarmupTickOutcome> {
  if (sessionRow.status !== 'running') return 'skipped_paused'

  const now = new Date()
  const session = await rolloverDayIfNeeded(db, sessionRow, now)

  if (!withinWindow(session, now)) return 'skipped_outside_window'

  const limit = dailyLimitForDay(session.template, session.day)
  if (session.sent_today >= limit) return 'skipped_daily_limit'

  const recipient = await pickRecipient(db, session)
  if (!recipient) return 'skipped_no_recipients'

  const message = await pickMessage(db, session.id)
  if (!message) return 'skipped_no_messages'

  let conversationId: string
  try {
    const resolved = await resolveConversationByPhone(db, session.account_id, recipient)
    conversationId = resolved.conversationId
  } catch {
    return 'failed'
  }

  try {
    await sendMessageToConversation(db, session.account_id, {
      conversationId,
      messageType: 'text',
      contentText: message.text,
    })
  } catch (err) {
    const msg = err instanceof SendMessageError ? err.message : String(err)
    await db.from('warmup_alerts').insert({
      session_id: session.id,
      type: 'send_failed',
      message: msg,
    })
    return 'failed'
  }

  await db
    .from('warmup_messages')
    .update({ usage_count: message.usageCount + 1 })
    .eq('id', message.id)
  await db.from('warmup_message_log').insert({
    session_id: session.id,
    to_phone: recipient,
    message_text: message.text,
  })

  const newSentToday = session.sent_today + 1
  const newTotalSent = session.total_sent + 1
  const newScore = computeWarmupScore({
    template: session.template,
    day: session.day,
    totalSent: newTotalSent,
  })

  const isLastDay = session.day >= TEMPLATES[session.template].totalDays
  const completing = isLastDay && newSentToday >= limit

  await db
    .from('warmup_sessions')
    .update({
      sent_today: newSentToday,
      total_sent: newTotalSent,
      warmup_score: newScore,
      last_sent_at: now.toISOString(),
      status: completing ? 'completed' : 'running',
      updated_at: now.toISOString(),
    })
    .eq('id', session.id)

  if (newSentToday === limit) {
    await db.from('warmup_alerts').insert({
      session_id: session.id,
      type: 'daily_limit_reached',
      message: `Límite diario alcanzado: ${limit} mensajes (día ${session.day}).`,
    })
  }
  if (completing) {
    await db.from('warmup_alerts').insert({
      session_id: session.id,
      type: 'template_completed',
      message: 'Plantilla de calentamiento completada.',
    })
    return 'completed'
  }

  return 'sent'
}
