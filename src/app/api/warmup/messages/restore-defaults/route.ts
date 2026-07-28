import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { DEFAULT_WARMUP_MESSAGES } from '@/lib/warmup/templates'

/** POST /api/warmup/messages/restore-defaults (agent+) — replaces the
 *  whole bank with the 6 factory messages. */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { data: session } = await supabase
      .from('warmup_sessions')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()
    if (!session) return NextResponse.json({ error: 'No warmup session yet' }, { status: 404 })

    await supabase.from('warmup_messages').delete().eq('session_id', session.id)
    const { data, error } = await supabase
      .from('warmup_messages')
      .insert(
        DEFAULT_WARMUP_MESSAGES.map((text, i) => ({
          session_id: session.id,
          text,
          is_default: true,
          position: i,
        })),
      )
      .select('id, text, usage_count, is_default, position')
    if (error) return NextResponse.json({ error: 'Failed to restore defaults' }, { status: 500 })
    return NextResponse.json({ success: true, messages: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
