import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { encrypt } from '@/lib/whatsapp/encryption'
import { baileysStartSession, BaileysServiceError } from '@/lib/whatsapp/baileys-api'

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
 * POST /api/whatsapp/qr/start
 *
 * ChatPro Video 10 parity ("Generar QR"): switches the account's
 * whatsapp_config to the unofficial `baileys_qr` provider and asks the
 * companion service (services/baileys-qr/) to open a session. Mints a
 * fresh per-account service token so the companion service can later
 * authenticate its status/message callbacks back to wacrm, and so a
 * future `/send` call can prove it's this account's own session.
 *
 * The QR image itself doesn't come back in this response — the
 * companion service pushes it (and every subsequent status change) to
 * `/api/whatsapp/webhook/baileys-status`; the frontend polls
 * `whatsapp_qr_sessions` (readable directly under RLS) rather than
 * this route.
 */
export async function POST(request: Request) {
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
  const serviceToken = randomBytes(32).toString('hex')

  let encryptedToken: string
  try {
    encryptedToken = encrypt(serviceToken)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown encryption error'
    console.error('[qr/start] encryption failed:', message)
    return NextResponse.json(
      { error: 'Failed to encrypt the session token. Check ENCRYPTION_KEY.' },
      { status: 500 },
    )
  }

  const { data: existing } = await admin
    .from('whatsapp_config')
    .select('id')
    .eq('account_id', accountId)
    .maybeSingle()

  const configRow = {
    provider: 'baileys_qr',
    // Placeholder key — no real phone is known until the QR is
    // scanned. The status webhook overwrites this with the real
    // digits once connected.
    phone_number_id: `baileys:${accountId}`,
    access_token: encryptedToken,
    status: 'disconnected',
    connected_at: null,
    registered_at: null,
    last_registration_error: null,
    updated_at: new Date().toISOString(),
  }

  if (existing) {
    await admin.from('whatsapp_config').update(configRow).eq('account_id', accountId)
  } else {
    await admin
      .from('whatsapp_config')
      .insert({ account_id: accountId, user_id: user.id, ...configRow })
  }

  await admin.from('whatsapp_qr_sessions').upsert(
    {
      account_id: accountId,
      status: 'pending',
      qr_payload: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'account_id' },
  )

  const origin = new URL(request.url).origin
  try {
    const result = await baileysStartSession({
      accountId,
      statusWebhookUrl: `${origin}/api/whatsapp/webhook/baileys-status`,
      messageWebhookUrl: `${origin}/api/whatsapp/webhook/baileys`,
      serviceToken,
    })
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    const message = err instanceof BaileysServiceError ? err.message : 'Failed to reach the Baileys service'
    const status = err instanceof BaileysServiceError ? err.status : 502
    console.error('[qr/start] companion service call failed:', message)
    await admin
      .from('whatsapp_qr_sessions')
      .update({ status: 'failed', last_error: message, updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
    return NextResponse.json({ error: message }, { status })
  }
}
