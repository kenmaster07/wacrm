import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { DEFAULT_WARMUP_MESSAGES } from '@/lib/warmup/templates'

const SESSION_COLUMNS =
  'id, account_id, template, mode, status, day, sent_today, total_sent, warmup_score, ' +
  'send_window_start, send_window_end, pause_weekends, notification_email, ' +
  'notification_whatsapp, started_at, last_sent_at, created_at'

interface WarmupSessionRow {
  id: string
  [key: string]: unknown
}

/**
 * GET /api/warmup
 *
 * Lazily creates the account's (single, per the whatsapp_config
 * UNIQUE(account_id) constraint) warmup session on first load, seeded
 * with the 6 default bank messages — mirrors the "seed defaults on
 * first visit" pattern the pipelines page already uses for stages.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const { data: existing } = await supabase
      .from('warmup_sessions')
      .select(SESSION_COLUMNS)
      .eq('account_id', accountId)
      .maybeSingle()
    if (existing) return NextResponse.json({ session: existing })

    const { data: createdRaw, error } = await supabase
      .from('warmup_sessions')
      .insert({ account_id: accountId })
      .select(SESSION_COLUMNS)
      .single()
    if (error || !createdRaw) {
      console.error('[warmup GET] session create error:', error)
      return NextResponse.json({ error: 'Failed to create warmup session' }, { status: 500 })
    }
    const created = createdRaw as unknown as WarmupSessionRow

    await supabase.from('warmup_messages').insert(
      DEFAULT_WARMUP_MESSAGES.map((text, i) => ({
        session_id: created.id,
        text,
        is_default: true,
        position: i,
      })),
    )

    return NextResponse.json({ session: created })
  } catch (err) {
    return toErrorResponse(err)
  }
}

interface WarmupPatchBody {
  template?: 'standard' | 'aggressive' | 'conservative' | 'post_ban'
  mode?: 'seed_numbers' | 'my_contacts'
  send_window_start?: string
  send_window_end?: string
  pause_weekends?: boolean
  notification_email?: string | null
  notification_whatsapp?: string | null
}

const WRITABLE_FIELDS: (keyof WarmupPatchBody)[] = [
  'template',
  'mode',
  'send_window_start',
  'send_window_end',
  'pause_weekends',
  'notification_email',
  'notification_whatsapp',
]

/** PUT /api/warmup (agent+) — Configuración tab's "Guardar configuración". */
export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as WarmupPatchBody | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    for (const field of WRITABLE_FIELDS) {
      if (field in body) patch[field] = body[field]
    }

    const { data, error } = await supabase
      .from('warmup_sessions')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
      .select(SESSION_COLUMNS)
      .single()
    if (error) {
      console.error('[warmup PUT] update error:', error)
      return NextResponse.json({ error: 'Failed to save configuration' }, { status: 500 })
    }
    return NextResponse.json({ success: true, session: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
