import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

/** GET /api/warmup/log — Historial tab: last 100 sends. */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data: session } = await supabase
      .from('warmup_sessions')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()
    if (!session) return NextResponse.json({ log: [] })

    const { data } = await supabase
      .from('warmup_message_log')
      .select('id, to_phone, message_text, sent_at')
      .eq('session_id', session.id)
      .order('sent_at', { ascending: false })
      .limit(100)
    return NextResponse.json({ log: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}
