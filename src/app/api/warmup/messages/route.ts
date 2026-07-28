import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { MAX_WARMUP_MESSAGES } from '@/lib/warmup/templates'

async function resolveSessionId(
  supabase: Awaited<ReturnType<typeof getCurrentAccount>>['supabase'],
  accountId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('warmup_sessions')
    .select('id')
    .eq('account_id', accountId)
    .maybeSingle()
  return data?.id ?? null
}

/** GET /api/warmup/messages — the bank, with per-message usage_count. */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const sessionId = await resolveSessionId(supabase, accountId)
    if (!sessionId) return NextResponse.json({ messages: [] })

    const { data, error } = await supabase
      .from('warmup_messages')
      .select('id, text, usage_count, is_default, position')
      .eq('session_id', sessionId)
      .order('position')
    if (error) return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 })
    return NextResponse.json({ messages: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/warmup/messages (agent+) — add one message, max 20. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const sessionId = await resolveSessionId(supabase, accountId)
    if (!sessionId) return NextResponse.json({ error: 'No warmup session yet' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as { text?: string } | null
    const text = body?.text?.trim()
    if (!text) return NextResponse.json({ error: 'text is required' }, { status: 400 })
    if (text.length > 200) {
      return NextResponse.json({ error: 'Message must be 200 characters or fewer' }, { status: 400 })
    }

    const { count } = await supabase
      .from('warmup_messages')
      .select('id', { count: 'exact', head: true })
      .eq('session_id', sessionId)
    if ((count ?? 0) >= MAX_WARMUP_MESSAGES) {
      return NextResponse.json(
        { error: `Máximo ${MAX_WARMUP_MESSAGES} mensajes en el banco` },
        { status: 422 },
      )
    }

    const { data, error } = await supabase
      .from('warmup_messages')
      .insert({ session_id: sessionId, text, position: count ?? 0 })
      .select('id, text, usage_count, is_default, position')
      .single()
    if (error) return NextResponse.json({ error: 'Failed to add message' }, { status: 500 })
    return NextResponse.json({ success: true, message: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
