import crypto from 'node:crypto'

/**
 * Verify the HMAC-SHA256 signature Meta attaches to webhook POSTs.
 *
 * Meta signs the raw request body with your App Secret and sends the
 * result in the `x-hub-signature-256: sha256=<hex>` header. Without
 * verification, anyone who knows our webhook URL can POST fabricated
 * status updates and drift broadcast counts arbitrarily.
 *
 * Reference:
 *   https://developers.facebook.com/docs/graph-api/webhooks/getting-started#verify-payloads
 *
 * Contract:
 *   `META_APP_SECRET` is **required**. If it's missing we fail closed —
 *   every request is rejected until the operator configures the
 *   secret. A previous version fell open with a warning log, which is
 *   unsafe for a public template: anyone who forgets the env var would
 *   be running a fully spoofable webhook.
 */
export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
): boolean {
  const secret = process.env.META_APP_SECRET
  if (!secret) {
    console.error(
      '[webhook] META_APP_SECRET is not set — rejecting request. ' +
        'Configure the env var (Meta → App Settings → Basic → App Secret) ' +
        'to enable signature verification.',
    )
    return false
  }

  if (!signatureHeader) return false
  if (!signatureHeader.startsWith('sha256=')) return false

  const expected =
    'sha256=' +
    crypto.createHmac('sha256', secret).update(rawBody).digest('hex')

  const a = Buffer.from(signatureHeader)
  const b = Buffer.from(expected)
  // Bail if lengths differ — timingSafeEqual throws otherwise.
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/** Reject a YCloud webhook whose timestamp is older than this many
 *  seconds — bounds how long a captured request could be replayed. */
const YCLOUD_SIGNATURE_TOLERANCE_SECONDS = 5 * 60

/**
 * Verify the HMAC-SHA256 signature YCloud attaches to webhook POSTs.
 *
 * YCloud signs with a PER-ACCOUNT secret (created when the webhook
 * endpoint is registered in the YCloud console), sent in the
 * `YCloud-Signature: t=<unix seconds>,s=<hex>` header. The signed
 * string is `{timestamp}.{raw body}` — verified byte-for-byte against a
 * live YCloud delivery (the public docs' trailing-dot variant is wrong).
 *
 * Reference: https://docs.ycloud.com/reference/webhook-integration-guide
 *
 * Unlike the Meta verifier (one global app secret), the caller here
 * must first read the untrusted body far enough to know which
 * account's config — and therefore which secret — applies. That's
 * safe: inspecting a field to pick a lookup key isn't "trusting" the
 * payload. No side effect may run until this function returns true.
 */
export function verifyYCloudWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | null | undefined,
): boolean {
  if (!secret) return false
  if (!signatureHeader) return false

  const parts = new Map<string, string>()
  for (const segment of signatureHeader.split(',')) {
    const eq = segment.indexOf('=')
    if (eq < 0) continue
    parts.set(segment.slice(0, eq).trim(), segment.slice(eq + 1).trim())
  }
  const timestamp = parts.get('t')
  const signature = parts.get('s')
  if (!timestamp || !signature) return false
  if (!/^\d+$/.test(timestamp)) return false

  const ageSeconds = Math.abs(Date.now() / 1000 - Number(timestamp))
  if (ageSeconds > YCLOUD_SIGNATURE_TOLERANCE_SECONDS) return false

  const signedPayload = `${timestamp}.${rawBody}`
  const expected = crypto
    .createHmac('sha256', secret)
    .update(signedPayload)
    .digest('hex')

  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}
