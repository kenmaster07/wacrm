import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

/** GET /api/warmup/alerts — Alertas tab: last 50 events. */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data: session } = await supabase
      .from('warmup_sessions')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()
    if (!session) return NextResponse.json({ alerts: [] })

    const { data } = await supabase
      .from('warmup_alerts')
      .select('id, type, message, created_at')
      .eq('session_id', session.id)
      .order('created_at', { ascending: false })
      .limit(50)
    return NextResponse.json({ alerts: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}
