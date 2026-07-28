import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { tickWarmupSession, type WarmupSessionRow } from '@/lib/warmup/engine'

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

/**
 * One warmup send per running session per tick (ChatPro Video 7). Same
 * `AUTOMATION_CRON_SECRET` as flows/automations/campaigns cron — hit
 * this on a schedule (every 10-15 min is plenty; the daily limit and
 * send window already bound total volume far below what a tighter
 * interval would add).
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
  const { data: sessions, error } = await db
    .from('warmup_sessions')
    .select('*')
    .eq('status', 'running')

  if (error) {
    console.error('[warmup-cron] session scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const results: Record<string, number> = {}
  for (const session of (sessions ?? []) as WarmupSessionRow[]) {
    const outcome = await tickWarmupSession(db, session)
    results[outcome] = (results[outcome] ?? 0) + 1
  }

  return NextResponse.json({ processed: (sessions ?? []).length, results })
}
