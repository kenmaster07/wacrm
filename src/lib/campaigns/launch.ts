import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveAudienceContactIds, type AudienceFilter } from './audience'

export interface PacingConfig {
  delayMinSeconds: number
  delayMaxSeconds: number
  /** 0 = unlimited. */
  dailyLimit: number
  /** "HH:MM" (UTC) — both null/undefined means no window restriction. */
  sendWindowStart?: string | null
  sendWindowEnd?: string | null
}

function minutesOfDay(d: Date): number {
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

function parseHHMM(s: string): number {
  const [h, m] = s.split(':').map(Number)
  return h * 60 + m
}

function atMinutesUTC(d: Date, minutes: number): Date {
  const next = new Date(d)
  next.setUTCHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return next
}

/** Push `d` forward to the next moment inside [start,end] (UTC), same
 *  day if `d` is before the window, next day's start if after/no window
 *  today. No-op if already inside or no window is configured. */
function snapToWindow(d: Date, start?: string | null, end?: string | null): Date {
  if (!start || !end) return d
  const startMin = parseHHMM(start)
  const endMin = parseHHMM(end)
  const nowMin = minutesOfDay(d)
  if (nowMin < startMin) return atMinutesUTC(d, startMin)
  if (nowMin >= endMin) {
    const next = new Date(d)
    next.setUTCDate(next.getUTCDate() + 1)
    return atMinutesUTC(next, startMin)
  }
  return d
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/**
 * Precompute each recipient's send time — anti-ban pacing (Video 08
 * Step 4). Random delay per hop between `delayMinSeconds`/`Max`,
 * clamped into the send window, rolling `dailyLimit` over to the next
 * day's window start once hit. Pure function so it's independently
 * testable without a DB.
 */
export function computeSendSchedule(
  count: number,
  pacing: PacingConfig,
  startAt: Date = new Date(),
): Date[] {
  const times: Date[] = []
  let cursor = snapToWindow(new Date(startAt), pacing.sendWindowStart, pacing.sendWindowEnd)
  let sentToday = 0
  let currentDay = dayKey(cursor)

  for (let i = 0; i < count; i++) {
    if (i > 0) {
      const spanMs = Math.max(0, pacing.delayMaxSeconds - pacing.delayMinSeconds) * 1000
      const delayMs = pacing.delayMinSeconds * 1000 + Math.random() * spanMs
      cursor = new Date(cursor.getTime() + delayMs)
      cursor = snapToWindow(cursor, pacing.sendWindowStart, pacing.sendWindowEnd)
    }

    if (dayKey(cursor) !== currentDay) {
      currentDay = dayKey(cursor)
      sentToday = 0
    }

    if (pacing.dailyLimit > 0 && sentToday >= pacing.dailyLimit) {
      const next = new Date(cursor)
      next.setUTCDate(next.getUTCDate() + 1)
      cursor = pacing.sendWindowStart
        ? atMinutesUTC(next, parseHHMM(pacing.sendWindowStart))
        : atMinutesUTC(next, 0)
      currentDay = dayKey(cursor)
      sentToday = 0
    }

    sentToday++
    times.push(new Date(cursor))
  }

  return times
}

export interface LaunchCampaignResult {
  recipientCount: number
}

/**
 * Materialize `broadcast_recipients` for a campaign already saved in
 * `draft` — resolves the audience, dedupes, computes each recipient's
 * paced `scheduled_at`, and flips the campaign to `sending`. The cron
 * job (`/api/campaigns/cron`) does the actual sending once rows are
 * due.
 */
export async function launchCampaign(
  db: SupabaseClient,
  accountId: string,
  campaignId: string,
  audience: AudienceFilter,
  pacing: PacingConfig,
): Promise<LaunchCampaignResult> {
  const contactIds = await resolveAudienceContactIds(db, accountId, audience)
  if (contactIds.length === 0) {
    await db
      .from('broadcasts')
      .update({ status: 'failed', total_recipients: 0, updated_at: new Date().toISOString() })
      .eq('id', campaignId)
    return { recipientCount: 0 }
  }

  const schedule = computeSendSchedule(contactIds.length, pacing)
  const rows = contactIds.map((contactId, i) => ({
    broadcast_id: campaignId,
    contact_id: contactId,
    status: 'pending' as const,
    scheduled_at: schedule[i].toISOString(),
  }))

  const { error: insErr } = await db.from('broadcast_recipients').insert(rows)
  if (insErr) {
    console.error('[campaigns/launch] recipient insert failed:', insErr)
    throw insErr
  }

  await db
    .from('broadcasts')
    .update({
      status: 'sending',
      total_recipients: contactIds.length,
      updated_at: new Date().toISOString(),
    })
    .eq('id', campaignId)

  return { recipientCount: contactIds.length }
}
