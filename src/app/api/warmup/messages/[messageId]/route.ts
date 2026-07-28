import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

/** DELETE /api/warmup/messages/[messageId] (agent+). RLS (via the
 *  session's account_id) already scopes this to the caller's account. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ messageId: string }> },
) {
  try {
    const { supabase } = await requireRole('agent')
    const { messageId } = await context.params
    const { error } = await supabase.from('warmup_messages').delete().eq('id', messageId)
    if (error) return NextResponse.json({ error: 'Failed to delete message' }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
