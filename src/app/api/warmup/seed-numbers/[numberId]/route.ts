import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ numberId: string }> },
) {
  try {
    const { supabase } = await requireRole('agent')
    const { numberId } = await context.params
    const { error } = await supabase.from('warmup_seed_numbers').delete().eq('id', numberId)
    if (error) return NextResponse.json({ error: 'Failed to delete number' }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
