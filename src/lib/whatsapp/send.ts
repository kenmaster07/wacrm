/**
 * Provider-agnostic WhatsApp sender.
 *
 * One place that decides — per account — whether an outbound message goes
 * through the Meta Cloud API or through YCloud. Callers (inbox composer,
 * flows engine, automations engine, AI auto-reply) pass the raw
 * `whatsapp_config` row plus the normalised message; this module decrypts the
 * credential and routes to the right backend, returning `{ messageId }` the
 * same way regardless of provider.
 *
 * Wiring the existing call sites to this dispatcher is a later step; shipping
 * it now (additive, unit-tested) keeps the Meta path untouched while the
 * YCloud path is built out. Default provider is 'meta'.
 */

import { decrypt } from './encryption'
import {
  sendTextMessage,
  sendMediaMessage,
  type MediaKind,
  type MetaSendResult,
} from './meta-api'
import { ycloudSendText, ycloudSendMedia } from './ycloud-api'

/** The subset of a `whatsapp_config` row the dispatcher needs. */
export interface WhatsAppConfigRow {
  provider?: string | null
  /** Meta: the numeric phone number id. Unused for YCloud. */
  phone_number_id: string
  /** Encrypted credential: Meta access token OR YCloud API key. */
  access_token: string
  /** YCloud only: sender business number in E.164. */
  ycloud_from?: string | null
}

export type WhatsAppProvider = 'meta' | 'ycloud'

export function resolveProvider(config: WhatsAppConfigRow): WhatsAppProvider {
  return config.provider === 'ycloud' ? 'ycloud' : 'meta'
}

function ycloudFromOrThrow(config: WhatsAppConfigRow): string {
  if (!config.ycloud_from) {
    throw new Error('YCloud sender number (ycloud_from) is not configured')
  }
  return config.ycloud_from
}

export interface DispatchTextArgs {
  config: WhatsAppConfigRow
  to: string
  text: string
  contextMessageId?: string
}

export async function sendText(
  args: DispatchTextArgs,
): Promise<MetaSendResult> {
  const { config, to, text, contextMessageId } = args
  const secret = decrypt(config.access_token)

  if (resolveProvider(config) === 'ycloud') {
    return ycloudSendText({
      apiKey: secret,
      from: ycloudFromOrThrow(config),
      to,
      text,
      contextWamid: contextMessageId,
    })
  }

  return sendTextMessage({
    phoneNumberId: config.phone_number_id,
    accessToken: secret,
    to,
    text,
    contextMessageId,
  })
}

export interface DispatchMediaArgs {
  config: WhatsAppConfigRow
  to: string
  kind: MediaKind
  link: string
  caption?: string
  filename?: string
  contextMessageId?: string
}

export async function sendMedia(
  args: DispatchMediaArgs,
): Promise<MetaSendResult> {
  const { config, to, kind, link, caption, filename, contextMessageId } = args
  const secret = decrypt(config.access_token)

  if (resolveProvider(config) === 'ycloud') {
    return ycloudSendMedia({
      apiKey: secret,
      from: ycloudFromOrThrow(config),
      to,
      kind,
      link,
      caption,
      filename,
      contextWamid: contextMessageId,
    })
  }

  return sendMediaMessage({
    phoneNumberId: config.phone_number_id,
    accessToken: secret,
    to,
    kind,
    link,
    caption,
    filename,
    contextMessageId,
  })
}
