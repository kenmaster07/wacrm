import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { baileysRegenerateQr, BaileysServiceError } from '@/lib/whatsapp/baileys-api'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}

/**
 * POST /api/whatsapp/qr/regenerate
 *
 * "Regenerar QR" — the expired-QR retry button. Reuses the existing
 * session's service token (no re-mint), just asks the companion
 * service for a fresh QR on the same session.
 */
export async function POST() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', user.id)
    .maybeSingle()
  const accountId = profile?.account_id as string | undefined
  if (!accountId) {
    return NextResponse.json(
      { error: 'Your profile is not linked to an account.' },
      { status: 403 },
    )
  }

  const admin = supabaseAdmin()
  const { data: config } = await admin
    .from('whatsapp_config')
    .select('id')
    .eq('account_id', accountId)
    .eq('provider', 'baileys_qr')
    .maybeSingle()
  if (!config) {
    return NextResponse.json(
      { error: 'No Baileys QR session for this account yet — call /api/whatsapp/qr/start first.' },
      { status: 404 },
    )
  }

  try {
    const result = await baileysRegenerateQr(accountId)
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    const message = err instanceof BaileysServiceError ? err.message : 'Failed to reach the Baileys service'
    const status = err instanceof BaileysServiceError ? err.status : 502
    console.error('[qr/regenerate] companion service call failed:', message)
    await admin
      .from('whatsapp_qr_sessions')
      .update({ status: 'failed', last_error: message, updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
    return NextResponse.json({ error: message }, { status })
  }
}
