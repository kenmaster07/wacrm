import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { sanitizePhoneForMeta, isValidE164 } from '@/lib/whatsapp/phone-utils'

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

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const sessionId = await resolveSessionId(supabase, accountId)
    if (!sessionId) return NextResponse.json({ numbers: [] })
    const { data } = await supabase
      .from('warmup_seed_numbers')
      .select('id, phone')
      .eq('session_id', sessionId)
      .order('created_at')
    return NextResponse.json({ numbers: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/warmup/seed-numbers (agent+) — "Números de confianza". */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const sessionId = await resolveSessionId(supabase, accountId)
    if (!sessionId) return NextResponse.json({ error: 'No warmup session yet' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as { phone?: string } | null
    const sanitized = sanitizePhoneForMeta(body?.phone ?? '')
    if (!isValidE164(sanitized)) {
      return NextResponse.json({ error: 'Número inválido — incluye código de país' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('warmup_seed_numbers')
      .insert({ session_id: sessionId, phone: `+${sanitized}` })
      .select('id, phone')
      .single()
    if (error) return NextResponse.json({ error: 'Failed to add number' }, { status: 500 })
    return NextResponse.json({ success: true, number: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
