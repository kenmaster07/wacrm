import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

/**
 * DELETE /api/flows/[id]/ai-config/multimedia/[itemId]  (admin+)
 *
 * Scoped through the flow's own `flow_ai_config` row (not just the
 * item id) so an admin can't delete another account's item by
 * guessing a UUID.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; itemId: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id: flowId, itemId } = await context.params

    const { data: config } = await supabase
      .from('flow_ai_config')
      .select('id')
      .eq('flow_id', flowId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!config) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

    const { error } = await supabase
      .from('flow_ai_multimedia_items')
      .delete()
      .eq('id', itemId)
      .eq('flow_ai_config_id', config.id)
    if (error) {
      console.error('[ai-config/multimedia DELETE] error:', error)
      return NextResponse.json({ error: 'Failed to delete item' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
