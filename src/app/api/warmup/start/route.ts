import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

/** POST /api/warmup/start (agent+) — idle/paused -> running. */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('agent')

    const { data: existing } = await supabase
      .from('warmup_sessions')
      .select('id, status, started_at')
      .eq('account_id', accountId)
      .maybeSingle()
    if (!existing) {
      return NextResponse.json({ error: 'No warmup session yet — load the page first' }, { status: 404 })
    }
    if (existing.status === 'completed') {
      return NextResponse.json(
        { error: 'This session already completed its template — start a new one to warm up again' },
        { status: 422 },
      )
    }

    const { error } = await supabase
      .from('warmup_sessions')
      .update({
        status: 'running',
        started_at: existing.started_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: 'Failed to start' }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
