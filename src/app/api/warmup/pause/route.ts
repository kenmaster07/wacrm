import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

/** POST /api/warmup/pause (agent+) — running -> paused. */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { error } = await supabase
      .from('warmup_sessions')
      .update({ status: 'paused', updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
      .eq('status', 'running')
    if (error) return NextResponse.json({ error: 'Failed to pause' }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
