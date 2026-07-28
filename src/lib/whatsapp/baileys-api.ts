/**
 * Client for the Baileys QR companion service (services/baileys-qr/).
 *
 * wacrm never holds the WhatsApp multi-device socket itself — that
 * needs a persistent, always-on process, which is incompatible with
 * the serverless/Cloudflare deployment target. Instead this file is a
 * thin HTTP client: it asks the companion service to start/regenerate
 * a session or send a message, and the companion service pushes QR +
 * connection status back to wacrm via
 * `POST /api/whatsapp/webhook/baileys-status`.
 *
 * `BAILEYS_SERVICE_URL` must point at that always-on service (a small
 * VPS/Fly.io/Railway container running services/baileys-qr) — it is
 * NOT part of wacrm's own deployment.
 */

export class BaileysServiceError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function serviceUrl(path: string): string {
  const base = process.env.BAILEYS_SERVICE_URL
  if (!base) {
    throw new BaileysServiceError(
      'BAILEYS_SERVICE_URL is not configured. Deploy services/baileys-qr and set the env var.',
      500,
    )
  }
  return `${base.replace(/\/$/, '')}${path}`
}

async function serviceFetch(
  path: string,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  const secret = process.env.BAILEYS_SERVICE_SECRET
  const res = await fetch(serviceUrl(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
      ...(init.headers ?? {}),
    },
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new BaileysServiceError(
      (body.error as string) ?? `Baileys service error: ${res.status}`,
      res.status,
    )
  }
  return body
}

export interface BaileysSessionResult {
  sessionId: string
  qrDataUrl: string | null
  expiresAt: string | null
  status: 'pending' | 'waiting_scan' | 'connected'
}

/**
 * Start (or resume) the account's session. `statusWebhookUrl` is where
 * the companion service POSTs every QR refresh / status change —
 * `${origin}/api/whatsapp/webhook/baileys-status`, authenticated with
 * `serviceToken`.
 */
export async function baileysStartSession(args: {
  accountId: string
  statusWebhookUrl: string
  messageWebhookUrl: string
  serviceToken: string
}): Promise<BaileysSessionResult> {
  const body = await serviceFetch(`/sessions/${args.accountId}/start`, {
    method: 'POST',
    body: JSON.stringify({
      status_webhook_url: args.statusWebhookUrl,
      message_webhook_url: args.messageWebhookUrl,
      service_token: args.serviceToken,
    }),
  })
  return body as unknown as BaileysSessionResult
}

export async function baileysRegenerateQr(
  accountId: string,
): Promise<BaileysSessionResult> {
  const body = await serviceFetch(`/sessions/${accountId}/regenerate`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
  return body as unknown as BaileysSessionResult
}

export async function baileysDisconnect(accountId: string): Promise<void> {
  await serviceFetch(`/sessions/${accountId}`, { method: 'DELETE' })
}

export interface BaileysSendResult {
  messageId: string
}

export type BaileysMediaKind = 'image' | 'video' | 'document' | 'audio'

/**
 * Send through the account's already-connected session. `accessToken`
 * is the per-account service bearer token minted at `start` time
 * (stored encrypted in `whatsapp_config.access_token`, same column
 * every other provider uses for its credential) — not the shared
 * `BAILEYS_SERVICE_SECRET`, so one account's token can't be used to
 * send through another account's session.
 */
export async function baileysSendMessage(args: {
  accountId: string
  accessToken: string
  to: string
  text?: string
  mediaKind?: BaileysMediaKind
  mediaUrl?: string
  caption?: string
}): Promise<BaileysSendResult> {
  const body = await serviceFetch(`/sessions/${args.accountId}/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}` },
    body: JSON.stringify({
      to: args.to,
      text: args.text,
      media_kind: args.mediaKind,
      media_url: args.mediaUrl,
      caption: args.caption,
    }),
  })
  return { messageId: body.messageId as string }
}
