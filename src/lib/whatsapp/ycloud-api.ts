/**
 * YCloud WhatsApp API helpers (BSP alternative to the Meta Cloud API).
 *
 * Mirrors the shape of `meta-api.ts`: every function takes a single named-
 * parameter object and returns `{ messageId }`, so the provider dispatcher
 * (`send.ts`) can call either backend interchangeably.
 *
 * Auth: YCloud uses an `X-API-Key` header (not a Bearer token). The sender
 * and recipient are E.164 phone numbers WITH a leading `+` (Meta wants
 * digits only — the opposite), so we normalise both here.
 *
 * Endpoint: POST https://api.ycloud.com/v2/whatsapp/messages/sendDirectly
 * Docs: https://docs.ycloud.com/reference/whatsapp_message-send-directly
 */

const YCLOUD_API_BASE = 'https://api.ycloud.com/v2'
const YCLOUD_SEND_URL = `${YCLOUD_API_BASE}/whatsapp/messages/sendDirectly`

export interface YCloudSendResult {
  messageId: string
}

interface YCloudErrorResponse {
  error?: { code?: string | number; message?: string }
  message?: string
}

/**
 * YCloud expects E.164 with a leading `+`. Callers pass numbers sanitised for
 * Meta (digits only), so we re-add the `+`. Idempotent if already prefixed.
 */
export function toE164Plus(phone: string): string {
  if (!phone) return ''
  const digits = phone.replace(/[^\d]/g, '')
  return digits ? `+${digits}` : ''
}

async function throwYCloudError(
  response: Response,
  fallback: string,
): Promise<never> {
  let message = fallback
  try {
    const data = (await response.json()) as YCloudErrorResponse
    message = data.error?.message ?? data.message ?? fallback
  } catch {
    // body wasn't JSON — keep the fallback
  }
  throw new Error(message)
}

/**
 * YCloud's send response returns the created WhatsApp message. Prefer the
 * WhatsApp message id (`wamid`) so downstream persistence + status webhooks
 * line up with the Meta path; fall back to YCloud's own resource `id`.
 */
function extractMessageId(data: unknown): string {
  const d = (data ?? {}) as Record<string, unknown>
  const id = (d.wamid ?? d.id) as string | undefined
  if (!id) throw new Error('YCloud send: no message id in response')
  return id
}

async function postSend(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<YCloudSendResult> {
  const response = await fetch(YCLOUD_SEND_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    await throwYCloudError(response, `YCloud API error: ${response.status}`)
  }
  const data = await response.json()
  return { messageId: extractMessageId(data) }
}

// ============================================================
// Text
// ============================================================

export interface YCloudSendTextArgs {
  apiKey: string
  /** Sender business number, E.164 (with or without +). */
  from: string
  /** Recipient number, E.164 (with or without +). */
  to: string
  text: string
  /** wamid of the message being replied to — renders as a quoted reply. */
  contextWamid?: string
}

export async function ycloudSendText(
  args: YCloudSendTextArgs,
): Promise<YCloudSendResult> {
  const body: Record<string, unknown> = {
    from: toE164Plus(args.from),
    to: toE164Plus(args.to),
    type: 'text',
    text: { body: args.text },
  }
  if (args.contextWamid) body.context = { message_id: args.contextWamid }
  return postSend(args.apiKey, body)
}

// ============================================================
// Media (image / video / document / audio)
// ============================================================

export type YCloudMediaKind = 'image' | 'video' | 'document' | 'audio'

export interface YCloudSendMediaArgs {
  apiKey: string
  from: string
  to: string
  kind: YCloudMediaKind
  /** Public URL YCloud fetches at send time. */
  link: string
  /** Caption — image/video/document only. Audio rejects it. */
  caption?: string
  /** Document-only file name shown in the chat. */
  filename?: string
  contextWamid?: string
}

export async function ycloudSendMedia(
  args: YCloudSendMediaArgs,
): Promise<YCloudSendResult> {
  if (!args.link) throw new Error('ycloudSendMedia requires a link.')

  // Same per-kind rules as Meta: audio takes neither caption nor filename;
  // only document takes a filename.
  const media: Record<string, unknown> = { link: args.link }
  if (args.caption && args.kind !== 'audio') media.caption = args.caption
  if (args.kind === 'document' && args.filename) media.filename = args.filename

  const body: Record<string, unknown> = {
    from: toE164Plus(args.from),
    to: toE164Plus(args.to),
    type: args.kind,
    [args.kind]: media,
  }
  if (args.contextWamid) body.context = { message_id: args.contextWamid }
  return postSend(args.apiKey, body)
}

// ============================================================
// Template
// ============================================================
//
// NOTE: the exact `language` / `components` shape below follows YCloud's
// documented example (language as a plain string). Verify against the live
// API with a real key before relying on templates in production — YCloud may
// also accept Meta's native `{ language: { code } }` form.

export interface YCloudSendTemplateArgs {
  apiKey: string
  from: string
  to: string
  templateName: string
  language?: string
  /** WhatsApp template components (header/body/button params). */
  components?: unknown[]
}

export async function ycloudSendTemplate(
  args: YCloudSendTemplateArgs,
): Promise<YCloudSendResult> {
  const template: Record<string, unknown> = {
    name: args.templateName,
    language: args.language ?? 'en',
  }
  if (args.components && args.components.length > 0) {
    template.components = args.components
  }
  const body: Record<string, unknown> = {
    from: toE164Plus(args.from),
    to: toE164Plus(args.to),
    type: 'template',
    template,
  }
  return postSend(args.apiKey, body)
}
