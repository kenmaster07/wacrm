import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { recomputeLeadScores } from '@/lib/contacts/score'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}

/**
 * Nightly (or however often it's scheduled) lead-score recompute
 * across every account — a heuristic score doesn't need per-message
 * freshness. Same AUTOMATION_CRON_SECRET as the other cron endpoints.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const { data: accounts, error } = await db.from('accounts').select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let totalUpdated = 0
  for (const account of (accounts ?? []) as { id: string }[]) {
    const { updated } = await recomputeLeadScores(db, account.id)
    totalUpdated += updated
  }

  return NextResponse.json({ accounts: (accounts ?? []).length, contactsUpdated: totalUpdated })
}
