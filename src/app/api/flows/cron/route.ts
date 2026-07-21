import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { resolveFallbackPolicy } from '@/lib/flows/fallback'
import { engineSendText } from '@/lib/flows/meta-send'

/**
 * Sweep abandoned active flow runs.
 *
 * Reads each active run's parent-flow `fallback_policy.on_timeout_hours`
 * to compute the staleness cutoff (default 24h), then marks any run
 * past its cutoff as `timed_out`. Writes a matching `flow_run_events`
 * row for the audit trail.
 *
 * Without this sweep, a customer who abandons a flow mid-conversation
 * keeps a row in `idx_one_active_run_per_contact` (the partial unique
 * index on `flow_runs WHERE status='active'`) forever — blocking any
 * new triggers for them. The cron is therefore not optional.
 *
 * Auth: re-uses `AUTOMATION_CRON_SECRET` so operators only have one
 * secret to provision. The two endpoints (`/api/automations/cron`
 * and this one) are independent operations; we keep them on separate
 * URLs so one failing doesn't block the other.
 *
 * Hosting: hit on a schedule (Vercel Cron / GitHub Actions / external
 * pinger). A 5-minute interval is more than enough for a 24h timeout
 * default; once per hour would also be acceptable for low-volume
 * tenants.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  // Constant-time compare so an attacker who can hit the endpoint
  // can't recover the secret byte-by-byte from response-time deltas.
  // Length pre-check is required by timingSafeEqual (throws otherwise)
  // and leaks only the length itself, which isn't sensitive.
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const now = new Date()

  // Pull all currently-active runs along with their parent flow's
  // fallback_policy. Joined in one query — the small set of active
  // runs per tenant keeps this cheap.
  const { data: runs, error } = await admin
    .from('flow_runs')
    .select(
      'id, flow_id, user_id, contact_id, last_advanced_at, flows ( fallback_policy )',
    )
    .eq('status', 'active')

  if (error) {
    console.error('[flows-cron] active-run scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  type Row = {
    id: string
    flow_id: string
    user_id: string
    contact_id: string | null
    last_advanced_at: string
    flows: { fallback_policy: unknown } | { fallback_policy: unknown }[] | null
  }

  let swept = 0
  for (const r of (runs ?? []) as Row[]) {
    const flowsField = Array.isArray(r.flows) ? r.flows[0] : r.flows
    const policy = resolveFallbackPolicy(flowsField?.fallback_policy ?? null)
    const lastAdvanced = new Date(r.last_advanced_at)
    const ageHours = (now.getTime() - lastAdvanced.getTime()) / (1000 * 60 * 60)
    if (ageHours < policy.on_timeout_hours) continue

    // Mark timed_out — guarded by the precondition `status='active'`
    // so concurrent advance from a late inbound doesn't overwrite a
    // legitimate update.
    const { data: updated } = await admin
      .from('flow_runs')
      .update({
        status: 'timed_out',
        ended_at: now.toISOString(),
        end_reason: 'stale_sweep',
      })
      .eq('id', r.id)
      .eq('status', 'active')
      .select('id')

    if (Array.isArray(updated) && updated.length > 0) {
      await admin.from('flow_run_events').insert({
        flow_run_id: r.id,
        event_type: 'timeout',
        payload: {
          age_hours: Math.round(ageHours * 10) / 10,
          policy_hours: policy.on_timeout_hours,
        },
      })
      swept += 1
    }
  }

  const followUps = await processDueFollowUps(admin, now)
  if (followUps.error) {
    return NextResponse.json(
      { error: followUps.error, swept, followUpsProcessed: followUps.processed },
      { status: 500 },
    )
  }

  return NextResponse.json({ swept, followUpsProcessed: followUps.processed })
}

type Admin = ReturnType<typeof supabaseAdmin>

async function processDueFollowUps(
  admin: Admin,
  now: Date,
): Promise<{ processed: number; error?: string }> {
  const { data: due, error } = await admin
    .from('flow_follow_up_jobs')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', now.toISOString())
    .order('run_at', { ascending: true })
    .limit(50)

  if (error) {
    console.error('[flows-cron] follow-up scan failed:', error.message)
    return { processed: 0, error: error.message }
  }
  if (!due?.length) return { processed: 0 }

  let processed = 0
  for (const row of due as Array<Record<string, unknown>>) {
    const id = row.id as string
    const { data: claim } = await admin
      .from('flow_follow_up_jobs')
      .update({ status: 'running', attempts: ((row.attempts as number) ?? 0) + 1 })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    if (!claim) continue

    const windowExpiresAt = new Date(row.window_expires_at as string)
    if (now >= windowExpiresAt) {
      await markFollowUp(admin, id, 'skipped', 'outside_24h_window')
      processed += 1
      continue
    }

    const flowRunId = row.flow_run_id as string
    const { data: run, error: runErr } = await admin
      .from('flow_runs')
      .select('id, status, vars')
      .eq('id', flowRunId)
      .maybeSingle()
    if (runErr || !run) {
      await markFollowUp(admin, id, 'skipped', 'flow_run_not_found')
      processed += 1
      continue
    }
    if ((run as { status: string }).status !== 'active') {
      await markFollowUp(admin, id, 'skipped', 'flow_run_not_active')
      processed += 1
      continue
    }

    try {
      const text = interpolateVars(
        String(row.message_text ?? ''),
        ((run as { vars?: Record<string, unknown> }).vars ?? {}) as Record<
          string,
          unknown
        >,
      )
      if (!text.trim()) {
        await markFollowUp(admin, id, 'skipped', 'empty_follow_up')
        processed += 1
        continue
      }
      const { whatsapp_message_id } = await engineSendText({
        accountId: row.account_id as string,
        userId: row.user_id as string,
        conversationId: row.conversation_id as string,
        contactId: row.contact_id as string,
        text,
      })
      await admin
        .from('flow_follow_up_jobs')
        .update({
          status: 'sent',
          sent_message_id: whatsapp_message_id,
          last_error: null,
        })
        .eq('id', id)
      await admin.from('flow_run_events').insert({
        flow_run_id: flowRunId,
        event_type: 'follow_up_sent',
        payload: { whatsapp_message_id },
      })
      processed += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await markFollowUp(admin, id, 'failed', message)
      await admin.from('flow_run_events').insert({
        flow_run_id: flowRunId,
        event_type: 'follow_up_failed',
        payload: { error: message },
      })
      processed += 1
    }
  }

  return { processed }
}

async function markFollowUp(
  admin: Admin,
  id: string,
  status: 'skipped' | 'failed',
  lastError: string,
) {
  await admin
    .from('flow_follow_up_jobs')
    .update({ status, last_error: lastError })
    .eq('id', id)
}

function interpolateVars(template: string, vars: Record<string, unknown>): string {
  return template.replace(/\{\{vars\.([a-zA-Z0-9_]+)\}\}/g, (_, key) => {
    const value = vars[key]
    return value === undefined || value === null ? '' : String(value)
  })
}
