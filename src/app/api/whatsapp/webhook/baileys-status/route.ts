import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { verifyBaileysServiceAuth } from '@/lib/whatsapp/baileys-auth'
import { sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils'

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

interface BaileysStatusBody {
  account_id: string
  status: 'pending' | 'waiting_scan' | 'connected' | 'expired' | 'failed'
  qr_payload?: string | null
  expires_at?: string | null
  session_name?: string | null
  phone?: string | null
  error?: string | null
}

/**
 * POST /api/whatsapp/webhook/baileys-status
 *
 * Companion service → wacrm push, called on every QR refresh and
 * connection-state change (waiting_scan → connected/expired/failed).
 * The dashboard's QR panel polls `whatsapp_qr_sessions` directly
 * (readable under RLS) rather than this route — this is write-only,
 * service-to-service.
 *
 * Auth: Bearer <per-account service token> minted at qr/start and
 * echoed back here — see baileys-auth.ts.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as BaileysStatusBody | null
  if (!body?.account_id || !body.status) {
    return NextResponse.json({ error: 'account_id and status are required' }, { status: 400 })
  }

  const db = supabaseAdmin()
  const authorized = await verifyBaileysServiceAuth(
    db,
    body.account_id,
    request.headers.get('Authorization'),
  )
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date().toISOString()
  await db
    .from('whatsapp_qr_sessions')
    .update({
      status: body.status,
      qr_payload: body.qr_payload ?? null,
      expires_at: body.expires_at ?? null,
      session_name: body.session_name ?? null,
      phone: body.phone ?? null,
      connected_at: body.status === 'connected' ? now : null,
      last_error: body.error ?? null,
      updated_at: now,
    })
    .eq('account_id', body.account_id)

  if (body.status === 'connected' && body.phone) {
    await db
      .from('whatsapp_config')
      .update({
        phone_number_id: sanitizePhoneForMeta(body.phone),
        status: 'connected',
        connected_at: now,
        registered_at: now,
        last_registration_error: null,
        updated_at: now,
      })
      .eq('account_id', body.account_id)
      .eq('provider', 'baileys_qr')
  } else if (body.status === 'failed' || body.status === 'expired') {
    await db
      .from('whatsapp_config')
      .update({ status: 'disconnected', updated_at: now })
      .eq('account_id', body.account_id)
      .eq('provider', 'baileys_qr')
  }

  return NextResponse.json({ status: 'received' })
}
