import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

/**
 * GET /api/campaigns — list smart campaigns (broadcasts row shape,
 * see migration 039) for the current account, newest first.
 * POST /api/campaigns — create a draft. The wizard PUTs each step's
 * fields onto this row as the user moves through it (see [id]/route.ts).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { data, error } = await supabase
      .from('broadcasts')
      .select(
        'id, name, campaign_type, status, total_recipients, sent_count, delivered_count, read_count, replied_count, failed_count, created_at',
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ campaigns: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as { name?: string }

    const { data, error } = await supabase
      .from('broadcasts')
      .insert({
        account_id: accountId,
        user_id: userId,
        name: body.name?.trim() || 'Nueva campaña',
        status: 'draft',
      })
      .select('id')
      .single()
    if (error || !data) {
      console.error('[campaigns POST] insert error:', error)
      return NextResponse.json({ error: 'Failed to create campaign' }, { status: 500 })
    }
    return NextResponse.json({ success: true, id: data.id })
  } catch (err) {
    return toErrorResponse(err)
  }
}
